import { Chess } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSanAndPlay, parseSan } from 'chessops/san';
import type {
  AiCoachConfig,
  AnalyzedMove,
  ChessGameRecord,
  SideColor,
  UserProfile,
} from '../types/chess';
import { formatEvalLabel } from '../engine/analyzer';
import { quickEvaluateFen, type EvalTaskResult } from '../engine/stockfishPool';
import { getCachedAiText, setCachedAiText } from '../storage/db';

export const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest';
const FALLBACK_MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest'] as const;
const ENV_GEMINI_API_KEY = (import.meta.env.VITE_GEMINI_API_KEY || '').trim();
const REQUEST_TIMEOUT_MS = 10_000;

export interface CoachChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  engineNote?: string;
}

interface GeminiContentTurn {
  role: 'user' | 'model';
  parts: { text: string }[];
}

interface GeminiResponsePayload {
  candidates?: {
    content?: {
      parts?: { text?: string }[];
    };
  }[];
  error?: {
    message?: string;
    code?: number;
  };
}

export function isAiCoachReady(profile?: UserProfile): boolean {
  return Boolean(ENV_GEMINI_API_KEY || profile?.aiCoach?.apiKey?.trim());
}

export function getMoveAiCacheKey(gameId: string, ply: number): string {
  return `move:${gameId}:${ply}`;
}

export function getSummaryAiCacheKey(gameId: string, side: SideColor): string {
  return `summary:${gameId}:${side}`;
}

function extractGeminiError(raw: string, status: number): string {
  try {
    const parsed = JSON.parse(raw) as GeminiResponsePayload;
    if (parsed.error?.message) return parsed.error.message;
  } catch {
    // ignore JSON parse failure
  }
  if (status === 401 || status === 403) return 'Invalid Google AI Studio API key.';
  if (status === 429) return 'Rate limit reached on your API key. Try again in a moment.';
  if (status === 503) return 'Gemini model is temporarily overloaded. Try again shortly.';
  return `Gemini API error (HTTP ${status}).`;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    throw new Error(
      isAbort ? 'Gemini request timed out. Please try again.' : 'Network error contacting Gemini API.',
    );
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiOnce(
  apiKey: string,
  model: string,
  systemInstruction: string,
  promptOrContents: string | GeminiContentTurn[],
  maxOutputTokens: number,
): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model.trim() || DEFAULT_GEMINI_MODEL,
  )}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

  const contents: GeminiContentTurn[] =
    typeof promptOrContents === 'string'
      ? [{ role: 'user', parts: [{ text: promptOrContents }] }]
      : promptOrContents;

  const body = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents,
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens,
    },
  };

  const resp = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const raw = await resp.text().catch(() => '');
    const err = new Error(extractGeminiError(raw, resp.status)) as Error & { status?: number };
    err.status = resp.status;
    throw err;
  }

  const data = (await resp.json()) as GeminiResponsePayload;
  const text = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || '')
    .join('')
    .trim();

  if (!text) {
    throw new Error('AI Coach returned an empty response.');
  }
  return text;
}

