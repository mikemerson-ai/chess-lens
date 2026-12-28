import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Eye,
  Globe,
  Lightbulb,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { BookMoveOption, ChessGameRecord, SideColor } from '../types/chess';
import type { OpeningDrillState } from '../hooks/useOpeningDrill';
import {
  fetchLichessExplorer,
  fetchLichessMasterGamePgn,
  lookupOfflineBook,
  type LichessExplorerResult,
  type LichessMasterGameRef,
} from '../engine/openingBook';
import { getCachedExplorer, setCachedExplorer } from '../storage/db';
import { FigurineSan } from './ChessPieces';

interface OpeningsPanelProps {
  game: ChessGameRecord;
  currentFen: string;
  currentPly: number;
  enableLichessExplorer: boolean;
  openingDrill: OpeningDrillState | null;
  onPlayBookMove: (uci: string) => void;
  onJumpToPly: (ply: number) => void;
  onStartLineDrill: (side: SideColor) => void;
  onStartDeviationDrill: () => void;
  onStopOpeningDrill: () => void;
  onRequestDrillHint: () => void;
  onRevealDrillMove: () => void;
  onOpenMasterGamePgn?: (pgn: string, focusPly: number) => void;
}

export const OpeningsPanel: React.FC<OpeningsPanelProps> = ({
  game,
  currentFen,
  currentPly,
  enableLichessExplorer,
  openingDrill,
  onPlayBookMove,
  onJumpToPly,
  onStartLineDrill,
  onStartDeviationDrill,
  onStopOpeningDrill,
  onRequestDrillHint,
  onRevealDrillMove,
  onOpenMasterGamePgn,
}) => {
  const [explorer, setExplorer] = useState<LichessExplorerResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingGameId, setLoadingGameId] = useState<string | null>(null);
  const [masterGameErr, setMasterGameErr] = useState<string | null>(null);
  const [drillSide, setDrillSide] = useState<SideColor>(
    game.userSide === 'black' ? 'black' : 'white',
  );

  useEffect(() => {
    setDrillSide(game.userSide === 'black' ? 'black' : 'white');
  }, [game.id, game.userSide]);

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
    <div className="flex flex-col h-full min-h-0 overflow-y-auto p-3.5 min-[900px]:p-5 gap-3 min-[900px]:gap-4">
      {/* Current Opening Header */}
      <div className="rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 min-[900px]:p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen size={16} className="text-[#d5a47d] shrink-0" />
            <span className="font-bold text-sm min-[900px]:text-base truncate">{openingTitle}</span>
          </div>
          {ecoCode && (
            <span className="px-2 py-0.5 rounded bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-[11px] min-[900px]:text-xs font-mono-chess font-bold text-[#d5a47d]">
              {ecoCode}
            </span>
          )}
        </div>
        <div className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)] mt-1.5 flex items-center gap-1.5">
          <Globe size={12} />
          {explorer
            ? explorer.source === 'lichess-masters'
              ? `Lichess Masters DB (${(explorer.white + explorer.draws + explorer.black).toLocaleString()} games)`
              : `Lichess Explorer DB (${(explorer.white + explorer.draws + explorer.black).toLocaleString()} games)`
            : 'Built-in Offline ECO Opening Book'}
        </div>
      </div>

      {/* Active Opening Line Memory Drill Card */}
      {openingDrill ? (
        <div className="rounded-lg min-[900px]:rounded-xl border border-[#81b64c]/45 bg-[#81b64c]/10 p-3.5 min-[900px]:p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] min-[900px]:text-xs font-bold uppercase tracking-wider text-[#9ad162]">
                {openingDrill.mode === 'deviation'
                  ? 'Practice Book Deviation'
                  : 'Opening Line Memory Drill'}
              </div>
              <div className="text-xs min-[900px]:text-sm font-bold text-[var(--text-primary)] truncate">
                {openingDrill.title}
              </div>
            </div>
            <button
              type="button"
              onClick={onStopOpeningDrill}
              className="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] cursor-pointer"
              title="Exit opening drill"
              aria-label="Exit opening drill"
            >
              <X size={15} />
            </button>
          </div>

          {openingDrill.mode === 'line' && (
            <div className="flex items-center justify-between text-[11px] min-[900px]:text-xs">
              <span className="text-[var(--text-secondary)]">
                Playing as <strong className="capitalize text-[var(--text-primary)]">{openingDrill.side}</strong>
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] min-[900px]:text-xs font-bold bg-[#81b64c]/20 text-[#81b64c] font-mono-chess">
                {openingDrill.userMovesCompleted}/{openingDrill.userMovesTotal} moves ({openingDrill.userMovesClean} clean)
              </span>
            </div>
          )}

          <div
            className={`rounded-md min-[900px]:rounded-lg p-3 text-xs min-[900px]:text-sm leading-relaxed border ${
              openingDrill.status === 'complete'
                ? 'bg-[#81b64c]/15 border-[#81b64c]/50 text-[#9ad162]'
                : openingDrill.status === 'try-again'
                  ? 'bg-[#e6912c]/15 border-[#e6912c]/50 text-[#f5b060]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)]'
            }`}
          >
            {openingDrill.message}
          </div>

          {openingDrill.coachNote && (
            <div className="rounded-md bg-[var(--bg-surface)] border-l-2 border-[#5c8bb0] px-3 py-2 text-[11px] min-[900px]:text-xs text-[var(--text-secondary)] leading-relaxed">
              <strong className="text-[var(--text-primary)]">Study note:</strong>{' '}
              {openingDrill.coachNote}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {openingDrill.status !== 'complete' && openingDrill.status !== 'waiting-opponent' && (
              <>
                <button
                  type="button"
                  onClick={onRequestDrillHint}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] min-[900px]:text-xs font-semibold border transition cursor-pointer ${
                    openingDrill.hintActive
                      ? 'border-[#26c2a3] bg-[#26c2a3]/20 text-[#26c2a3]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <Lightbulb size={13} />
                  {openingDrill.hintActive ? 'Hint On' : 'Hint'}
                </button>
                <button
                  type="button"
                  onClick={onRevealDrillMove}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] min-[900px]:text-xs font-semibold border border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                >
                  <Eye size={13} />
                  Show Move
                </button>
              </>
            )}

            {openingDrill.status === 'complete' && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    openingDrill.mode === 'deviation'
                      ? onStartDeviationDrill()
                      : onStartLineDrill(openingDrill.side)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] min-[900px]:text-xs font-semibold border border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                >
                  <RotateCcw size={12} />
                  Practice Again
                </button>
                <button
                  type="button"
                  onClick={onStopOpeningDrill}
                  className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] min-[900px]:text-xs font-bold bg-[#81b64c] text-white hover:brightness-105 cursor-pointer"
                >
                  <CheckCircle2 size={13} />
                  Done
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        /* Practice Line Launcher (for Study PGNs & My Games) */
        game.plies.length >= 2 && (
          <div className="rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 min-[900px]:p-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs min-[900px]:text-sm font-bold">
                  {game.collection === 'study-pgns'
                    ? 'Practice Study Line'
                    : 'Practice Opening From Memory'}
                </div>
                <div className="text-[10px] min-[900px]:text-xs text-[var(--text-muted)] mt-0.5">
                  Recall moves from move 1 ({Math.min(Math.ceil(game.plies.length / 2), game.collection === 'study-pgns' ? 15 : 10)} moves)
                </div>
              </div>
              <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-0.5 shrink-0">
                {(['white', 'black'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setDrillSide(s)}
                    className={`px-2.5 py-0.5 rounded text-[10px] min-[900px]:text-xs font-bold capitalize transition cursor-pointer ${
                      drillSide === s
                        ? 'bg-[#81b64c]/25 text-[#81b64c]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onStartLineDrill(drillSide)}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-md min-[900px]:rounded-lg bg-[#81b64c]/18 text-[#81b64c] border border-[#81b64c]/35 hover:bg-[#81b64c]/28 text-xs min-[900px]:text-sm font-bold transition cursor-pointer"
            >
              <Play size={13} fill="currentColor" />
              Practice as {drillSide === 'white' ? 'White' : 'Black'}
            </button>
          </div>
        )
      )}

      {/* First Book Deviation Callout */}
      {deviation && !openingDrill && (
        <div className="rounded-lg min-[900px]:rounded-xl border border-[#d5a47d]/40 bg-[#d5a47d]/10 p-3.5 min-[900px]:p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs min-[900px]:text-sm font-bold text-[#d5a47d]">
              <Sparkles size={14} />
              First Deviation From Book
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onJumpToPly(deviation.ply)}
                className="text-[11px] min-[900px]:text-xs font-semibold text-[#81b64c] hover:underline cursor-pointer"
              >
                Jump to Move {deviation.moveNumber}
              </button>
              {deviation.bookMoves.length > 0 && (
                <button
                  type="button"
                  onClick={onStartDeviationDrill}
                  className="px-2.5 py-0.5 rounded-full bg-[#81b64c]/20 text-[#81b64c] border border-[#81b64c]/35 text-[10px] min-[900px]:text-xs font-bold hover:bg-[#81b64c]/30 transition cursor-pointer"
                >
                  Practice book move
                </button>
              )}
            </div>
          </div>
          <p className="text-xs min-[900px]:text-sm text-[var(--text-secondary)] m-0 leading-relaxed text-prose">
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
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-[11px] min-[900px]:text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] px-1">
          <span>Book Lines From Here</span>
          {loading && (
            <span className="inline-flex items-center gap-1 text-[#81b64c]">
              <Loader2 size={12} className="animate-spin" />
              Looking up...
            </span>
          )}
        </div>

        {mergedMoves.length === 0 ? (
          <div className="rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-center text-xs min-[900px]:text-sm text-[var(--text-muted)]">
            {currentPly > 26
              ? 'Out of opening theory — use the Moves tab & Stockfish lines to analyze middlegame/endgame variations.'
              : 'No book moves recorded for this exact position. Step back to an earlier move or run Stockfish Analysis.'}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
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
                  className="w-full text-left rounded-md min-[900px]:rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] px-3 py-2.5 transition flex items-center gap-3 cursor-pointer"
                >
                  <span className="font-bold text-sm min-[900px]:text-base w-16 shrink-0">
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
                      <div className="flex justify-between text-[10px] min-[900px]:text-xs text-[var(--text-muted)] font-mono-chess">
                        <span>W {wPct}% · D {dPct}% · B {bPct}%</span>
                        <span>{total.toLocaleString()}</span>
                      </div>
                    </div>
                  ) : (
                    <span className="text-xs min-[900px]:text-sm text-[var(--text-muted)] truncate flex-1">
                      {opt.openingName || 'ECO Book Line'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Master Games from this Exact Position (Lichess Masters Explorer) */}
      {explorer?.topGames && explorer.topGames.length > 0 && onOpenMasterGamePgn && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-[11px] min-[900px]:text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] px-1">
            <span>Master Games From Here</span>
            <span className="text-[10px] font-normal normal-case">Click to study</span>
          </div>
          {masterGameErr && (
            <div className="text-[11px] text-[#ff7769] px-1">{masterGameErr}</div>
          )}
          <div className="flex flex-col gap-1.5">
            {explorer.topGames.map((gm: LichessMasterGameRef) => {
              const resultLabel =
                gm.winner === 'white' ? '1-0' : gm.winner === 'black' ? '0-1' : '½-½';
              const isBusy = loadingGameId === gm.id;
              return (
                <button
                  key={gm.id}
                  type="button"
                  disabled={Boolean(loadingGameId)}
                  onClick={async () => {
                    setLoadingGameId(gm.id);
                    setMasterGameErr(null);
                    const pgn = await fetchLichessMasterGamePgn(gm.id);
                    setLoadingGameId(null);
                    if (!pgn) {
                      setMasterGameErr('Could not fetch this master game PGN right now.');
                      return;
                    }
                    onOpenMasterGamePgn(pgn, currentPly);
                  }}
                  className="w-full text-left rounded-md min-[900px]:rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] px-3 py-2 transition flex items-center justify-between gap-2 cursor-pointer disabled:opacity-60"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {gm.white}
                      {gm.whiteRating ? ` (${gm.whiteRating})` : ''} vs {gm.black}
                      {gm.blackRating ? ` (${gm.blackRating})` : ''}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {gm.year ? `${gm.year} · ` : ''}
                      Result {resultLabel} · Loads into Study PGNs
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#7fb2db]/15 text-[#7fb2db] border border-[#7fb2db]/35 text-[10px] font-bold shrink-0">
                    {isBusy ? <Loader2 size={11} className="animate-spin" /> : <BookOpen size={11} />}
                    {isBusy ? 'Loading...' : 'Study'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
