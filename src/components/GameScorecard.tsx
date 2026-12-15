import React from 'react';
import { ArrowLeft, Star } from 'lucide-react';
import type { ChessGameRecord, MoveClassification, SideColor } from '../types/chess';
import { CLASSIFICATION_LIST, PHASE_GRADE_META } from '../utils/classificationMeta';
import { ClassificationBadge } from './ClassificationBadge';
import { EvalGraph } from './EvalGraph';

interface GameScorecardProps {
  game: ChessGameRecord;
  currentPly: number;
  onSelectPly: (ply: number) => void;
  onStartReview: () => void;
  onJumpToClassification: (side: SideColor, cls: MoveClassification) => void;
  onBackToMoves: () => void;
}

/**
 * Screenshot-faithful Chess.com-style Game Review Scorecard:
 * - Accuracy % for White vs Black + Eval Graph
 * - 10-row side-by-side move classification counts (Brilliant -> Blunder)
 * - Estimated Game Rating pills
 * - Advanced Stats / Phase grades (Opening, Tactics, Strategy, Endgame — all unlocked)
 * - Prominent green "Start Review" button
 */
export const GameScorecard: React.FC<GameScorecardProps> = ({
  game,
  currentPly,
  onSelectPly,
  onStartReview,
  onJumpToClassification,
  onBackToMoves,
}) => {
  const review = game.review;
  if (!review) return null;

  const phaseRows: { key: keyof typeof review.white.phaseGrades; label: string }[] = [
    { key: 'opening', label: 'Opening' },
    { key: 'tactics', label: 'Tactics' },
    { key: 'strategy', label: 'Strategy' },
    { key: 'endgame', label: 'Endgame' },
  ];

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Scorecard Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
        <button
          type="button"
          onClick={onBackToMoves}
          className="p-1.5 rounded-md hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
          title="Back to moves"
          aria-label="Back to moves"
        >
          <ArrowLeft size={16} />
        </button>
        <div className="flex items-center gap-2 font-bold text-base">
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#81b64c] text-white">
            <Star size={12} fill="currentColor" />
          </span>
          <span>Game Review</span>
        </div>
        <span className="text-[11px] font-mono-chess text-[var(--text-muted)]">
          {review.eco || 'PGN'}
        </span>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-3.5">
        {/* Accuracy Row */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="flex flex-col items-center">
            <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[110px]">
              {game.headers.white}
            </span>
            <div className="mt-1 px-3.5 py-1 rounded-md bg-[#f2f1ed] text-[#1f1e1c] font-extrabold text-sm font-mono-chess shadow-xs">
              {review.white.accuracy.toFixed(1)}
            </div>
          </div>
          <span className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wide">
            Accuracy
          </span>
          <div className="flex flex-col items-center">
            <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[110px]">
              {game.headers.black}
            </span>
            <div className="mt-1 px-3.5 py-1 rounded-md bg-[#1c1b19] text-[#f2f1ed] border border-[var(--border-strong)] font-extrabold text-sm font-mono-chess shadow-xs">
              {review.black.accuracy.toFixed(1)}
            </div>
          </div>
        </div>

        {/* Advantage Graph */}
        <EvalGraph moves={review.moves} currentPly={currentPly} onSelectPly={onSelectPly} height={60} />

        {/* 10-Row Move Classification Table (White | Icon | Black) */}
        <div className="flex flex-col gap-1">
          {CLASSIFICATION_LIST.map((meta) => {
            const wCount = review.white.counts[meta.key];
            const bCount = review.black.counts[meta.key];
            return (
              <div
                key={meta.key}
                className="grid grid-cols-[1fr_54px_32px_54px] items-center py-0.5 px-1 rounded hover:bg-[var(--bg-surface-hover)]/60 transition"
              >
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {meta.label}
                </span>
                <button
                  type="button"
                  disabled={wCount === 0}
                  onClick={() => onJumpToClassification('white', meta.key)}
                  style={{ color: wCount > 0 ? meta.color : undefined }}
                  className={`text-center text-xs font-bold font-mono-chess rounded py-0.5 ${
                    wCount > 0
                      ? 'hover:underline cursor-pointer'
                      : 'text-[var(--text-muted)] opacity-50 cursor-default'
                  }`}
                >
                  {wCount}
                </button>
                <div className="flex justify-center">
                  <ClassificationBadge classification={meta.key} size="sm" />
                </div>
                <button
                  type="button"
                  disabled={bCount === 0}
                  onClick={() => onJumpToClassification('black', meta.key)}
                  style={{ color: bCount > 0 ? meta.color : undefined }}
                  className={`text-center text-xs font-bold font-mono-chess rounded py-0.5 ${
                    bCount > 0
                      ? 'hover:underline cursor-pointer'
                      : 'text-[var(--text-muted)] opacity-50 cursor-default'
                  }`}
                >
                  {bCount}
                </button>
              </div>
            );
          })}
        </div>

        <hr className="border-[var(--border-subtle)] my-0.5" />

        {/* Estimated Game Rating */}
        <div className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-1">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">Game Rating</span>
          <div className="w-[74px] text-center py-1.5 rounded-md bg-[#f2f1ed] text-[#1f1e1c] font-extrabold text-sm font-mono-chess">
            {review.white.estimatedRating}
          </div>
          <div className="w-[74px] text-center py-1.5 rounded-md bg-[#1c1b19] text-[#f2f1ed] border border-[var(--border-strong)] font-extrabold text-sm font-mono-chess">
            {review.black.estimatedRating}
          </div>
        </div>

        {/* Advanced Stats / Phase Grades */}
        <div className="flex flex-col gap-1.5 pt-1">
          <div className="text-center text-xs font-bold text-[var(--text-primary)] mb-1">
            Phase Breakdown
          </div>
          {phaseRows.map(({ key, label }) => {
            const wg = PHASE_GRADE_META[review.white.phaseGrades[key]];
            const bg = PHASE_GRADE_META[review.black.phaseGrades[key]];
            return (
              <div
                key={key}
                className="grid grid-cols-[1fr_74px_74px] items-center gap-3 px-1 py-0.5"
              >
                <span className="text-xs text-[var(--text-secondary)]">{label}</span>
                <div className="flex justify-center">
                  <span
                    title={`White ${label}: ${wg.label}`}
                    style={{ backgroundColor: wg.bg, color: wg.color }}
                    className="inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-extrabold"
                  >
                    {wg.symbol}
                  </span>
                </div>
                <div className="flex justify-center">
                  <span
                    title={`Black ${label}: ${bg.label}`}
                    style={{ backgroundColor: bg.bg, color: bg.color }}
                    className="inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-extrabold"
                  >
                    {bg.symbol}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Big Green Start Review CTA */}
      <div className="p-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
        <button
          type="button"
          onClick={onStartReview}
          className="btn-review-green w-full py-3 rounded-lg text-base tracking-tight cursor-pointer"
        >
          Start Review
        </button>
      </div>
    </div>
  );
};
