import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import type { EngineLine } from '../types/chess';
import { getTurnFromFen, uciLineToSan } from './pgnParser';

const WORKER_URL = '/engine/stockfish-19-lite-single.js';

export interface EvalTaskResult {
  fen: string;
  lines: EngineLine[];
  bestMoveUci: string;
  depth: number;
}

interface ParsedInfoLine {
  depth: number;
  multipv: number;
  cp?: number;
  mate?: number;
  pvUci: string[];
}

function parseUciInfo(line: string, isBlackTurn: boolean): ParsedInfoLine | null {
  if (!line.startsWith('info ') || !line.includes(' score ') || !line.includes(' pv ')) {
    return null;
  }
  if (line.includes(' upperbound ') || line.includes(' lowerbound ')) {
    return null;
  }
  const depthMatch = line.match(/\bdepth (\d+)/);
  const multipvMatch = line.match(/\bmultipv (\d+)/);
  const scoreMatch = line.match(/\bscore (cp|mate) (-?\d+)/);
  const pvIdx = line.indexOf(' pv ');

  if (!depthMatch || !scoreMatch || pvIdx === -1) return null;

  const depth = Number(depthMatch[1]);
  const multipv = multipvMatch ? Number(multipvMatch[1]) : 1;
  const scoreType = scoreMatch[1];
  const rawScore = Number(scoreMatch[2]);
  const sign = isBlackTurn ? -1 : 1;
  const pvUci = line
    .slice(pvIdx + 4)
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return {
    depth,
    multipv,
    cp: scoreType === 'cp' ? rawScore * sign : undefined,
    mate: scoreType === 'mate' ? rawScore * sign : undefined,
    pvUci,
  };
}

function checkTerminalPosition(fen: string): EvalTaskResult | null {
  const setup = parseFen(fen);
  if (setup.isErr) return null;
  const posRes = Chess.fromSetup(setup.value);
  if (posRes.isErr) return null;
  const pos = posRes.value;
  if (pos.isCheckmate()) {
    // Side to move is checkmated -> opponent delivered mate (mate = 0)
    const whiteWin = pos.turn === 'black';
    return {
      fen,
      depth: 0,
      bestMoveUci: '',
      lines: [
        {
          multipv: 1,
          depth: 0,
          mate: whiteWin ? 0 : -0,
          cp: whiteWin ? 10000 : -10000,
          pvUci: [],
          pvSan: [],
        },
      ],
    };
  }
  if (pos.isStalemate() || pos.isInsufficientMaterial()) {
    return {
      fen,
      depth: 0,
      bestMoveUci: '',
      lines: [{ multipv: 1, depth: 0, cp: 0, pvUci: [], pvSan: [] }],
    };
  }
  return null;
}

/** Single Stockfish 19 Lite Web Worker wrapper */
export class StockfishWorker {
  private worker: Worker;
  private readyPromise: Promise<void>;
  private listeners: Set<(line: string) => void> = new Set();
  private terminated = false;

