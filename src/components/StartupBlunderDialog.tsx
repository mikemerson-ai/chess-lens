import React, { useEffect, useId, useMemo, useRef } from 'react';
import { Flame, Play, Repeat, Target, X } from 'lucide-react';
import type { StartupBlunderBrief, UserProfile } from '../types/chess';
import { buildDrillSequence } from '../analytics/improvement';
import { ChessBoard } from './ChessBoard';
import { ClassificationBadge } from './ClassificationBadge';
import { FigurineSan } from './ChessPieces';

interface StartupBlunderDialogProps {
  open: boolean;
  brief: StartupBlunderBrief | null;
  boardTheme: UserProfile['boardTheme'];
  showOnStartup: boolean;
  onStartWarmup: () => void;
  onStartSingle: () => void;
  onDismiss: () => void;
  onToggleShowOnStartup: (enabled: boolean) => void;
}

export const StartupBlunderDialog: React.FC<StartupBlunderDialogProps> = ({
  open,
  brief,
  boardTheme,
  showOnStartup,
  onStartWarmup,
  onStartSingle,
  onDismiss,
  onToggleShowOnStartup,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const topItem = brief?.topItems[0] ?? null;

  const sequenceInfo = useMemo(
    () => (topItem ? buildDrillSequence(topItem.move) : null),
    [topItem],
  );

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && brief && !dlg.open) {
      dlg.showModal();
    } else if ((!open || !brief) && dlg.open) {
      dlg.close();
    }
  }, [open, brief]);

  if (!brief || !topItem) return null;

  const move = topItem.move;
  const winLossPct = Math.round(move.winProbLoss);

  const handlePointerUp = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const rect = dlg.getBoundingClientRect();
    if (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    ) {
      onDismiss();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onDismiss();
      }}
      onPointerUp={handlePointerUp}
      className="m-auto w-[min(94vw,680px)] max-h-[92dvh] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-sidebar)] text-[var(--text-primary)] p-0 shadow-2xl backdrop:bg-black/65 backdrop:backdrop-blur-[2px] overflow-hidden"
    >
      <div className="flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 min-[640px]:px-6 py-3.5 min-[640px]:py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#e6912c]/15 border border-[#e6912c]/35 flex items-center justify-center shrink-0">
              <Flame size={17} className="text-[#e6912c]" />
            </div>
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-sm min-[640px]:text-base font-extrabold m-0 truncate"
              >
                Welcome Back — Fix a Costly Mistake
              </h2>
              <p className="text-[11px] min-[640px]:text-xs text-[var(--text-muted)] m-0 mt-0.5">
                {brief.dueCount} due mistake{brief.dueCount === 1 ? '' : 's'} waiting from My Games
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] cursor-pointer shrink-0"
            aria-label="Close warmup greeting"
          >
            <X size={17} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 min-[640px]:p-6 overflow-y-auto flex flex-col gap-4">
          <div className="grid grid-cols-1 min-[640px]:grid-cols-[240px_1fr] gap-4 min-[640px]:gap-5 items-center">
            {/* Board Preview */}
            <div className="w-[min(200px,62vw)] sm:w-[240px] mx-auto min-[640px]:mx-0 shrink-0 rounded-lg overflow-hidden border border-[var(--border-strong)] shadow-md">
              <ChessBoard
                fen={move.fenBefore}
                orientation={topItem.userSide}
                theme={boardTheme}
                lastMove={topItem.prevMove ?? null}
                interactive={false}
                compact
              />
            </div>

            {/* Blunder Details */}
            <div className="flex flex-col gap-3 min-w-0">
              <div>
                <div className="text-xs min-[640px]:text-sm font-bold text-[var(--text-primary)] truncate">
                  {topItem.gameTitle}{' '}
                  <span className="font-normal text-[var(--text-muted)]">· {topItem.date}</span>
                </div>
                <div className="text-[11px] min-[640px]:text-xs text-[var(--text-muted)] truncate mt-0.5">
                  {topItem.opening}
                </div>
              </div>

              <div className="flex items-center flex-wrap gap-2">
                <ClassificationBadge classification={move.classification} size="sm" />
                <span className="text-xs min-[640px]:text-sm font-semibold text-[var(--text-secondary)]">
                  You played{' '}
                  <strong className="text-[var(--text-primary)]">
                    {move.moveNumber}
                    {move.color === 'white' ? '.' : '...'} <FigurineSan san={move.san} />
                  </strong>
                </span>
                {winLossPct > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] min-[640px]:text-xs font-bold bg-[#ca3431]/15 text-[#f07b78] border border-[#ca3431]/35">
                    -{winLossPct}% win chance
                  </span>
                )}
              </div>

              <div className="flex items-center flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#81b64c]">
                  <Target size={14} />
                  {sequenceInfo && sequenceInfo.totalUserMoves > 1
                    ? `Find the best ${sequenceInfo.totalUserMoves}-move sequence for ${move.color}`
                    : `Find the best move for ${move.color}`}
                </span>
              </div>

              {/* Recurring Leak Callout */}
              {brief.recurringMotif && (
                <div className="rounded-lg border border-[#e6912c]/35 bg-[#e6912c]/10 p-3 flex flex-col gap-1">
                  <div className="flex items-center gap-1.5 text-[11px] min-[640px]:text-xs font-extrabold text-[#f5b060]">
                    <Repeat size={13} className="shrink-0" />
                    <span>
                      Recurring leak ({brief.recurringMotif.count}×): {brief.recurringMotif.label}
                    </span>
                  </div>
                  <p className="text-[11px] min-[640px]:text-xs text-[var(--text-secondary)] m-0 leading-relaxed">
                    {brief.recurringMotif.advice}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onStartWarmup}
              className="btn-review-green flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs min-[640px]:text-sm font-bold cursor-pointer"
            >
              <Play size={15} fill="currentColor" />
              {brief.topItems.length > 1
                ? `Start ${brief.topItems.length}-Mistake Warmup`
                : 'Redo This Blunder'}
            </button>
            {brief.topItems.length > 1 && (
              <button
                type="button"
                onClick={onStartSingle}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs min-[640px]:text-sm font-semibold border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                Just This One
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              className="inline-flex items-center justify-center px-3.5 py-2.5 rounded-xl text-xs min-[640px]:text-sm font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
            >
              Skip
            </button>
          </div>

          {/* Startup preference */}
          <label className="flex items-center gap-2 text-[11px] min-[640px]:text-xs text-[var(--text-muted)] cursor-pointer select-none pt-1 border-t border-[var(--border-subtle)]">
            <input
              type="checkbox"
              checked={showOnStartup}
              onChange={(e) => onToggleShowOnStartup(e.target.checked)}
              className="w-3.5 h-3.5 accent-[#81b64c] shrink-0"
            />
            <span>Greet me with a due blunder when opening the app</span>
          </label>
        </div>
      </div>
    </dialog>
  );
};
