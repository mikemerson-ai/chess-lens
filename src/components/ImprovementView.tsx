import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Compass,
  TrendingUp,
} from 'lucide-react';
import type { ChessGameRecord } from '../types/chess';
import { computeImprovementSummary } from '../analytics/improvement';

interface ImprovementViewProps {
  games: ChessGameRecord[];
  onJumpToGameMove: (gameId: string, ply: number) => void;
}

export const ImprovementView: React.FC<ImprovementViewProps> = ({
  games,
  onJumpToGameMove,
}) => {
  const summary = useMemo(() => computeImprovementSummary(games), [games]);

  if (summary.totalReviewedGames === 0) {
    return (
      <div className="h-full overflow-y-auto p-6 flex flex-col items-center justify-center text-center gap-3">
        <TrendingUp size={40} className="text-[#81b64c]" />
        <h2 className="text-lg font-extrabold m-0">Track Your Chess Improvement</h2>
        <p className="text-xs text-[var(--text-secondary)] max-w-md leading-relaxed m-0">
          Upload your own games under <strong>My Games</strong> and click{' '}
          <strong>Game Review</strong>. This dashboard automatically tracks your accuracy trend,
          estimated game rating, recurring mistakes, and what to focus on next. (Games under{' '}
          <strong>Study PGNs</strong> never affect these stats.)
        </p>
      </div>
    );
  }

  // Mini SVG trend chart dimensions
  const chartW = 540;
  const chartH = 120;
  const padX = 24;
  const padY = 16;
  const pts = summary.timeline;
  const xAt = (i: number) =>
    pts.length <= 1 ? chartW / 2 : padX + (i / (pts.length - 1)) * (chartW - padX * 2);
  const yAt = (acc: number) =>
    chartH - padY - (Math.max(20, Math.min(100, acc)) - 20) / 80 * (chartH - padY * 2);

  const pathD = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.accuracy).toFixed(1)}`)
    .join(' ');

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <div className="max-w-4xl mx-auto flex flex-col gap-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold m-0 flex items-center gap-2">
              <TrendingUp size={20} className="text-[#81b64c]" />
              My Improvement &amp; Common Mistakes
            </h2>
            <p className="text-xs text-[var(--text-muted)] m-0 mt-0.5">
              Based on {summary.totalReviewedGames} reviewed game
              {summary.totalReviewedGames > 1 ? 's' : ''} in My Games
              {summary.totalReviewedGames < 5
                ? ' · Review 5+ games for stronger trend confidence'
                : ''}
            </p>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3.5">
            <div className="text-[11px] font-semibold text-[var(--text-muted)]">Avg Accuracy</div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold font-mono-chess">
                {summary.avgAccuracy.toFixed(1)}%
              </span>
              {summary.accuracyDelta !== null && (
                <span
                  className={`inline-flex items-center text-xs font-bold ${
                    summary.accuracyDelta >= 0 ? 'text-[#81b64c]' : 'text-[#ff7769]'
                  }`}
                >
                  {summary.accuracyDelta >= 0 ? (
                    <ArrowUpRight size={14} />
                  ) : (
                    <ArrowDownRight size={14} />
                  )}
                  {Math.abs(summary.accuracyDelta).toFixed(1)}%
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3.5">
            <div className="text-[11px] font-semibold text-[var(--text-muted)]">
              Est. Game Rating
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold font-mono-chess">
                {summary.avgEstimatedRating}
              </span>
              {summary.ratingDelta !== null && (
                <span
                  className={`inline-flex items-center text-xs font-bold ${
                    summary.ratingDelta >= 0 ? 'text-[#81b64c]' : 'text-[#ff7769]'
                  }`}
                >
                  {summary.ratingDelta >= 0 ? '+' : ''}
                  {summary.ratingDelta}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3.5">
            <div className="text-[11px] font-semibold text-[var(--text-muted)]">
              Blunders / Game
            </div>
            <div className="text-2xl font-extrabold font-mono-chess mt-1 text-[#ff7769]">
              {summary.blundersPerGame}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3.5">
            <div className="text-[11px] font-semibold text-[var(--text-muted)]">
              Mistakes &amp; Misses / Game
            </div>
            <div className="text-2xl font-extrabold font-mono-chess mt-1 text-[#e6912c]">
              {summary.mistakesPerGame}
            </div>
          </div>
        </div>

        {/* Accuracy Trend Chart + Phase Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.6fr_1fr] gap-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">Accuracy Trend Across Games</span>
              <span className="text-[11px] text-[var(--text-muted)]">Click any dot to open game</span>
            </div>
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-32">
              {[40, 60, 80, 100].map((v) => (
                <g key={v}>
                  <line
                    x1={padX}
                    y1={yAt(v)}
                    x2={chartW - padX}
                    y2={yAt(v)}
                    stroke="var(--border-subtle)"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={4}
                    y={yAt(v) + 3}
                    fontSize="9"
                    fill="var(--text-muted)"
                    className="font-mono-chess"
                  >
                    {v}
                  </text>
                </g>
              ))}
              {pts.length > 1 && (
                <path d={pathD} fill="none" stroke="#81b64c" strokeWidth="2.5" strokeLinecap="round" />
              )}
              {pts.map((p, i) => (
                <g
                  key={p.gameId}
                  onClick={() => onJumpToGameMove(p.gameId, 0)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={xAt(i)}
                    cy={yAt(p.accuracy)}
                    r="5.5"
                    fill={
                      p.result === 'win'
                        ? '#81b64c'
                        : p.result === 'loss'
                          ? '#ca3431'
                          : '#96af8b'
                    }
                    stroke="#262421"
                    strokeWidth="2"
                  >
                    <title>
                      {p.label} ({p.date}) — {p.accuracy}% accuracy · Est. {p.estimatedRating}
                    </title>
                  </circle>
                </g>
              ))}
            </svg>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-4 flex flex-col gap-3">
            <span className="text-xs font-bold">Phase Accuracy</span>
            {(
              [
                { label: 'Opening', val: summary.phaseAverages.opening },
                { label: 'Middlegame', val: summary.phaseAverages.middlegame },
                { label: 'Endgame', val: summary.phaseAverages.endgame },
              ] as const
            ).map(({ label, val }) => (
              <div key={label} className="flex flex-col gap-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)] font-medium">{label}</span>
                  <span className="font-bold font-mono-chess">
                    {val !== null ? `${val.toFixed(1)}%` : '—'}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${val ?? 0}%`,
                      backgroundColor:
                        val === null
                          ? 'transparent'
                          : val >= 82
                            ? '#81b64c'
                            : val >= 70
                              ? '#f0c15c'
                              : '#e6912c',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Action Plan: What to Focus On Next */}
        <div className="rounded-xl border border-[#81b64c]/40 bg-[#81b64c]/10 p-4 flex flex-col gap-2.5">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#9ad162]">
            <Compass size={16} />
            What to Work On Next
          </div>
          <ul className="m-0 pl-4 flex flex-col gap-2 text-xs text-[var(--text-primary)] leading-relaxed">
            {summary.actionPlan.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
        </div>

        {/* Common Mistakes & Openings */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1fr] gap-4">
          {/* Recurring Mistakes */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-4 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <AlertTriangle size={15} className="text-[#e6912c]" />
              Common Mistakes You Repeat
            </div>
            {summary.commonMistakes.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] m-0">
                No recurring mistakes detected yet—great accuracy so far!
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {summary.commonMistakes.map((item) => (
                  <div
                    key={item.motif}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{item.label}</span>
                      <span className="text-[11px] font-mono-chess font-bold px-2 py-0.5 rounded bg-[#e6912c]/20 text-[#f5b060]">
                        {item.count}× ({item.percentage}%)
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                      {item.advice}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {item.exampleLinks.map((ex, i) => (
                        <button
                          key={`${ex.gameId}-${ex.ply}-${i}`}
                          type="button"
                          onClick={() => onJumpToGameMove(ex.gameId, ex.ply)}
                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--bg-sidebar)] border border-[var(--border-strong)] hover:border-[#81b64c] hover:text-[#81b64c] transition"
                        >
                          {ex.san} · {ex.gameTitle}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Opening Performance */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-4 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <BookOpen size={15} className="text-[#d5a47d]" />
              Performance by Opening
            </div>
            <div className="flex flex-col gap-2">
              {summary.weakestOpenings.map((op) => (
                <div
                  key={op.opening}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{op.opening}</div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {op.games} game{op.games > 1 ? 's' : ''}
                      {op.earlyDeviations > 0
                        ? ` · ${op.earlyDeviations} early book slip${op.earlyDeviations > 1 ? 's' : ''}`
                        : ''}
                    </div>
                  </div>
                  <span
                    className={`font-mono-chess text-xs font-extrabold shrink-0 ${
                      op.avgAccuracy >= 82
                        ? 'text-[#81b64c]'
                        : op.avgAccuracy >= 70
                          ? 'text-[#f0c15c]'
                          : 'text-[#ff7769]'
                    }`}
                  >
                    {op.avgAccuracy}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
