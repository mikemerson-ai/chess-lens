import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BookOpen,
  Check,
  Circle,
  Copy,
  Cpu,
  RotateCcw,
  Trophy,
  Undo2,
} from 'lucide-react';
import type { GameCollection } from '../types/chess';
import { lookupOfflineBook } from '../engine/openingBook';
import { formatEvalLabel } from '../engine/analyzer';
import type { EvalTaskResult } from '../engine/stockfishPool';
import { FigurineSan } from './ChessPieces';

export const STANDARD_START_FEN =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface FreePlayState {
  recordMoves: boolean;
  /** Recorded line (used when recordMoves is true) */
  startingFen: string;
  fens: string[];
  sans: string[];
  ucis: string[];
  index: number;
  /** Unrecorded scratchpad stack (used when recordMoves is false) */
  scratchStack: { fen: string; lastMove: { from: string; to: string } | null }[];
}

export function createInitialFreePlayState(
  startingFen = STANDARD_START_FEN,
  recordMoves = true,
): FreePlayState {
  return {
    recordMoves,
    startingFen,
    fens: [startingFen],
    sans: [],
    ucis: [],
    index: 0,
    scratchStack: [{ fen: startingFen, lastMove: null }],
  };
}

export function getFreePlayActiveFen(state: FreePlayState): string {
  if (state.recordMoves) {
    return state.fens[state.index] || state.startingFen;
  }
  return state.scratchStack[state.scratchStack.length - 1]?.fen || STANDARD_START_FEN;
}

export function getFreePlayLastMove(
  state: FreePlayState,
): { from: string; to: string } | null {
  if (state.recordMoves) {
    if (state.index <= 0) return null;
    const uci = state.ucis[state.index - 1];
    return uci && uci.length >= 4 ? { from: uci.slice(0, 2), to: uci.slice(2, 4) } : null;
  }
  return state.scratchStack[state.scratchStack.length - 1]?.lastMove ?? null;
}

export function buildFreePlayPgn(state: FreePlayState): string {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
  const headers = [
    '[Event "Free Play Session"]',
    '[Site "ChessLens"]',
    `[Date "${today}"]`,
    '[White "White"]',
    '[Black "Black"]',
    '[Result "*"]',
  ];
  if (state.startingFen !== STANDARD_START_FEN) {
    headers.push('[SetUp "1"]', `[FEN "${state.startingFen}"]`);
  }

  const startBlack = state.startingFen.split(' ')[1] === 'b';
  const startFullMove = Number(state.startingFen.split(' ')[5]) || 1;
  const tokens: string[] = [];
  for (let i = 0; i < state.sans.length; i++) {
    const isWhite = startBlack ? i % 2 === 1 : i % 2 === 0;
    const moveNum = startFullMove + Math.floor((i + (startBlack ? 1 : 0)) / 2);
    if (isWhite) {
      tokens.push(`${moveNum}. ${state.sans[i]}`);
    } else if (i === 0) {
      tokens.push(`${moveNum}... ${state.sans[i]}`);
    } else {
      tokens.push(state.sans[i]);
    }
  }
  return `${headers.join('\n')}\n\n${tokens.join(' ')} *`.trim();
}

interface FreePlayPanelProps {
  state: FreePlayState;
  liveAnalysisOn: boolean;
  liveEval: EvalTaskResult | null;
  canLoadActiveGamePos: boolean;
  onToggleRecord: (record: boolean) => void;
  onSelectIndex: (idx: number) => void;
  onUndo: () => void;
  onResetBoard: () => void;
  onLoadFromCurrentGame: () => void;
  onFlipBoard: () => void;
  onToggleLiveAnalysis: () => void;
  onSaveGame: (collection: GameCollection) => void;
}

