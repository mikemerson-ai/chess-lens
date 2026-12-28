import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Eye,
  Lightbulb,
  RotateCcw,
  SkipForward,
} from 'lucide-react';
import type {
  AnalyzedMove,
  CrossGameDrillSession,
  MistakeDrillRecord,
  MistakeMotif,
} from '../types/chess';
import { MASTER_EXAMPLES_BY_MOTIF } from '../data/masterExamples';
import { ClassificationBadge } from './ClassificationBadge';
import { FigurineSan } from './ChessPieces';
import { formatEvalLabel } from '../engine/analyzer';
import { getDrillItemId } from '../analytics/improvement';

export interface DrillFeedback {
  status: 'idle' | 'waiting-opponent' | 'solved' | 'try-again' | 'revealed';
  message: string;
  attemptedSan?: string;
}

export interface DrillStepProgress {
  completedUserMoves: number;
  totalUserMoves: number;
  playedSans: string[];
}

interface RetryMistakesPanelProps {
  gameId: string;
  mistakes: AnalyzedMove[];
  currentIdx: number;
  solvedKeys: Set<string>;
  feedback: DrillFeedback;
  stepProgress?: DrillStepProgress;
  hintActive: boolean;
  crossGameSession?: CrossGameDrillSession | null;
  drillProgress?: Record<string, MistakeDrillRecord>;
  onSelectIndex: (idx: number) => void;
  onRequestHint: () => void;
  onRevealAnswer: () => void;
  onResetDrill: () => void;
  onExitCrossGame?: () => void;
  onOpenSourceGame?: (gameId: string, ply: number) => void;
  onStudyMasterMotif?: (motif: MistakeMotif) => void;
}

