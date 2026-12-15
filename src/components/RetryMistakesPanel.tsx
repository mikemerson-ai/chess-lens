import React from 'react';
import { CheckCircle2, Eye, Lightbulb, RotateCcw, SkipForward } from 'lucide-react';
import type { AnalyzedMove } from '../types/chess';
import { ClassificationBadge } from './ClassificationBadge';
import { FigurineSan } from './ChessPieces';
import { formatEvalLabel } from '../engine/analyzer';

export interface DrillFeedback {
  status: 'idle' | 'solved' | 'try-again' | 'revealed';
  message: string;
  attemptedSan?: string;
}

interface RetryMistakesPanelProps {
  mistakes: AnalyzedMove[];
  currentIdx: number;
  solvedPlies: Set<number>;
  feedback: DrillFeedback;
  hintActive: boolean;
  onSelectIndex: (idx: number) => void;
  onRequestHint: () => void;
  onRevealAnswer: () => void;
  onResetDrill: () => void;
}

export const RetryMistakesPanel: React.FC<RetryMistakesPanelProps> = ({
  mistakes,
  currentIdx,
  solvedPlies,
  feedback,
  hintActive,
  onSelectIndex,
  onRequestHint,
  onRevealAnswer,
  onResetDrill,
}) => {
  if (mistakes.length === 0) {
    return (
      <div className="p-5 flex flex-col items-center text-center gap-3">
        <CheckCircle2 size={36} className="text-[#81b64c]" />
        <h3 className="text-sm font-bold m-0">No Mistakes to Retry!</h3>
        <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed">
          You had zero blunders, misses, or mistakes in this game. Check the Turning Points tab to
          review your Great moves and sharp variations.
        </p>
      </div>
    );
  }

  const current = mistakes[Math.min(currentIdx, mistakes.length - 1)];
  const bestLine = current.topLines[0];

  return (
    <div className="flex flex-col h-full min-h-0 p-3.5 gap-3 overflow-y-auto">
      {/* Progress bar */}
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Retry My Mistakes
          </div>
          <div className="text-sm font-bold mt-0.5">
            Puzzle {currentIdx + 1} of {mistakes.length}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[#81b64c]/20 text-[#81b64c]">
            {solvedPlies.size}/{mistakes.length} Solved
          </span>
          <button
            type="button"
            onClick={onResetDrill}
            className="p-1.5 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)]"
            title="Reset quiz"
          >
            <RotateCcw size={14} />
          </button>
        </div>
      </div>

      {/* Puzzle selector dots */}
      <div className="flex flex-wrap gap-1.5">
        {mistakes.map((m, idx) => {
          const solved = solvedPlies.has(m.ply);
          const active = idx === currentIdx;
          return (
            <button
              key={m.ply}
              type="button"
              onClick={() => onSelectIndex(idx)}
              className={`px-2 py-1 rounded text-[11px] font-bold transition border ${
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
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <ClassificationBadge classification={current.classification} size="sm" />
          <span className="text-xs font-semibold text-[var(--text-secondary)]">
            In the game you played{' '}
            <strong className="text-[var(--text-primary)]">
              {current.moveNumber}
              {current.color === 'white' ? '.' : '...'} <FigurineSan san={current.san} />
            </strong>
          </span>
        </div>

        <p className="text-sm font-semibold m-0">
          Play a stronger move for{' '}
          <span className="capitalize text-[#81b64c]">{current.color}</span> directly on the board!
        </p>

        {/* Feedback Banner */}
        {feedback.status !== 'idle' && (
          <div
            className={`rounded-md p-2.5 text-xs leading-relaxed border ${
              feedback.status === 'solved'
                ? 'bg-[#81b64c]/15 border-[#81b64c]/50 text-[#9ad162]'
                : feedback.status === 'try-again'
                  ? 'bg-[#e6912c]/15 border-[#e6912c]/50 text-[#f5b060]'
                  : 'bg-[#5c8bb0]/15 border-[#5c8bb0]/50 text-[#96c4e6]'
            }`}
          >
            <div className="font-bold mb-0.5">
              {feedback.status === 'solved'
                ? 'Nice find!'
                : feedback.status === 'try-again'
                  ? `Not quite (${feedback.attemptedSan})`
                  : 'Best Move Revealed'}
            </div>
            <div>{feedback.message}</div>
          </div>
        )}

        {/* Reveal Best Continuation once solved or revealed */}
        {(feedback.status === 'solved' || feedback.status === 'revealed') && bestLine && (
          <div className="rounded-md bg-[var(--bg-sidebar)] p-2.5 border border-[var(--border-subtle)] text-xs">
            <div className="text-[11px] font-bold text-[var(--text-muted)] uppercase mb-1">
              Engine Continuation ({formatEvalLabel(bestLine.cp, bestLine.mate)})
            </div>
            <div className="font-mono-chess text-[var(--text-primary)]">
              {bestLine.pvSan.slice(0, 6).join(' ')}
            </div>
          </div>
        )}

        {/* Action buttons */}
        <div className="flex flex-wrap gap-2 pt-1">
          {feedback.status !== 'solved' && feedback.status !== 'revealed' && (
            <>
              <button
                type="button"
                onClick={onRequestHint}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border transition ${
                  hintActive
                    ? 'border-[#26c2a3] bg-[#26c2a3]/20 text-[#26c2a3]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <Lightbulb size={13} />
                {hintActive ? 'Hint Highlighted' : 'Hint'}
              </button>
              <button
                type="button"
                onClick={onRevealAnswer}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-surface-hover)]"
              >
                <Eye size={13} />
                Show Best Move
              </button>
            </>
          )}

          {currentIdx < mistakes.length - 1 && (
            <button
              type="button"
              onClick={() => onSelectIndex(currentIdx + 1)}
              className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold bg-[#81b64c] text-white hover:brightness-105"
            >
              Next Mistake
              <SkipForward size={13} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