  constructor(hashMb = 16) {
    this.worker = new Worker(WORKER_URL);
    this.worker.onmessage = (e: MessageEvent) => {
      const text = typeof e.data === 'string' ? e.data : String(e.data ?? '');
      for (const line of text.split(/\r?\n/)) {
        if (!line) continue;
        for (const fn of this.listeners) fn(line);
      }
    };

    this.readyPromise = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.listeners.delete(onInit);
        reject(new Error('Stockfish worker init timed out'));
      }, 15000);

      let uciOk = false;
      const onInit = (line: string) => {
        if (line === 'uciok' && !uciOk) {
          uciOk = true;
          this.send(`setoption name Hash value ${hashMb}`);
          this.send('isready');
        } else if (line === 'readyok' && uciOk) {
          clearTimeout(timeout);
          this.listeners.delete(onInit);
          resolve();
        }
      };

      this.listeners.add(onInit);
      this.send('uci');
    });
  }

  private send(cmd: string) {
    if (!this.terminated) {
      this.worker.postMessage(cmd);
    }
  }

  async waitReady() {
    await this.readyPromise;
  }

  /** Synchronize worker state before starting a new search */
  private async syncReady(): Promise<void> {
    await this.readyPromise;
    return new Promise<void>((resolve) => {
      const onReady = (line: string) => {
        if (line === 'readyok') {
          this.listeners.delete(onReady);
          resolve();
        }
      };
      this.listeners.add(onReady);
      this.send('isready');
    });
  }

  /** Evaluate a single FEN to target depth with MultiPV */
  async evaluate(
    fen: string,
    opts: {
      depth: number;
      multiPv?: number;
      signal?: AbortSignal;
      onUpdate?: (result: EvalTaskResult) => void;
    },
  ): Promise<EvalTaskResult> {
    const terminal = checkTerminalPosition(fen);
    if (terminal) {
      opts.onUpdate?.(terminal);
      return terminal;
    }

    await this.syncReady();
    if (opts.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const multiPv = opts.multiPv ?? 2;
    const isBlack = getTurnFromFen(fen) === 'black';
    const lineMap = new Map<number, EngineLine>();
    let maxDepth = 0;

    return new Promise<EvalTaskResult>((resolve, reject) => {
      let finished = false;
      let lastEmit = 0;

      const cleanup = () => {
        this.listeners.delete(onLine);
        opts.signal?.removeEventListener('abort', onAbort);
      };

      const buildResult = (bestMoveUci: string): EvalTaskResult => {
        const sorted = Array.from(lineMap.values()).sort((a, b) => a.multipv - b.multipv);
        return {
          fen,
          lines: sorted,
          bestMoveUci: bestMoveUci || sorted[0]?.pvUci[0] || '',
          depth: maxDepth,
        };
      };

      const onAbort = () => {
        if (finished) return;
        finished = true;
        this.send('stop');
        cleanup();
        reject(new DOMException('Aborted', 'AbortError'));
      };

      opts.signal?.addEventListener('abort', onAbort, { once: true });

      const onLine = (line: string) => {
        if (finished) return;
        const info = parseUciInfo(line, isBlack);
        if (info) {
          maxDepth = Math.max(maxDepth, info.depth);
          lineMap.set(info.multipv, {
            multipv: info.multipv,
            depth: info.depth,
            cp: info.cp,
            mate: info.mate,
            pvUci: info.pvUci,
            pvSan: uciLineToSan(fen, info.pvUci, 10),
          });
          const now = performance.now();
          if (opts.onUpdate && now - lastEmit > 160) {
            lastEmit = now;
            opts.onUpdate(buildResult(lineMap.get(1)?.pvUci[0] || ''));
          }
          return;
        }

        if (line.startsWith('bestmove ')) {
          finished = true;
          cleanup();
          const bestToken = line.split(/\s+/)[1] || '';
          const bestMoveUci = bestToken === '(none)' ? '' : bestToken;
          const finalRes = buildResult(bestMoveUci);
          opts.onUpdate?.(finalRes);
          resolve(finalRes);
        }
      };

      this.listeners.add(onLine);
      this.send(`setoption name MultiPV value ${multiPv}`);
      this.send(`position fen ${fen}`);
      this.send(`go depth ${opts.depth}`);
    });
  }

  stop() {
    this.send('stop');
  }

  terminate() {
    this.terminated = true;
    this.listeners.clear();
    this.worker.terminate();
  }
}

/** Singleton live worker for interactive board analysis */
let liveWorker: StockfishWorker | null = null;
let liveAbort: AbortController | null = null;
let quickWorker: StockfishWorker | null = null;
let quickIdleTimer: ReturnType<typeof setTimeout> | null = null;
const QUICK_WORKER_IDLE_MS = 45_000;