export const FreePlayPanel: React.FC<FreePlayPanelProps> = ({
  state,
  liveAnalysisOn,
  liveEval,
  canLoadActiveGamePos,
  onToggleRecord,
  onSelectIndex,
  onUndo,
  onResetBoard,
  onLoadFromCurrentGame,
  onFlipBoard,
  onToggleLiveAnalysis,
  onSaveGame,
}) => {
  const [copiedPgn, setCopiedPgn] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const activeFen = getFreePlayActiveFen(state);
  const turn = activeFen.split(' ')[1] === 'b' ? 'Black' : 'White';
  const opening = useMemo(() => lookupOfflineBook(activeFen), [activeFen]);

  const moveRows = useMemo(() => {
    const rows: {
      moveNumber: number;
      white?: { idx: number; san: string };
      black?: { idx: number; san: string };
    }[] = [];
    const startBlack = state.startingFen.split(' ')[1] === 'b';
    const startFullMove = Number(state.startingFen.split(' ')[5]) || 1;

    for (let i = 0; i < state.sans.length; i++) {
      const isWhite = startBlack ? i % 2 === 1 : i % 2 === 0;
      const moveNumber = startFullMove + Math.floor((i + (startBlack ? 1 : 0)) / 2);
      let row = rows[rows.length - 1];
      if (!row || row.moveNumber !== moveNumber) {
        row = { moveNumber };
        rows.push(row);
      }
      if (isWhite) {
        row.white = { idx: i + 1, san: state.sans[i] };
      } else {
        row.black = { idx: i + 1, san: state.sans[i] };
      }
    }
    return rows;
  }, [state.sans, state.startingFen]);

  const canUndo = state.recordMoves ? state.index > 0 : state.scratchStack.length > 1;
  const hasRecordedMoves = state.recordMoves && state.sans.length > 0;

  const handleCopyPgn = () => {
    const pgn = buildFreePlayPgn(state);
    navigator.clipboard?.writeText(pgn).catch(() => {});
    setCopiedPgn(true);
    setTimeout(() => setCopiedPgn(false), 1800);
  };

  const handleSave = (col: GameCollection) => {
    onSaveGame(col);
    setSavedNotice(col === 'my-games' ? 'Saved to My Games!' : 'Saved to Study PGNs!');
    setTimeout(() => setSavedNotice(null), 2200);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header + Record Toggle */}
      <div className="p-3.5 min-[900px]:p-5 border-b border-[var(--border-subtle)] flex flex-col gap-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm min-[900px]:text-base font-extrabold m-0">Free Play Board</h2>
            <p className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)] m-0 mt-0.5 truncate">
              {turn} to move{opening.openingName ? ` · ${opening.openingName}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onFlipBoard}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold cursor-pointer shrink-0"
            title="Flip board orientation"
          >
            <ArrowUpDown size={13} />
            Flip
          </button>
        </div>

        {/* Record Moves Toggle */}
        <label className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 cursor-pointer select-none">
          <div className="flex items-center gap-2 min-w-0">
            <Circle
              size={10}
              className={
                state.recordMoves
                  ? 'fill-[#ca3431] text-[#ca3431] shrink-0'
                  : 'text-[var(--text-muted)] shrink-0'
              }
            />
            <div className="min-w-0">
              <div className="text-xs font-bold text-[var(--text-primary)]">
                {state.recordMoves ? 'Recording Moves' : 'Scratchpad (Not Recording)'}
              </div>
              <div className="text-[10px] min-[900px]:text-[11px] text-[var(--text-muted)]">
                {state.recordMoves
                  ? 'Moves are logged so you can copy PGN or save to your library'
                  : 'Play freely without logging a move list'}
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={state.recordMoves}
            onChange={(e) => onToggleRecord(e.target.checked)}
            className="w-4 h-4 accent-[#81b64c] shrink-0"
          />
        </label>

        {/* Quick Board Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            <Undo2 size={13} />
            Undo
          </button>
          <button
            type="button"
            onClick={onResetBoard}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold cursor-pointer"
          >
            <RotateCcw size={13} />
            Reset
          </button>
          <button
            type="button"
            onClick={onToggleLiveAnalysis}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-xs font-semibold cursor-pointer transition ${
              liveAnalysisOn
                ? 'border-[#81b64c]/50 bg-[#81b64c]/15 text-[#81b64c]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]'
            }`}
          >
            <Cpu size={13} />
            {liveAnalysisOn && liveEval?.lines[0]
              ? `Engine ${formatEvalLabel(liveEval.lines[0].cp, liveEval.lines[0].mate)}`
              : 'Engine'}
          </button>
          {canLoadActiveGamePos && (
            <button
              type="button"
              onClick={onLoadFromCurrentGame}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
              title="Copy the current Analysis board position into Free Play"
            >
              From Game
            </button>
          )}
        </div>
      </div>

      {/* Recorded Move List OR Scratchpad Info */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 min-[900px]:p-4">
        {!state.recordMoves ? (
          <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-5 text-center flex flex-col items-center gap-2">
            <p className="text-xs min-[900px]:text-sm font-semibold text-[var(--text-primary)] m-0">
              Scratchpad Mode Active
            </p>
            <p className="text-xs text-[var(--text-muted)] m-0 leading-relaxed text-prose">
              Play any legal moves on the board for both sides without saving a game log. Toggle{' '}
              <strong>Recording Moves</strong> on anytime to start capturing moves from this
              position.
            </p>
          </div>
        ) : moveRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-5 text-center flex flex-col items-center gap-2">
            <p className="text-xs min-[900px]:text-sm font-semibold text-[var(--text-primary)] m-0">
              Ready to Record
            </p>
            <p className="text-xs text-[var(--text-muted)] m-0 leading-relaxed text-prose">
              Play moves directly on the board. Every move will appear here so you can step through
              them, copy the PGN, or save the game for Stockfish review.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {moveRows.map((row) => (
              <div
                key={row.moveNumber}
                className={`grid grid-cols-[34px_1fr_1fr] items-center rounded px-2 py-1 text-xs min-[900px]:text-sm ${
                  row.moveNumber % 2 === 0 ? 'bg-[var(--bg-surface)]/45' : ''
                }`}
              >
                <span className="text-[11px] text-[var(--text-muted)] font-mono-chess">
                  {row.moveNumber}.
                </span>
                <div>
                  {row.white && (
                    <button
                      type="button"
                      onClick={() => onSelectIndex(row.white!.idx)}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer transition ${
                        state.index === row.white.idx
                          ? 'bg-[#81b64c]/25 text-[var(--text-primary)]'
                          : 'hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <FigurineSan san={row.white.san} />
                    </button>
                  )}
                </div>
                <div>
                  {row.black && (
                    <button
                      type="button"
                      onClick={() => onSelectIndex(row.black!.idx)}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer transition ${
                        state.index === row.black.idx
                          ? 'bg-[#81b64c]/25 text-[var(--text-primary)]'
                          : 'hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <FigurineSan san={row.black.san} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Save / Copy Footer (when recording has moves) */}
      {hasRecordedMoves && (
        <div className="p-3 min-[900px]:p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex flex-col gap-2 shrink-0">
          {savedNotice && (
            <div className="text-xs font-bold text-[#9ad162] flex items-center gap-1.5">
              <Check size={14} />
              {savedNotice}
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => handleSave('my-games')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#81b64c] text-white text-xs font-bold hover:brightness-105 cursor-pointer"
            >
              <Trophy size={13} />
              Save to My Games
            </button>
            <button
              type="button"
              onClick={() => handleSave('study-pgns')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs font-bold cursor-pointer"
            >
              <BookOpen size={13} />
              Save to Study
            </button>
            <button
              type="button"
              onClick={handleCopyPgn}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold cursor-pointer"
              title="Copy recorded PGN"
            >
              {copiedPgn ? <Check size={13} className="text-[#81b64c]" /> : <Copy size={13} />}
              {copiedPgn ? 'Copied' : 'PGN'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
