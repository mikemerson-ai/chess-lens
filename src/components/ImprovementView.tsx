import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Play,
  TrendingUp,
} from 'lucide-react';
import type {
  ChessGameRecord,
  MistakeDrillRecord,
  MistakeMotif,
  OpeningColorBucket,
} from '../types/chess';
import { computeImprovementSummary } from '../analytics/improvement';

type OpeningFilter = 'all' | OpeningColorBucket;

const BUCKET_LABELS: Record<OpeningColorBucket, string> = {
  white: 'White',
  'black-e4': 'vs 1.e4',
  'black-d4': 'vs 1.d4',
  'black-other': 'vs Other',
};

interface ImprovementViewProps {
  games: ChessGameRecord[];
  drillProgress: Record<string, MistakeDrillRecord>;
  onJumpToGameMove: (gameId: string, ply: number) => void;
  onStartDailyFix: () => void;
  onDrillMotif: (motif: MistakeMotif) => void;
}

export const ImprovementView: React.FC<ImprovementViewProps> = ({
  games,
  drillProgress,
  onJumpToGameMove,
  onStartDailyFix,
  onDrillMotif,
}) => {
  const [openingFilter, setOpeningFilter] = useState<OpeningFilter>('all');

  const summary = useMemo(
    () => computeImprovementSummary(games, drillProgress),
    [games, drillProgress],
  );

  const filteredOpenings = useMemo(() => {
    const list =
      openingFilter === 'all'
        ? summary.openingDiagnostics
        : summary.openingDiagnostics.filter((o) => o.bucket === openingFilter);
    return list.slice(0, 8);
  }, [summary.openingDiagnostics, openingFilter]);

  const bucketCounts = useMemo(() => {
    const counts: Record<OpeningColorBucket, number> = {
      white: 0,
      'black-e4': 0,
      'black-d4': 0,
      'black-other': 0,
    };
    for (const o of summary.openingDiagnostics) {
      counts[o.bucket] += o.games;
    }
    return counts;
  }, [summary.openingDiagnostics]);

  if (summary.totalReviewedGames === 0) {
    return (
      <div className="h-full overflow-y-auto p-6 min-[900px]:p-10 flex flex-col items-center justify-center text-center gap-3 min-[900px]:gap-4">
        <TrendingUp size={44} className="text-[#81b64c]" />
        <h2 className="text-lg min-[900px]:text-2xl font-extrabold m-0 text-heading-balance">
          Track Your Chess Improvement
        </h2>
        <p className="text-xs min-[900px]:text-[0.9375rem] text-[var(--text-secondary)] max-w-lg leading-relaxed m-0 text-prose">
          Upload your own games under <strong>My Games</strong> and click{' '}
          <strong>Game Review</strong>. This dashboard automatically tracks your accuracy trend,
          estimated game rating, recurring mistakes, and what to focus on next. (Games under{' '}
          <strong>Study PGNs</strong> never affect these stats.)
        </p>
      </div>
    );
  }

  // Mini SVG trend chart dimensions
  const chartW = 560;
  const chartH = 165;
  const padX = 32;
  const padY = 20;
  const pts = summary.timeline;
  const xAt = (i: number) =>
    pts.length <= 1 ? chartW / 2 : padX + (i / (pts.length - 1)) * (chartW - padX * 2);
  const yAt = (acc: number) =>
    chartH - padY - (Math.max(20, Math.min(100, acc)) - 20) / 80 * (chartH - padY * 2);

  const pathD = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.accuracy).toFixed(1)}`)
    .join(' ');

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 min-[900px]:px-10 min-[900px]:py-8">
      <div className="max-w-6xl mx-auto flex flex-col gap-5 min-[900px]:gap-7">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg min-[900px]:text-[clamp(1.375rem,1.1rem+0.7vw,1.75rem)] font-extrabold tracking-tight m-0 flex items-center gap-2.5 text-heading-balance">
              <TrendingUp size={22} className="text-[#81b64c] shrink-0" />
              My Improvement &amp; Common Mistakes
            </h2>
            <p className="text-xs min-[900px]:text-sm text-[var(--text-muted)] m-0 mt-1">
              Based on {summary.totalReviewedGames} reviewed game
              {summary.totalReviewedGames > 1 ? 's' : ''} in My Games
              {summary.totalReviewedGames < 5
                ? ' · Review 5+ games for stronger trend confidence'
                : ''}
            </p>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 min-[900px]:gap-4">
          <div className="rounded-xl min-[900px]:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3.5 min-[900px]:p-5">
            <div className="text-[11px] min-[900px]:text-xs font-semibold text-[var(--text-muted)]">
              Avg Accuracy
            </div>
            <div className="flex items-baseline gap-2 mt-1.5">
              <span className="text-2xl min-[900px]:text-3xl font-extrabold font-mono-chess">
                {summary.avgAccuracy.toFixed(1)}%
              </span>
              {summary.accuracyDelta !== null && (
                <span
                  className={`inline-flex items-center text-xs min-[900px]:text-sm font-bold ${
                    summary.accuracyDelta >= 0 ? 'text-[#81b64c]' : 'text-[#ff7769]'
                  }`}
                >
                  {summary.accuracyDelta >= 0 ? (
                    <ArrowUpRight size={15} />
                  ) : (
                    <ArrowDownRight size={15} />
                  )}
                  {Math.abs(summary.accuracyDelta).toFixed(1)}%
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl min-[900px]:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3.5 min-[900px]:p-5">
            <div className="text-[11px] min-[900px]:text-xs font-semibold text-[var(--text-muted)]">
              Est. Game Rating
            </div>
            <div className="flex items-baseline gap-2 mt-1.5">
              <span className="text-2xl min-[900px]:text-3xl font-extrabold font-mono-chess">
                {summary.avgEstimatedRating}
              </span>
              {summary.ratingDelta !== null && (
                <span
                  className={`inline-flex items-center text-xs min-[900px]:text-sm font-bold ${
                    summary.ratingDelta >= 0 ? 'text-[#81b64c]' : 'text-[#ff7769]'
                  }`}
                >
                  {summary.ratingDelta >= 0 ? '+' : ''}
                  {summary.ratingDelta}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl min-[900px]:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3.5 min-[900px]:p-5">
            <div className="text-[11px] min-[900px]:text-xs font-semibold text-[var(--text-muted)]">
              Blunders / Game
            </div>
            <div className="text-2xl min-[900px]:text-3xl font-extrabold font-mono-chess mt-1.5 text-[#ff7769]">
              {summary.blundersPerGame}
            </div>
          </div>

          <div className="rounded-xl min-[900px]:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3.5 min-[900px]:p-5">
            <div className="text-[11px] min-[900px]:text-xs font-semibold text-[var(--text-muted)]">
              Mistakes &amp; Misses / Game
            </div>
            <div className="text-2xl min-[900px]:text-3xl font-extrabold font-mono-chess mt-1.5 text-[#e6912c]">
              {summary.mistakesPerGame}
            </div>
          </div>
        </div>

        {/* Accuracy Trend Chart + Phase Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] gap-4 min-[900px]:gap-6">
          <div className="rounded-xl min-[900px]:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-4 min-[900px]:p-6 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs min-[900px]:text-base font-bold">
                Accuracy Trend Across Games
              </span>
              <span className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)]">
                Click any dot to open game
              </span>
            </div>
            <div className="flex-1 flex items-center">
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-36 min-[900px]:h-56">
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
                      y={yAt(v) + 4}
                      fontSize="11"
                      fill="var(--text-muted)"
                      className="font-mono-chess"
                    >
                      {v}
                    </text>
                  </g>
                ))}
                {pts.length > 1 && (
                  <path d={pathD} fill="none" stroke="#81b64c" strokeWidth="2.75" strokeLinecap="round" />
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
                      r="6"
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
          </div>

          <div className="rounded-xl min-[900px]:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-4 min-[900px]:p-6 flex flex-col gap-3 min-[900px]:gap-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs min-[900px]:text-base font-bold">Your 6-Skill Profile</span>
              <span className="text-[10px] min-[900px]:text-xs text-[var(--text-muted)]">
                0–100 scale
              </span>
            </div>
            <div className="flex flex-col gap-2.5 min-[900px]:gap-3.5">
              {summary.skillProfile.map((skill) => (
                <div key={skill.id} className="flex flex-col gap-1 min-[900px]:gap-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs min-[900px]:text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[var(--text-primary)] font-semibold">
                        {skill.label}
                      </span>
                      {skill.isWeakness && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] min-[900px]:text-[11px] font-bold uppercase tracking-wide bg-[#e6912c]/20 text-[#f5b060]">
                          Focus
                        </span>
                      )}
                    </div>
                    <span className="font-bold font-mono-chess shrink-0">
                      {skill.score !== null ? `${skill.score}` : '—'}
                    </span>
                  </div>
                  <div className="h-1.5 min-[900px]:h-2 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${skill.score ?? 0}%`,
                        backgroundColor:
                          skill.score === null
                            ? 'transparent'
                            : skill.isWeakness
                              ? '#e6912c'
                              : skill.score >= 82
                                ? '#81b64c'
                                : skill.score >= 68
                                  ? '#f0c15c'
                                  : '#e6912c',
                      }}
                    />
                  </div>
                  <span className="text-[10px] min-[900px]:text-xs text-[var(--text-muted)] leading-snug">
                    {skill.detail}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Action Plan: What to Focus On Next + 5-Min Daily Fix */}
        <div className="rounded-xl min-[900px]:rounded-2xl border border-[#81b64c]/40 bg-[#81b64c]/10 p-4 min-[900px]:p-6 flex flex-col gap-3 min-[900px]:gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2 text-sm min-[900px]:text-lg font-extrabold text-[#9ad162]">
                <Compass size={18} />
                What to Work On Next
              </div>
              {summary.drillStats.totalMistakes > 0 && (
                <div className="text-[11px] min-[900px]:text-xs text-[var(--text-secondary)] flex items-center gap-2.5 flex-wrap">
                  <span>
                    {summary.drillStats.dueCount > 0
                      ? `${summary.drillStats.dueCount} mistake${summary.drillStats.dueCount === 1 ? '' : 's'} due for review`
                      : 'All saved mistakes are caught up'}
                  </span>
                  {summary.drillStats.masteredCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-[#81b64c] font-semibold">
                      <CheckCircle2 size={13} />
                      {summary.drillStats.masteredCount}/{summary.drillStats.totalMistakes} mastered
                    </span>
                  )}
                </div>
              )}
            </div>

            {summary.drillStats.totalMistakes > 0 && (
              <button
                type="button"
                onClick={onStartDailyFix}
                className="btn-review-green inline-flex items-center gap-2 px-3.5 py-2 min-[900px]:px-5 min-[900px]:py-2.5 rounded-full text-xs min-[900px]:text-sm font-bold shrink-0 cursor-pointer"
              >
                <Play size={13} fill="currentColor" />
                <span>
                  {summary.drillStats.dueCount > 0
                    ? `Start 5-Min Daily Fix (${Math.min(5, summary.drillStats.dueCount)})`
                    : 'Practice Top Mistakes'}
                </span>
              </button>
            )}
          </div>
          <ul className="m-0 pl-5 flex flex-col gap-2.5 min-[900px]:gap-3 text-xs min-[900px]:text-[0.9375rem] text-[var(--text-primary)] leading-relaxed text-prose">
            {summary.actionPlan.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
        </div>

        {/* Common Mistakes & Openings */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-4 min-[900px]:gap-6">
          {/* Recurring Mistakes */}
          <div className="rounded-xl min-[900px]:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-4 min-[900px]:p-6 flex flex-col gap-3 min-[900px]:gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs min-[900px]:text-base font-extrabold">
                <AlertTriangle size={17} className="text-[#e6912c]" />
                Common Mistakes You Repeat
              </div>
              <span className="text-[10px] min-[900px]:text-xs text-[var(--text-muted)]">
                Ranked by impact
              </span>
            </div>
            {summary.commonMistakes.length === 0 ? (
              <p className="text-xs min-[900px]:text-sm text-[var(--text-muted)] m-0">
                No recurring mistakes detected yet—great accuracy so far!
              </p>
            ) : (
              <div className="flex flex-col gap-3 min-[900px]:gap-4">
                {summary.commonMistakes.map((item) => (
                  <div
                    key={item.motif}
                    className="rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 min-[900px]:p-4 flex flex-col gap-2 min-[900px]:gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex flex-col gap-0.5">
                        <span className="text-xs min-[900px]:text-[0.9375rem] font-bold leading-snug">
                          {item.label}
                        </span>
                        <span className="text-[10px] min-[900px]:text-xs font-mono-chess text-[var(--text-muted)]">
                          {item.count}× ({item.percentage}%) · −{item.totalWinProbLost}% total win prob
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDrillMotif(item.motif)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 min-[900px]:px-3.5 min-[900px]:py-1.5 rounded-full bg-[#81b64c]/18 text-[#81b64c] border border-[#81b64c]/35 hover:bg-[#81b64c]/28 text-[11px] min-[900px]:text-xs font-bold shrink-0 transition cursor-pointer"
                      >
                        <Play size={11} fill="currentColor" />
                        <span>
                          {item.dueCount > 0 ? `Drill (${item.dueCount} due)` : `Drill (${item.count})`}
                        </span>
                      </button>
                    </div>
                    <p className="text-[11px] min-[900px]:text-sm text-[var(--text-secondary)] m-0 leading-relaxed text-prose">
                      {item.advice}
                    </p>
                    <div className="flex flex-wrap gap-1.5 min-[900px]:gap-2 pt-1">
                      {item.exampleLinks.map((ex, i) => (
                        <button
                          key={`${ex.gameId}-${ex.ply}-${i}`}
                          type="button"
                          onClick={() => onJumpToGameMove(ex.gameId, ex.ply)}
                          className="px-2 py-0.5 min-[900px]:px-2.5 min-[900px]:py-1 rounded-md text-[10px] min-[900px]:text-xs font-semibold bg-[var(--bg-sidebar)] border border-[var(--border-strong)] hover:border-[#81b64c] hover:text-[#81b64c] transition cursor-pointer"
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

          {/* Color-Split Opening & Collapse Diagnostics */}
          <div className="rounded-xl min-[900px]:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-4 min-[900px]:p-6 flex flex-col gap-3 min-[900px]:gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs min-[900px]:text-base font-extrabold">
                <BookOpen size={17} className="text-[#d5a47d]" />
                Opening Leaks by Color
              </div>
            </div>

            {/* Compact Color / First-Move Filter Pills */}
            <div className="flex flex-wrap gap-1.5 min-[900px]:gap-2">
              {(
                [
                  { id: 'all', label: `All (${summary.totalReviewedGames})` },
                  { id: 'white', label: `White (${bucketCounts.white})` },
                  { id: 'black-e4', label: `vs 1.e4 (${bucketCounts['black-e4']})` },
                  { id: 'black-d4', label: `vs 1.d4 (${bucketCounts['black-d4']})` },
                  ...(bucketCounts['black-other'] > 0
                    ? [{ id: 'black-other' as const, label: `vs Other (${bucketCounts['black-other']})` }]
                    : []),
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setOpeningFilter(tab.id)}
                  className={`px-2.5 py-1 min-[900px]:px-3 min-[900px]:py-1.5 rounded-full text-[10px] min-[900px]:text-xs font-bold transition border cursor-pointer ${
                    openingFilter === tab.id
                      ? 'border-[#81b64c] bg-[#81b64c]/20 text-[#81b64c]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {filteredOpenings.length === 0 ? (
              <p className="text-xs min-[900px]:text-sm text-[var(--text-muted)] m-0 py-2">
                No reviewed games in this color bucket yet.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5 min-[900px]:gap-3">
                {filteredOpenings.map((op) => {
                  const wPct = Math.round((op.wins / op.games) * 100);
                  const dPct = Math.round((op.draws / op.games) * 100);
                  const lPct = Math.max(0, 100 - wPct - dPct);
                  return (
                    <div
                      key={`${op.bucket}-${op.opening}`}
                      className="rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 min-[900px]:p-4 flex flex-col gap-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs min-[900px]:text-sm font-bold truncate">
                              {op.opening}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[9px] min-[900px]:text-[11px] font-bold bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-[var(--text-muted)] shrink-0">
                              {BUCKET_LABELS[op.bucket]}
                            </span>
                          </div>
                          <div className="text-[10px] min-[900px]:text-xs text-[var(--text-muted)] mt-0.5">
                            {op.games} game{op.games > 1 ? 's' : ''} · {op.wins}W {op.draws}D {op.losses}L ({op.winRate}% win)
                          </div>
                        </div>
                        <span
                          className={`font-mono-chess text-xs min-[900px]:text-sm font-extrabold shrink-0 ${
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

                      {/* Mini W/D/L bar */}
                      <div className="flex h-1.5 min-[900px]:h-2 w-full rounded-full overflow-hidden bg-[var(--bg-sidebar)]">
                        {wPct > 0 && <div style={{ width: `${wPct}%` }} className="bg-[#81b64c]" />}
                        {dPct > 0 && <div style={{ width: `${dPct}%` }} className="bg-[#8b8986]" />}
                        {lPct > 0 && <div style={{ width: `${lPct}%` }} className="bg-[#ca3431]" />}
                      </div>

                      {(op.earlyCollapseLosses > 0 || op.earlyDeviations > 0 || op.jumpTarget) && (
                        <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] min-[900px]:text-xs">
                          <span
                            className={
                              op.earlyCollapseLosses > 0
                                ? 'text-[#f5b060] font-semibold'
                                : 'text-[var(--text-muted)]'
                            }
                          >
                            {op.earlyCollapseLosses > 0
                              ? `${op.earlyCollapseLosses} of ${op.losses} loss${op.losses === 1 ? '' : 'es'} went wrong before move 15`
                              : op.earlyDeviations > 0
                                ? `${op.earlyDeviations} early book slip${op.earlyDeviations > 1 ? 's' : ''}`
                                : 'Review opening turn'}
                          </span>
                          {op.jumpTarget && (
                            <button
                              type="button"
                              onClick={() =>
                                onJumpToGameMove(op.jumpTarget!.gameId, op.jumpTarget!.ply)
                              }
                              className="px-2 py-0.5 min-[900px]:px-2.5 min-[900px]:py-1 rounded-md font-semibold bg-[var(--bg-sidebar)] border border-[var(--border-strong)] hover:border-[#81b64c] hover:text-[#81b64c] transition cursor-pointer"
                            >
                              Jump {op.jumpTarget.label}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