export function stopLiveAnalysis() {
  if (liveAbort) {
    liveAbort.abort();
    liveAbort = null;
  }
  liveWorker?.stop();
}

function scheduleQuickWorkerCleanup() {
  if (quickIdleTimer) clearTimeout(quickIdleTimer);
  quickIdleTimer = setTimeout(() => {
    if (quickWorker) {
      quickWorker.terminate();
      quickWorker = null;
    }
    quickIdleTimer = null;
  }, QUICK_WORKER_IDLE_MS);
}

/**
 * Fast one-shot single-line Stockfish evaluation for grounding "Why not [move]?" questions.
 * Uses its own worker and auto-terminates when idle to protect mobile/iPad Safari memory.
 */
export async function quickEvaluateFen(
  fen: string,
  depth = 12,
): Promise<EvalTaskResult | null> {
  const terminal = checkTerminalPosition(fen);
  if (terminal) return terminal;
  if (quickIdleTimer) {
    clearTimeout(quickIdleTimer);
    quickIdleTimer = null;
  }
  if (!quickWorker) {
    quickWorker = new StockfishWorker(16);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    return await quickWorker.evaluate(fen, {
      depth,
      multiPv: 1,
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') return null;
    console.warn('Quick Stockfish eval failed:', err);
    return null;
  } finally {
    clearTimeout(timer);
    scheduleQuickWorkerCleanup();
  }
}

export async function runLiveAnalysis(
  fen: string,
  depth: number,
  multiPv: number,
  onUpdate: (result: EvalTaskResult) => void,
): Promise<EvalTaskResult | null> {
  stopLiveAnalysis();
  if (!liveWorker) {
    liveWorker = new StockfishWorker(24);
  }
  const controller = new AbortController();
  liveAbort = controller;

  try {
    return await liveWorker.evaluate(fen, {
      depth,
      multiPv,
      signal: controller.signal,
      onUpdate,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') return null;
    throw err;
  }
}

/**
 * Parallel batch evaluation using 2-3 independent single-threaded Stockfish 19 Lite workers.
 * Requires ZERO SharedArrayBuffer / COOP / COEP headers!
 */
export async function evaluateBatchParallel(
  tasks: { id: string; fen: string; depth: number; multiPv: number }[],
  opts: {
    signal?: AbortSignal;
    onProgress?: (completed: number, total: number) => void;
  } = {},
): Promise<Map<string, EvalTaskResult>> {
  const results = new Map<string, EvalTaskResult>();
  if (tasks.length === 0) return results;

  const hw = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const isMobileLike =
    typeof navigator !== 'undefined' &&
    (/Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.maxTouchPoints > 1 && typeof window !== 'undefined' && window.innerWidth < 1024));
  const maxPool = isMobileLike ? 2 : 3;
  const workerHashMb = isMobileLike ? 12 : 16;
  const poolSize = Math.min(maxPool, Math.max(1, Math.floor(hw / 2)), tasks.length);
  const workers: StockfishWorker[] = [];

  for (let i = 0; i < poolSize; i++) {
    workers.push(new StockfishWorker(workerHashMb));
  }

  let cursor = 0;
  let completed = 0;

  const onAbort = () => {
    for (const w of workers) w.terminate();
  };
  opts.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await Promise.all(workers.map((w) => w.waitReady()));

    const runWorkerLoop = async (worker: StockfishWorker) => {
      while (true) {
        if (opts.signal?.aborted) return;
        const idx = cursor++;
        if (idx >= tasks.length) return;
        const task = tasks[idx];
        const res = await worker.evaluate(task.fen, {
          depth: task.depth,
          multiPv: task.multiPv,
          signal: opts.signal,
        });
        results.set(task.id, res);
        completed++;
        opts.onProgress?.(completed, tasks.length);
      }
    };

    await Promise.all(workers.map((w) => runWorkerLoop(w)));
    return results;
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
    for (const w of workers) w.terminate();
  }
}
