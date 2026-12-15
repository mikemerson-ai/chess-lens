import React, { useEffect, useState } from 'react';
import { BookOpen, Globe, Loader2, Sparkles } from 'lucide-react';
import type { BookMoveOption, ChessGameRecord } from '../types/chess';
import {
  fetchLichessExplorer,
  lookupOfflineBook,
  type LichessExplorerResult,
} from '../engine/openingBook';
import { getCachedExplorer, setCachedExplorer } from '../storage/db';
import { FigurineSan } from './ChessPieces';

interface OpeningsPanelProps {
  game: ChessGameRecord;
  currentFen: string;
  currentPly: number;
  enableLichessExplorer: boolean;
  onPlayBookMove: (uci: string) => void;
  onJumpToPly: (ply: number) => void;
}

export const OpeningsPanel: React.FC<OpeningsPanelProps> = ({
  game,
  currentFen,
  currentPly,
  enableLichessExplorer,
  onPlayBookMove,
  onJumpToPly,
}) => {
  const [explorer, setExplorer] = useState<LichessExplorerResult | null>(null);
  const [loading, setLoading] = useState(false);

  const offline = lookupOfflineBook(currentFen);
  const deviation = game.review?.firstDeviation;

  useEffect(() => {
    let cancelled = false;
    if (!enableLichessExplorer || currentPly > 26) {
      setExplorer(null);
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      const res = await fetchLichessExplorer(currentFen, getCachedExplorer, setCachedExplorer);
      if (!cancelled) {
        setExplorer(res);
        setLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [currentFen, currentPly, enableLichessExplorer]);

  // Merge Explorer moves with Offline ECO moves (deduped by UCI)
  const mergedMoves: BookMoveOption[] = [];
  const seen = new Set<string>();

  if (explorer?.moves) {
    for (const m of explorer.moves) {
      seen.add(m.uci);
      mergedMoves.push(m);
    }
  }
  for (const m of offline.nextMoves) {
    if (!seen.has(m.uci)) {
      seen.add(m.uci);
      mergedMoves.push(m);
    }
  }

  const openingTitle =
    explorer?.opening?.name ||
    offline.openingName ||
    game.review?.openingName ||
    game.headers.opening ||
    'Starting Position';
  const ecoCode =
    explorer?.opening?.eco || offline.eco || game.review?.eco || game.headers.eco || '';

  return (
    <div className="flex flex-col h-full min-h-0 overflow-y-auto p-3.5 gap-3">
      {/* Current Opening Header */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen size={15} className="text-[#d5a47d] shrink-0" />
            <span className="font-bold text-sm truncate">{openingTitle}</span>
          </div>
          {ecoCode && (
            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-[11px] font-mono-chess font-bold text-[#d5a47d]">
              {ecoCode}
            </span>
          )}
        </div>
        <div className="text-[11px] text-[var(--text-muted)] mt-1 flex items-center gap-1.5">
          <Globe size={11} />
          {explorer
            ? explorer.source === 'lichess-masters'
              ? `Lichess Masters DB (${(explorer.white + explorer.draws + explorer.black).toLocaleString()} games)`
              : `Lichess Explorer DB (${(explorer.white + explorer.draws + explorer.black).toLocaleString()} games)`
            : 'Built-in Offline ECO Opening Book'}
        </div>
      </div>

      {/* First Book Deviation Callout */}
      {deviation && (
        <div className="rounded-lg border border-[#d5a47d]/40 bg-[#d5a47d]/10 p-3 flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#d5a47d]">
              <Sparkles size={13} />
              First Deviation From Book
            </span>
            <button
              type="button"
              onClick={() => onJumpToPly(deviation.ply)}
              className="text-[11px] font-semibold text-[#81b64c] hover:underline"
            >
              Jump to Move {deviation.moveNumber}
            </button>
          </div>
          <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed">
            On move{' '}
            <strong className="text-[var(--text-primary)]">
              {deviation.moveNumber}
              {deviation.color === 'white' ? '.' : '...'} {deviation.playedSan}
            </strong>
            , the game left book theory. Established book choices there were:{' '}
            <strong className="text-[var(--text-primary)]">
              {deviation.bookMoves
                .slice(0, 3)
                .map((b) => b.san)
                .join(', ')}
            </strong>
            .
          </p>
        </div>
      )}

      {/* Book Moves List */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] px-1">
          <span>Book Lines From Here</span>
          {loading && (
            <span className="inline-flex items-center gap-1 text-[#81b64c]">
              <Loader2 size={11} className="animate-spin" />
              Looking up...
            </span>
          )}
        </div>

        {mergedMoves.length === 0 ? (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-center text-xs text-[var(--text-muted)]">
            {currentPly > 26
              ? 'Out of opening theory — use the Moves tab & Stockfish lines to analyze middlegame/endgame variations.'
              : 'No book moves recorded for this exact position. Step back to an earlier move or run Stockfish Analysis.'}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {mergedMoves.map((opt) => {
              const total = opt.total || 0;
              const wPct = total > 0 ? Math.round(((opt.white || 0) / total) * 100) : 0;
              const dPct = total > 0 ? Math.round(((opt.draws || 0) / total) * 100) : 0;
              const bPct = total > 0 ? Math.max(0, 100 - wPct - dPct) : 0;

              return (
                <button
                  key={opt.uci}
                  type="button"
                  onClick={() => onPlayBookMove(opt.uci)}
                  className="w-full text-left rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] px-2.5 py-2 transition flex items-center gap-3"
                >
                  <span className="font-bold text-sm w-14 shrink-0">
                    <FigurineSan san={opt.san} />
                  </span>
                  {total > 0 ? (
                    <div className="flex-1 flex flex-col gap-1">
                      <div className="flex h-2.5 w-full rounded-sm overflow-hidden text-[8px] font-bold">
                        <div
                          style={{ width: `${wPct}%` }}
                          className="bg-[#f0efe9] text-[#262421] flex items-center justify-center"
                          title={`White wins: ${wPct}%`}
                        />
                        <div
                          style={{ width: `${dPct}%` }}
                          className="bg-[#8b8986] text-white flex items-center justify-center"
                          title={`Draws: ${dPct}%`}
                        />
                        <div
                          style={{ width: `${bPct}%` }}
                          className="bg-[#262421] text-white flex items-center justify-center"
                          title={`Black wins: ${bPct}%`}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] text-[var(--text-muted)] font-mono-chess">
                        <span>W {wPct}% · D {dPct}% · B {bPct}%</span>
                        <span>{total.toLocaleString()}</span>
                      </div>
                    </div>
                  ) : (
                    <span className="text-xs text-[var(--text-muted)] truncate flex-1">
                      {opt.openingName || 'ECO Book Line'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