async function callGemini(
  apiKey: string,
  preferredModel: string,
  systemInstruction: string,
  promptOrContents: string | GeminiContentTurn[],
  maxOutputTokens: number,
): Promise<{ text: string; modelUsed: string }> {
  const candidates = Array.from(
    new Set([preferredModel || DEFAULT_GEMINI_MODEL, ...FALLBACK_MODELS].filter(Boolean)),
  );

  let lastErr: unknown = null;
  for (const model of candidates) {
    try {
      const text = await callGeminiOnce(
        apiKey,
        model,
        systemInstruction,
        promptOrContents,
        maxOutputTokens,
      );
      return { text, modelUsed: model };
    } catch (err: any) {
      lastErr = err;
      // Don't retry auth errors
      if (err?.status === 401 || err?.status === 403) throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('AI Coach request failed.');
}

export async function explainMoveWithCoach(
  game: ChessGameRecord,
  move: AnalyzedMove,
  config?: AiCoachConfig,
  forceRefresh = false,
): Promise<string> {
  const apiKey = ENV_GEMINI_API_KEY || config?.apiKey?.trim() || '';
  if (!apiKey) throw new Error('Gemini API key is not configured.');

  const cacheKey = getMoveAiCacheKey(game.id, move.ply);
  if (!forceRefresh) {
    const cached = await getCachedAiText(cacheKey);
    if (cached?.text) return cached.text;
  }

  const sideStats = move.color === 'white' ? game.review?.white : game.review?.black;
  const estRating = sideStats?.estimatedRating || 1300;
  const evalBefore = formatEvalLabel(move.evalBeforeCp, move.evalBeforeMate);
  const evalAfter = formatEvalLabel(move.evalAfterCp, move.evalAfterMate);
  const bestPv = move.topLines[0]?.pvSan.slice(0, 5).join(' ') || move.bestMoveSan;
  const playedPv = move.playedLine?.pvSan.slice(0, 5).join(' ') || '';

  const systemInstruction =
    'You are a concise, encouraging chess coach. Translate the verified Stockfish engine data into 2-3 plain-English sentences explaining WHY the played move succeeded or failed and the concrete idea behind the best line. Never invent moves outside the given FEN/PVs. No markdown headers or bullet lists.';

  const userPrompt = [
    `Level: ~${estRating} Elo | Phase: ${move.phase} | Opening: ${game.review?.openingName || 'Unknown'}`,
    `FEN before move: ${move.fenBefore}`,
    `Move played: ${move.moveNumber}${move.color === 'white' ? '.' : '...'} ${move.san} (${move.classification}, eval ${evalBefore} -> ${evalAfter})`,
    `Stockfish best line: ${bestPv}`,
    playedPv ? `Refutation after played move: ${playedPv}` : '',
    move.motifs.length > 0 ? `Detected tags: ${move.motifs.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const model = config?.model?.trim() || DEFAULT_GEMINI_MODEL;
  const { text, modelUsed } = await callGemini(apiKey, model, systemInstruction, userPrompt, 220);

  await setCachedAiText({
    key: cacheKey,
    gameId: game.id,
    text,
    model: modelUsed,
    createdAt: Date.now(),
  });

  return text;
}

export async function summarizeGameWithCoach(
  game: ChessGameRecord,
  side: SideColor,
  config?: AiCoachConfig,
  forceRefresh = false,
): Promise<string> {
  const apiKey = ENV_GEMINI_API_KEY || config?.apiKey?.trim() || '';
  if (!apiKey) throw new Error('Gemini API key is not configured.');
  const review = game.review;
  if (!review) throw new Error('Run Game Review first.');

  const cacheKey = getSummaryAiCacheKey(game.id, side);
  if (!forceRefresh) {
    const cached = await getCachedAiText(cacheKey);
    if (cached?.text) return cached.text;
  }

  const stats = side === 'white' ? review.white : review.black;
  const keyMoments = review.moves
    .filter(
      (m) =>
        m.color === side &&
        (m.classification === 'blunder' ||
          m.classification === 'mistake' ||
          m.classification === 'miss' ||
          m.classification === 'brilliant' ||
          m.classification === 'great'),
    )
    .sort((a, b) => b.winProbLoss - a.winProbLoss)
    .slice(0, 4)
    .map(
      (m) =>
        `${m.moveNumber}${side === 'white' ? '.' : '...'} ${m.san} (${m.classification}, best ${m.bestMoveSan}${m.motifs[0] ? `, ${m.motifs[0]}` : ''})`,
    );

  const systemInstruction =
    'You are a supportive personal chess coach. Summarize the story of this game in 3-4 short, clear sentences for the player, ending with one concrete habit to focus on next game. Ground every point strictly in the provided stats and key moves. Plain prose only, no markdown headers.';

  const userPrompt = [
    `Side: ${side} | Result: ${game.headers.result} | Opening: ${review.openingName} (${review.eco})`,
    `Accuracy: ${stats.accuracy.toFixed(1)}% (Est. ${stats.estimatedRating} Elo) | Blunders: ${stats.counts.blunder}, Mistakes/Misses: ${stats.counts.mistake + stats.counts.miss}, Great/Brilliant: ${stats.counts.great + stats.counts.brilliant}`,
    `Phase accuracy: Opening ${stats.phaseAccuracy.opening ?? 'n/a'}%, Middlegame ${stats.phaseAccuracy.middlegame ?? 'n/a'}%, Endgame ${stats.phaseAccuracy.endgame ?? 'n/a'}%`,
    review.firstDeviation && review.firstDeviation.color === side
      ? `First book deviation: move ${review.firstDeviation.moveNumber} (${review.firstDeviation.playedSan} instead of ${review.firstDeviation.bookMoves.slice(0, 2).map((b) => b.san).join('/')})`
      : '',
    keyMoments.length > 0 ? `Key moments: ${keyMoments.join('; ')}` : 'No major blunders.',
  ]
    .filter(Boolean)
    .join('\n');

  const model = config?.model?.trim() || DEFAULT_GEMINI_MODEL;
  const { text, modelUsed } = await callGemini(apiKey, model, systemInstruction, userPrompt, 300);

  await setCachedAiText({
    key: cacheKey,
    gameId: game.id,
    text,
    model: modelUsed,
    createdAt: Date.now(),
  });

  return text;
}

/**
 * Scan a user's natural-language question (e.g. "Why not Bxe6?" or "What if O-O?")
 * for a legal SAN move from the given FEN so we can verify it with Stockfish first.
 */
function detectLegalSanInQuestion(
  fen: string,
  question: string,
): { san: string; fenAfter: string } | null {
  const setup = parseFen(fen);
  if (setup.isErr) return null;
  const posRes = Chess.fromSetup(setup.value);
  if (posRes.isErr) return null;
  const basePos = posRes.value;

  const tokens = question.match(
    /\b(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8][+#]?|[a-h]x[a-h][1-8](?:=[QRBN])?[+#]?|[a-h][1-8](?:=[QRBN])?[+#]?)\b/g,
  );
  if (!tokens) return null;

  for (const raw of tokens) {
    const cleaned = raw.replace(/[?!]+$/, '');
    const move = parseSan(basePos, cleaned);
    if (move) {
      const clone = basePos.clone();
      const san = makeSanAndPlay(clone, move);
      return { san, fenAfter: makeFen(clone.toSetup()) };
    }
  }
  return null;
}

export interface AskCoachParams {
  game: ChessGameRecord;
  activeMove: AnalyzedMove | null;
  /** The base FEN of the current game ply (before any board exploration) */
  baseFen: string;
  /** If the user played exploratory move(s) on the board, pass the SANs and resulting FEN */
  exploreSans?: string[];
  exploreFen?: string;
  liveEval?: EvalTaskResult | null;
  history: CoachChatMessage[];
  question: string;
  config?: AiCoachConfig;
}

export async function askCoachQuestion({
  game,
  activeMove,
  baseFen,
  exploreSans,
  exploreFen,
  liveEval,
  history,
  question,
  config,
}: AskCoachParams): Promise<{ text: string; engineNote?: string }> {
  const apiKey = ENV_GEMINI_API_KEY || config?.apiKey?.trim() || '';
  if (!apiKey) throw new Error('Gemini API key is not configured.');

  const sideToMove = baseFen.split(' ')[1] === 'b' ? 'Black' : 'White';
  const estRating =
    (activeMove?.color === 'white'
      ? game.review?.white?.estimatedRating
      : game.review?.black?.estimatedRating) || 1350;

  let engineNote: string | undefined;
  let candidateVerificationBlock = '';

  // 1. If the user played move(s) directly on the board, verify that resulting position with Stockfish
  if (exploreSans && exploreSans.length > 0 && exploreFen) {
    const evalRes: EvalTaskResult | null =
      liveEval && liveEval.fen === exploreFen ? liveEval : await quickEvaluateFen(exploreFen, 12);
    const topLine = evalRes?.lines[0];
    if (topLine) {
      const evalLabel = formatEvalLabel(topLine.cp ?? 0, topLine.mate);
      const replyPv = topLine.pvSan.slice(0, 5).join(' ');
      const lineStr = exploreSans.join(' ');
      candidateVerificationBlock = [
        `User played candidate line on the board from base position: ${lineStr}`,
        `Resulting FEN: ${exploreFen}`,
        `Stockfish eval after ${lineStr}: ${evalLabel}`,
        replyPv ? `Stockfish best continuation / refutation: ${replyPv}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      engineNote = `Stockfish verified ${lineStr}: ${evalLabel}${replyPv ? ` · ${replyPv}` : ''}`;
    }
  } else {
    // 2. Otherwise check if the typed question mentions a legal SAN move (e.g. "Why not Bxe6?")
    const checkFen =
      activeMove && /\bwhy not\b|\binstead\b|\bwhat if\b|\bwhat about\b/i.test(question)
        ? activeMove.fenBefore
        : baseFen;
    const detected = detectLegalSanInQuestion(checkFen, question);
    if (detected) {
      const matchedLine =
        activeMove && checkFen === activeMove.fenBefore
          ? activeMove.topLines.find((l) => l.pvSan[0] === detected.san)
          : undefined;
      if (matchedLine) {
        const evalLabel = formatEvalLabel(matchedLine.cp ?? 0, matchedLine.mate);
        const pv = matchedLine.pvSan.slice(0, 5).join(' ');
        candidateVerificationBlock = `Candidate move asked about: ${detected.san} (precomputed Stockfish eval ${evalLabel}, line: ${pv})`;
        engineNote = `Stockfish verified ${detected.san}: ${evalLabel} · ${pv}`;
      } else {
        const evalRes = await quickEvaluateFen(detected.fenAfter, 12);
        const topLine = evalRes?.lines[0];
        if (topLine) {
          const evalLabel = formatEvalLabel(topLine.cp ?? 0, topLine.mate);
          const replyPv = topLine.pvSan.slice(0, 5).join(' ');
          candidateVerificationBlock = [
            `Candidate move asked about: ${detected.san}`,
            `FEN after ${detected.san}: ${detected.fenAfter}`,
            `Stockfish eval after ${detected.san}: ${evalLabel}`,
            replyPv ? `Stockfish best reply / refutation: ${replyPv}` : '',
          ]
            .filter(Boolean)
            .join('\n');
          engineNote = `Stockfish verified ${detected.san}: ${evalLabel}${replyPv ? ` · ${replyPv}` : ''}`;
        }
      }
    }
  }

  const contextLines: string[] = [
    `Game: ${game.headers.white} vs ${game.headers.black} | Opening: ${game.review?.openingName || game.headers.opening || 'Unknown'} | Player level: ~${estRating} Elo`,
    `Current position FEN: ${baseFen} (${sideToMove} to move)`,
  ];

  if (activeMove) {
    const evalBefore = formatEvalLabel(activeMove.evalBeforeCp, activeMove.evalBeforeMate);
    const evalAfter = formatEvalLabel(activeMove.evalAfterCp, activeMove.evalAfterMate);
    const bestPv = activeMove.topLines[0]?.pvSan.slice(0, 5).join(' ') || activeMove.bestMoveSan;
    const secondPv = activeMove.topLines[1]?.pvSan.slice(0, 4).join(' ');
    const playedPv = activeMove.playedLine?.pvSan.slice(0, 5).join(' ');
    contextLines.push(
      `Last game move: ${activeMove.moveNumber}${activeMove.color === 'white' ? '.' : '...'} ${activeMove.san} (${activeMove.classification}, eval ${evalBefore} -> ${evalAfter}, phase: ${activeMove.phase})`,
      `FEN before last move: ${activeMove.fenBefore}`,
      `Stockfish #1 line from before last move: ${bestPv}`,
      secondPv ? `Stockfish #2 line: ${secondPv}` : '',
      playedPv ? `Best continuation after played move: ${playedPv}` : '',
      activeMove.motifs.length > 0 ? `Detected motifs: ${activeMove.motifs.join(', ')}` : '',
    );
  } else if (liveEval && liveEval.fen === baseFen && liveEval.lines[0]) {
    const l0 = liveEval.lines[0];
    contextLines.push(
      `Live Stockfish eval: ${formatEvalLabel(l0.cp ?? 0, l0.mate)} | Best line: ${l0.pvSan.slice(0, 5).join(' ')}`,
    );
  }

  if (candidateVerificationBlock) {
    contextLines.push('', candidateVerificationBlock);
  }

  const systemInstruction = [
    "You are a concise, practical chess coach answering a student's question about a specific position.",
    'Answer in 2-4 clear plain-English sentences. No markdown headers or bullet lists.',
    'STRICT GROUNDING RULES to prevent hallucinations:',
    '1. Never invent tactical lines or claim a move wins/loses material unless it is explicitly supported by the provided Stockfish lines or FEN.',
    '2. When a verified Stockfish eval/refutation is provided for a candidate move, explain WHY that move works or fails using the exact Stockfish reply.',
    '3. For strategic questions (plans, pawn structure, king safety, threats), refer only to pieces and pawns actually present in the FEN.',
  ].join('\n');

  const positionHeader = `[POSITION CONTEXT]\n${contextLines.filter(Boolean).join('\n')}\n\n`;

  const recentHistory = history.slice(-6);
  const contents: GeminiContentTurn[] = [];
  for (let i = 0; i < recentHistory.length; i++) {
    const msg = recentHistory[i];
    contents.push({
      role: msg.role,
      parts: [{ text: i === 0 && msg.role === 'user' ? `${positionHeader}${msg.text}` : msg.text }],
    });
  }
  contents.push({
    role: 'user',
    parts: [
      {
        text:
          contents.length === 0
            ? `${positionHeader}${question}`
            : candidateVerificationBlock
              ? `[UPDATED ENGINE CHECK]\n${candidateVerificationBlock}\n\n${question}`
              : question,
      },
    ],
  });

  const model = config?.model?.trim() || DEFAULT_GEMINI_MODEL;
  const { text } = await callGemini(apiKey, model, systemInstruction, contents, 280);
  return { text, engineNote };
}