export const RetryMistakesPanel: React.FC<RetryMistakesPanelProps> = ({
  gameId,
  mistakes,
  currentIdx,
  solvedKeys,
  feedback,
  stepProgress,
  hintActive,
  crossGameSession,
  drillProgress,
  onSelectIndex,
  onRequestHint,
  onRevealAnswer,
  onResetDrill,
  onExitCrossGame,
  onOpenSourceGame,
  onStudyMasterMotif,
}) => {
  const isCrossGame = Boolean(crossGameSession && crossGameSession.items.length > 0);
  const totalCount = isCrossGame ? crossGameSession!.items.length : mistakes.length;

  if (totalCount === 0) {
    return (
      <div className="p-5 min-[900px]:p-6 flex flex-col items-center text-center gap-3">
        <CheckCircle2 size={38} className="text-[#81b64c]" />
        <h3 className="text-sm min-[900px]:text-base font-bold m-0">No Mistakes to Retry!</h3>
        <p className="text-xs min-[900px]:text-sm text-[var(--text-secondary)] m-0 leading-relaxed text-prose">
          You had zero blunders, misses, or mistakes in this game. Check the Turning Points tab to
          review your Great moves and sharp variations.
        </p>
      </div>
    );
  }

  const safeIdx = Math.min(currentIdx, totalCount - 1);
  const crossItem = isCrossGame ? crossGameSession!.items[safeIdx] : null;
  const current = crossItem ? crossItem.move : mistakes[safeIdx];
  const currentKey = crossItem ? crossItem.id : getDrillItemId(gameId, current.ply);
  const currentRecord = drillProgress?.[currentKey];
  const bestLine = current.topLines[0];

  const solvedInSession = isCrossGame
    ? crossGameSession!.items.filter((it) => solvedKeys.has(it.id)).length
    : mistakes.filter((m) => solvedKeys.has(getDrillItemId(gameId, m.ply))).length;

  return (
    <div className="flex flex-col h-full min-h-0 p-3.5 min-[900px]:p-5 gap-3 min-[900px]:gap-4 overflow-y-auto">
      {/* Cross-game session banner */}
      {isCrossGame && crossGameSession && (
        <div className="rounded-lg min-[900px]:rounded-xl border border-[#81b64c]/35 bg-[#81b64c]/10 px-3 min-[900px]:px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs min-[900px]:text-sm font-extrabold text-[#9ad162] truncate">
              {crossGameSession.title}
            </div>
            <div className="text-[11px] min-[900px]:text-xs text-[var(--text-secondary)] truncate">
              {crossGameSession.subtitle}
            </div>
          </div>
          {onExitCrossGame && (
            <button
              type="button"
              onClick={onExitCrossGame}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] min-[900px]:text-xs font-semibold bg-[var(--bg-sidebar)] border border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] shrink-0 cursor-pointer"
            >
              <ArrowLeft size={12} />
              Progress
            </button>
          )}
        </div>
      )}

      {/* Progress bar */}
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            {isCrossGame ? 'Cross-Game Trainer' : 'Retry My Mistakes'}
          </div>
          <div className="text-sm min-[900px]:text-base font-bold mt-0.5">
            Puzzle {safeIdx + 1} of {totalCount}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-0.5 rounded-full text-xs min-[900px]:text-sm font-bold bg-[#81b64c]/20 text-[#81b64c]">
            {solvedInSession}/{totalCount} Solved
          </span>
          <button
            type="button"
            onClick={onResetDrill}
            className="p-1.5 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] cursor-pointer"
            title="Reset quiz"
          >
            <RotateCcw size={15} />
          </button>
        </div>
      </div>

      {/* Puzzle selector dots */}
      <div className="flex flex-wrap gap-1.5">
        {isCrossGame
          ? crossGameSession!.items.map((item, idx) => {
              const solved = solvedKeys.has(item.id);
              const active = idx === safeIdx;
              const rec = drillProgress?.[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectIndex(idx)}
                  title={`${item.gameTitle} · ${item.move.moveNumber}${item.move.color === 'white' ? '.' : '...'} ${item.move.san}`}
                  className={`px-2.5 py-1 rounded text-[11px] min-[900px]:text-xs font-bold transition border cursor-pointer ${
                    active
                      ? 'border-[#81b64c] bg-[#81b64c]/20 text-[var(--text-primary)]'
                      : solved || rec?.mastered
                        ? 'border-[#81b64c]/40 bg-[#81b64c]/10 text-[#81b64c]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  #{idx + 1} {solved ? '✓' : rec?.mastered ? '★' : ''}
                </button>
              );
            })
          : mistakes.map((m, idx) => {
              const key = getDrillItemId(gameId, m.ply);
              const solved = solvedKeys.has(key);
              const active = idx === safeIdx;
              return (
                <button
                  key={m.ply}
                  type="button"
                  onClick={() => onSelectIndex(idx)}
                  className={`px-2.5 py-1 rounded text-[11px] min-[900px]:text-xs font-bold transition border cursor-pointer ${
                    active
                      ? 'border-[#81b64c] bg-[#81b64c]/20 text-[var(--text-primary)]'
                      : solved
                        ? 'border-[#81b64c]/40 bg-[#81b64c]/10 text-[#81b64c]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  {m.moveNumber}
                  {m.color === 'white' ? '.' : '...'} {solved ? '✓' : ''}
                </button>
              );
            })}
      </div>

      {/* Prompt Card */}
      <div className="rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 min-[900px]:p-4 flex flex-col gap-3">
        {crossItem && (
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-subtle)] text-[11px] min-[900px]:text-xs">
            <div className="min-w-0">
              <div className="font-bold text-[var(--text-primary)] truncate">
                {crossItem.gameTitle}{' '}
                <span className="font-normal text-[var(--text-muted)]">· {crossItem.date}</span>
              </div>
              <div className="text-[10px] min-[900px]:text-xs text-[var(--text-muted)] truncate">
                {crossItem.opening}
                {crossItem.motifLabels[0] ? ` · ${crossItem.motifLabels[0]}` : ''}
              </div>
            </div>
            {onOpenSourceGame && (
              <button
                type="button"
                onClick={() => onOpenSourceGame(crossItem.gameId, crossItem.move.ply)}
                className="inline-flex items-center gap-1 text-[10px] min-[900px]:text-xs font-semibold text-[#7fb2db] hover:underline shrink-0 cursor-pointer"
                title="Open full game at this move"
              >
                <span>Open game</span>
                <ExternalLink size={11} />
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <ClassificationBadge classification={current.classification} size="sm" />
            <span className="text-xs min-[900px]:text-sm font-semibold text-[var(--text-secondary)]">
              In the game you played{' '}
              <strong className="text-[var(--text-primary)]">
                {current.moveNumber}
                {current.color === 'white' ? '.' : '...'} <FigurineSan san={current.san} />
              </strong>
            </span>
          </div>
          {currentRecord && (
            <span
              className={`px-2 py-0.5 rounded text-[10px] min-[900px]:text-xs font-bold ${
                currentRecord.mastered
                  ? 'bg-[#81b64c]/20 text-[#81b64c]'
                  : 'bg-[var(--bg-sidebar)] text-[var(--text-muted)] border border-[var(--border-subtle)]'
              }`}
            >
              {currentRecord.mastered
                ? 'Mastered ★'
                : `Streak ${Math.min(3, currentRecord.solvedStreak)}/3`}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-sm min-[900px]:text-base font-semibold m-0">
            {stepProgress && stepProgress.totalUserMoves > 1 ? (
              feedback.status === 'solved' ? (
                <>
                  Sequence solved for{' '}
                  <span className="capitalize text-[#81b64c]">{current.color}</span>!
                </>
              ) : (
                <>
                  Find move{' '}
                  <span className="text-[#81b64c]">
                    {Math.min(stepProgress.completedUserMoves + 1, stepProgress.totalUserMoves)} of{' '}
                    {stepProgress.totalUserMoves}
                  </span>{' '}
                  for <span className="capitalize text-[#81b64c]">{current.color}</span>
                </>
              )
            ) : (
              <>
                Play a stronger move for{' '}
                <span className="capitalize text-[#81b64c]">{current.color}</span> directly on the
                board!
              </>
            )}
          </p>
          {stepProgress && stepProgress.totalUserMoves > 1 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] min-[900px]:text-xs font-bold bg-[#26c2a3]/15 text-[#26c2a3] border border-[#26c2a3]/35">
              {stepProgress.totalUserMoves}-Move Redo
            </span>
          )}
        </div>

        {/* Multi-move progress pills */}
        {stepProgress && stepProgress.totalUserMoves > 1 && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              {Array.from({ length: stepProgress.totalUserMoves }).map((_, i) => {
                const done = i < stepProgress.completedUserMoves || feedback.status === 'solved';
                const active =
                  !done &&
                  i === stepProgress.completedUserMoves &&
                  feedback.status !== 'revealed';
                return (
                  <div
                    key={i}
                    className={`h-1.5 flex-1 rounded-full transition-colors ${
                      done
                        ? 'bg-[#81b64c]'
                        : active
                          ? 'bg-[#26c2a3]'
                          : 'bg-[var(--border-subtle)]'
                    }`}
                  />
                );
              })}
            </div>
            {stepProgress.playedSans.length > 0 && (
              <div className="text-[11px] min-[900px]:text-xs font-mono-chess text-[var(--text-secondary)]">
                Line so far: <span className="text-[var(--text-primary)] font-semibold">{stepProgress.playedSans.join(' ')}</span>
              </div>
            )}
          </div>
        )}

        {/* Feedback Banner */}
        {feedback.status !== 'idle' && (
          <div
            className={`rounded-md min-[900px]:rounded-lg p-3 text-xs min-[900px]:text-sm leading-relaxed border ${
              feedback.status === 'solved'
                ? 'bg-[#81b64c]/15 border-[#81b64c]/50 text-[#9ad162]'
                : feedback.status === 'try-again'
                  ? 'bg-[#e6912c]/15 border-[#e6912c]/50 text-[#f5b060]'
                  : feedback.status === 'waiting-opponent'
                    ? 'bg-[#26c2a3]/15 border-[#26c2a3]/45 text-[#4cd9bc]'
                    : 'bg-[#5c8bb0]/15 border-[#5c8bb0]/50 text-[#96c4e6]'
            }`}
          >
            <div className="font-bold mb-1">
              {feedback.status === 'solved'
                ? 'Nice find!'
                : feedback.status === 'try-again'
                  ? `Not quite (${feedback.attemptedSan})`
                  : feedback.status === 'waiting-opponent'
                    ? 'Good move — opponent replying...'
                    : 'Best Move Revealed'}
            </div>
            <div className="text-prose">{feedback.message}</div>
          </div>
        )}

        {/* Reveal Best Continuation once solved or revealed */}
        {(feedback.status === 'solved' || feedback.status === 'revealed') && bestLine && (
          <div className="rounded-md min-[900px]:rounded-lg bg-[var(--bg-sidebar)] p-3 border border-[var(--border-subtle)] text-xs min-[900px]:text-sm">
            <div className="text-[11px] min-[900px]:text-xs font-bold text-[var(--text-muted)] uppercase mb-1">
              Engine Continuation ({formatEvalLabel(bestLine.cp, bestLine.mate)})
            </div>
            <div className="font-mono-chess text-[var(--text-primary)]">
              {bestLine.pvSan.slice(0, 6).join(' ')}
            </div>
          </div>
        )}

        {/* Master Game Example matching this mistake's motif */}
        {(feedback.status === 'solved' || feedback.status === 'revealed') &&
          onStudyMasterMotif &&
          current.motifs[0] &&
          MASTER_EXAMPLES_BY_MOTIF[current.motifs[0]] && (() => {
            const master = MASTER_EXAMPLES_BY_MOTIF[current.motifs[0]];
            return (
              <div className="rounded-md min-[900px]:rounded-lg bg-[#7fb2db]/10 border border-[#7fb2db]/35 p-3 flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] min-[900px]:text-xs font-bold text-[#7fb2db] min-w-0">
                    <BookOpen size={13} className="shrink-0" />
                    <span className="truncate">
                      Master Example · {master.players} ({master.year})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStudyMasterMotif(master.motif)}
                    className="px-2.5 py-1 rounded bg-[#7fb2db]/20 text-[#96c4e6] border border-[#7fb2db]/40 text-[10px] min-[900px]:text-xs font-bold hover:bg-[#7fb2db]/30 transition shrink-0 cursor-pointer"
                  >
                    Study Game
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                  {master.lesson}
                </p>
              </div>
            );
          })()}

        {/* Action buttons */}
        <div className="flex flex-wrap gap-2 pt-1">
          {feedback.status !== 'solved' &&
            feedback.status !== 'revealed' &&
            feedback.status !== 'waiting-opponent' && (
            <>
              <button
                type="button"
                onClick={onRequestHint}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-[900px]:px-3.5 min-[900px]:py-2 rounded-md min-[900px]:rounded-lg text-xs min-[900px]:text-sm font-semibold border transition cursor-pointer ${
                  hintActive
                    ? 'border-[#26c2a3] bg-[#26c2a3]/20 text-[#26c2a3]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <Lightbulb size={14} />
                {hintActive ? 'Hint Highlighted' : 'Hint'}
              </button>
              <button
                type="button"
                onClick={onRevealAnswer}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-[900px]:px-3.5 min-[900px]:py-2 rounded-md min-[900px]:rounded-lg text-xs min-[900px]:text-sm font-semibold border border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                <Eye size={14} />
                Show Best Move
              </button>
            </>
          )}

          {safeIdx < totalCount - 1 ? (
            <button
              type="button"
              onClick={() => onSelectIndex(safeIdx + 1)}
              className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 min-[900px]:py-2 rounded-md min-[900px]:rounded-lg text-xs min-[900px]:text-sm font-bold bg-[#81b64c] text-white hover:brightness-105 cursor-pointer"
            >
              Next Mistake
              <SkipForward size={14} />
            </button>
          ) : (
            isCrossGame &&
            onExitCrossGame &&
            (feedback.status === 'solved' || feedback.status === 'revealed') && (
              <button
                type="button"
                onClick={onExitCrossGame}
                className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 min-[900px]:py-2 rounded-md min-[900px]:rounded-lg text-xs min-[900px]:text-sm font-bold bg-[#81b64c] text-white hover:brightness-105 cursor-pointer"
              >
                <CheckCircle2 size={14} />
                Done · Back to Progress
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
};
