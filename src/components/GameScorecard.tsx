import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  Download,
  Loader2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  AiCoachConfig,
  ChessGameRecord,
  MoveClassification,
  SideColor,
  UserProfile,
} from '../types/chess';
import { CLASSIFICATION_LIST, CLASSIFICATION_MAP, PHASE_GRADE_META } from '../utils/classificationMeta';
import {
  buildReviewSummaryText,
  downloadReviewCardPng,
  getReviewOutcomeHeadline,
} from '../utils/exportReviewCard';
import { ChessBoard } from './ChessBoard';
import { ClassificationBadge } from './ClassificationBadge';
import { EvalGraph } from './EvalGraph';
import { getCachedAiText } from '../storage/db';
import { getSummaryAiCacheKey, isAiCoachReady, summarizeGameWithCoach } from '../services/aiCoach';

interface GameScorecardProps {
  game: ChessGameRecord;
  currentPly: number;
  orientation: SideColor;
  boardTheme: UserProfile['boardTheme'];
  drillCount: number;
  aiCoach?: AiCoachConfig;
  onSelectPly: (ply: number) => void;
  onStartReview: () => void;
  onRetryMistakes: () => void;
  onJumpToClassification: (side: SideColor, cls: MoveClassification | MoveClassification[]) => void;
  onBackToMoves: () => void;
}

export const GameScorecard: React.FC<GameScorecardProps> = ({
  game,
  currentPly,
  orientation,
  boardTheme,
  drillCount,
  aiCoach,
  onSelectPly,
  onStartReview,
  onRetryMistakes,
  onJumpToClassification,
  onBackToMoves,
}) => {
  const review = game.review;
  const defaultFocusSide: SideColor = game.userSide === 'black' ? 'black' : 'white';
  const [focusSide, setFocusSide] = useState<SideColor>(defaultFocusSide);
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [coachSummary, setCoachSummary] = useState<string | null>(null);
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);

  const aiEnabled = isAiCoachReady() || Boolean(aiCoach?.apiKey?.trim());

  useEffect(() => {
    let cancelled = false;
    setCoachSummary(null);
    setCoachError(null);
    if (!aiEnabled) return;
    getCachedAiText(getSummaryAiCacheKey(game.id, focusSide))
      .then((entry) => {
        if (!cancelled && entry?.text) setCoachSummary(entry.text);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [game.id, focusSide, aiEnabled]);

  const handleGenerateCoachSummary = async (forceRefresh = false) => {
    if (!aiEnabled) return;
    setCoachLoading(true);
    setCoachError(null);
    try {
      const text = await summarizeGameWithCoach(game, focusSide, aiCoach, forceRefresh);
      setCoachSummary(text);
    } catch (err: any) {
      setCoachError(err?.message || 'Could not generate coach summary.');
    } finally {
      setCoachLoading(false);
    }
  };

  // Sync focus side when switching games
  const hasExplicitUserSide =
    game.collection === 'my-games' && (game.userSide === 'white' || game.userSide === 'black');

  const activeSide: SideColor = focusSide;
  const activeStats = review ? (activeSide === 'white' ? review.white : review.black) : null;

  const headline = useMemo(
    () => getReviewOutcomeHeadline(game, activeSide),
    [game, activeSide],
  );

  // Board snapshot for mobile summary: uses scrubbed ply if user tapped eval wave, else final position
  const snapshotData = useMemo(() => {
    const targetPly =
      currentPly > 0 && currentPly <= game.plies.length ? currentPly : game.plies.length;
    const plyObj = targetPly > 0 ? game.plies[targetPly - 1] : null;
    return {
      fen: plyObj?.fenAfter || game.startingFen,
      lastMove: plyObj ? { from: plyObj.from, to: plyObj.to } : null,
      ply: targetPly,
    };
  }, [game, currentPly]);

  if (!review || !activeStats) return null;

  const phaseRows: { key: keyof typeof review.white.phaseGrades; label: string }[] = [
    { key: 'opening', label: 'Opening' },
    { key: 'tactics', label: 'Tactics' },
    { key: 'strategy', label: 'Strategy' },
    { key: 'endgame', label: 'Endgame' },
  ];

  const goodTotal =
    activeStats.counts.excellent + activeStats.counts.good + activeStats.counts.book;

  const summaryCards: {
    id: string;
    label: string;
    count: number;
    badgeKey: MoveClassification;
    jumpKeys: MoveClassification[];
  }[] = [
    {
      id: 'best',
      label: 'Best',
      count: activeStats.counts.best,
      badgeKey: 'best',
      jumpKeys: ['best'],
    },
    {
      id: 'good',
      label: 'Good',
      count: goodTotal,
      badgeKey: 'good',
      jumpKeys: ['excellent', 'good', 'book'],
    },
    {
      id: 'inaccuracy',
      label: 'Inaccuracy',
      count: activeStats.counts.inaccuracy,
      badgeKey: 'inaccuracy',
      jumpKeys: ['inaccuracy'],
    },
    {
      id: 'mistake',
      label: 'Mistake',
      count: activeStats.counts.mistake,
      badgeKey: 'mistake',
      jumpKeys: ['mistake'],
    },
    {
      id: 'blunder',
      label: 'Blunder',
      count: activeStats.counts.blunder,
      badgeKey: 'blunder',
      jumpKeys: ['blunder'],
    },
    {
      id: 'miss',
      label: 'Missed',
      count: activeStats.counts.miss,
      badgeKey: 'miss',
      jumpKeys: ['miss'],
    },
  ];

  const handleCopySummary = () => {
    const text = buildReviewSummaryText(game, activeSide);
    if (!text) return;
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadPng = () => {
    downloadReviewCardPng(game, activeSide, orientation, boardTheme);
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 1800);
  };

  const userSideLabel = (side: SideColor) => {
    if (hasExplicitUserSide) {
      return game.userSide === side ? 'You' : 'Opp';
    }
    return side === 'white' ? 'White' : 'Black';
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[var(--bg-app)] min-[900px]:bg-[var(--bg-sidebar)]">
      {/* Clean Editorial Header */}
      <header className="flex items-center justify-between px-4 pt-3 pb-2.5 shrink-0 safe-top">
        <button
          type="button"
          onClick={onBackToMoves}
          className="w-10 h-10 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-primary)] shadow-xs transition cursor-pointer"
          title="Back to moves"
          aria-label="Back to moves"
        >
          <ArrowLeft size={17} />
        </button>

        <h1 className="text-[15px] font-semibold tracking-tight m-0 text-[var(--text-primary)]">
          Game review
        </h1>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopySummary}
            className="w-10 h-10 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-primary)] shadow-xs transition cursor-pointer"
            title={copied ? 'Copied summary!' : 'Copy review summary'}
            aria-label="Copy review summary"
          >
            {copied ? <Check size={16} className="text-[#81b64c]" /> : <Copy size={15} />}
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="w-10 h-10 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-primary)] shadow-xs transition cursor-pointer"
            title={downloaded ? 'Downloaded PNG!' : 'Download summary image (PNG)'}
            aria-label="Download summary image"
          >
            {downloaded ? <Check size={16} className="text-[#81b64c]" /> : <Download size={15} />}
          </button>
        </div>
      </header>

      {/* Scrollable Summary Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 min-[900px]:px-6 pb-5 pt-1 min-[900px]:pt-2 flex flex-col gap-4 min-[900px]:gap-5 max-w-[520px] min-[900px]:max-w-none w-full mx-auto">
        {/* Hero Headline + Accuracy & You/Opp Toggle */}
        <div className="flex items-start justify-between gap-3 pt-1">
          <div className="min-w-0 flex-1">
            <h2 className="font-editorial text-[26px] min-[900px]:text-[28px] leading-[1.12] font-semibold tracking-tight text-[var(--text-primary)] m-0">
              {headline}
            </h2>
            <p className="mt-1.5 mb-0 text-xs min-[900px]:text-sm text-[var(--text-muted)] truncate">
              {review.openingName} · Est. {activeStats.estimatedRating}
            </p>
          </div>

          <div className="flex flex-col items-end shrink-0">
            <span className="font-editorial text-[28px] min-[900px]:text-[30px] leading-none font-semibold text-[var(--text-primary)]">
              {activeStats.accuracy.toFixed(1)}%
            </span>
            <span className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)] mt-0.5">
              accuracy
            </span>

            {/* Segmented You / Opp (or White / Black) Toggle */}
            <div
              role="group"
              aria-label="Select player summary"
              className="mt-2 inline-flex p-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
            >
              {(['white', 'black'] as const).map((side) => {
                const isSelected = activeSide === side;
                return (
                  <button
                    key={side}
                    type="button"
                    onClick={() => setFocusSide(side)}
                    className={`px-2.5 min-[900px]:px-3 py-0.5 min-[900px]:py-1 rounded-full text-[11px] min-[900px]:text-xs font-semibold transition cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {userSideLabel(side)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Mobile Hero Board Snapshot + Slim Eval Wave (Desktop already displays full board beside sidebar) */}
        <div className="min-[900px]:hidden rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-3 flex flex-col items-center gap-2.5 shadow-[var(--shadow-card)]">
          <div className="w-full max-w-[min(66vw,270px)]">
            <ChessBoard
              fen={snapshotData.fen}
              orientation={orientation}
              theme={boardTheme}
              lastMove={snapshotData.lastMove}
              compact
            />
          </div>
          <EvalGraph
            moves={review.moves}
            currentPly={snapshotData.ply}
            onSelectPly={onSelectPly}
            height={42}
            variant="minimal"
          />
        </div>

        {/* Desktop Minimal Eval Wave Card */}
        <div className="hidden min-[900px]:block">
          <EvalGraph
            moves={review.moves}
            currentPly={currentPly}
            onSelectPly={onSelectPly}
            height={56}
            variant="minimal"
          />
        </div>

        {/* Dynamic Brilliant / Great Highlight Chips (only shown if > 0) */}
        {(activeStats.counts.brilliant > 0 || activeStats.counts.great > 0) && (
          <div className="flex flex-wrap items-center gap-2">
            {activeStats.counts.brilliant > 0 && (
              <button
                type="button"
                onClick={() => onJumpToClassification(activeSide, 'brilliant')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1bada6]/15 border border-[#1bada6]/35 text-xs font-bold text-[#26c2a3] hover:bg-[#1bada6]/25 transition cursor-pointer"
              >
                <ClassificationBadge classification="brilliant" size="xs" />
                <span>
                  {activeStats.counts.brilliant} Brilliant
                </span>
              </button>
            )}
            {activeStats.counts.great > 0 && (
              <button
                type="button"
                onClick={() => onJumpToClassification(activeSide, 'great')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#5c8bb0]/15 border border-[#5c8bb0]/35 text-xs font-bold text-[#7fb2db] hover:bg-[#5c8bb0]/25 transition cursor-pointer"
              >
                <ClassificationBadge classification="great" size="xs" />
                <span>
                  {activeStats.counts.great} Great
                </span>
              </button>
            )}
          </div>
        )}

        {/* 3x2 Tappable Move Stat Cards */}
        <div className="grid grid-cols-3 gap-2.5 min-[900px]:gap-3">
          {summaryCards.map((card) => {
            const clickable = card.count > 0;
            return (
              <button
                key={card.id}
                type="button"
                disabled={!clickable}
                onClick={() => onJumpToClassification(activeSide, card.jumpKeys)}
                className={`rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3 py-3 min-[900px]:px-4 min-[900px]:py-3.5 text-left flex flex-col gap-1.5 shadow-[var(--shadow-card)] transition ${
                  clickable
                    ? 'hover:border-[var(--border-strong)] hover:-translate-y-[1px] active:translate-y-0 cursor-pointer'
                    : 'opacity-70 cursor-default'
                }`}
              >
                <div className="flex items-center gap-2">
                  <ClassificationBadge classification={card.badgeKey} size="md" />
                  <span className="text-lg min-[900px]:text-xl font-bold leading-none text-[var(--text-primary)]">
                    {card.count}
                  </span>
                </div>
                <span className="text-[11px] min-[900px]:text-xs font-medium text-[var(--text-muted)]">
                  {card.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Optional AI Coach Narrative Summary (auto-visible when Google AI key is saved) */}
        {aiEnabled && (
          <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-3.5 min-[900px]:p-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs min-[900px]:text-sm font-bold text-[#81b64c]">
                <Sparkles size={14} />
                Coach Summary
              </span>
              {coachSummary && !coachLoading && (
                <button
                  type="button"
                  onClick={() => handleGenerateCoachSummary(true)}
                  className="text-[10px] min-[900px]:text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Refresh
                </button>
              )}
            </div>

            {coachLoading ? (
              <div className="flex items-center gap-2 text-xs min-[900px]:text-sm text-[var(--text-secondary)] py-1">
                <Loader2 size={14} className="animate-spin text-[#81b64c]" />
                <span>Writing your game story...</span>
              </div>
            ) : coachSummary ? (
              <p className="font-editorial text-[14.5px] min-[900px]:text-base leading-relaxed text-[var(--text-primary)] m-0 text-prose">
                {coachSummary}
              </p>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs min-[900px]:text-sm text-[var(--text-secondary)]">
                  Get a concise story of your game &amp; 1 habit for next time.
                </span>
                <button
                  type="button"
                  onClick={() => handleGenerateCoachSummary(false)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#81b64c]/18 text-[#81b64c] border border-[#81b64c]/35 hover:bg-[#81b64c]/28 text-xs font-bold shrink-0 transition cursor-pointer"
                >
                  <Sparkles size={11} />
                  Summarize
                </button>
              </div>
            )}

            {coachError && (
              <div className="text-[11px] min-[900px]:text-xs text-[#ff7769]">{coachError}</div>
            )}
          </div>
        )}

        {/* Expandable Full Stats & Phase Breakdown (Native <details>) */}
        <details className="editorial-details rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)]">
          <summary className="flex items-center justify-between px-3.5 min-[900px]:px-4 py-3 min-[900px]:py-3.5 text-xs min-[900px]:text-sm font-semibold text-[var(--text-secondary)] select-none">
            <span>Full stats &amp; phase breakdown</span>
            <ChevronDown size={16} className="details-chevron text-[var(--text-muted)]" />
          </summary>

          <div className="px-3.5 min-[900px]:px-4 pb-4 pt-1.5 border-t border-[var(--border-subtle)] flex flex-col gap-4">
            {/* Both Players Accuracy & Estimated Rating */}
            <div className="grid grid-cols-[1fr_76px_76px] items-center gap-2 pt-1.5 text-xs min-[900px]:text-sm">
              <span className="font-semibold text-[var(--text-muted)]">Player</span>
              <span className="text-center font-semibold truncate text-[var(--text-secondary)]">
                {game.headers.white}
              </span>
              <span className="text-center font-semibold truncate text-[var(--text-secondary)]">
                {game.headers.black}
              </span>

              <span className="text-[var(--text-secondary)]">Accuracy</span>
              <div className="text-center py-1 rounded-lg bg-[#f2f1ed] text-[#1f1e1c] font-bold font-mono-chess">
                {review.white.accuracy.toFixed(1)}%
              </div>
              <div className="text-center py-1 rounded-lg bg-[#1c1b19] text-[#f2f1ed] border border-[var(--border-strong)] font-bold font-mono-chess">
                {review.black.accuracy.toFixed(1)}%
              </div>

              <span className="text-[var(--text-secondary)]">Est. Rating</span>
              <div className="text-center py-1 rounded-lg bg-[var(--bg-surface)] font-bold font-mono-chess">
                {review.white.estimatedRating}
              </div>
              <div className="text-center py-1 rounded-lg bg-[var(--bg-surface)] font-bold font-mono-chess">
                {review.black.estimatedRating}
              </div>
            </div>

            {/* Phase Grades */}
            <div className="flex flex-col gap-2 pt-1.5 border-t border-[var(--border-subtle)]">
              <span className="text-[11px] min-[900px]:text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Phase Breakdown
              </span>
              {phaseRows.map(({ key, label }) => {
                const wg = PHASE_GRADE_META[review.white.phaseGrades[key]];
                const bg = PHASE_GRADE_META[review.black.phaseGrades[key]];
                return (
                  <div
                    key={key}
                    className="grid grid-cols-[1fr_76px_76px] items-center gap-2 py-0.5 text-xs min-[900px]:text-sm"
                  >
                    <span className="text-[var(--text-secondary)]">{label}</span>
                    <div className="flex justify-center">
                      <span
                        title={`White ${label}: ${wg.label}`}
                        style={{ backgroundColor: wg.bg, color: wg.color }}
                        className="inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-extrabold"
                      >
                        {wg.symbol}
                      </span>
                    </div>
                    <div className="flex justify-center">
                      <span
                        title={`Black ${label}: ${bg.label}`}
                        style={{ backgroundColor: bg.bg, color: bg.color }}
                        className="inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-extrabold"
                      >
                        {bg.symbol}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Complete 10-Row White vs Black Classification Breakdown */}
            <div className="flex flex-col gap-1.5 pt-1.5 border-t border-[var(--border-subtle)]">
              <span className="text-[11px] min-[900px]:text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">
                All Classifications
              </span>
              {CLASSIFICATION_LIST.map((meta) => {
                const wCount = review.white.counts[meta.key];
                const bCount = review.black.counts[meta.key];
                return (
                  <div
                    key={meta.key}
                    className="grid grid-cols-[1fr_48px_28px_48px] items-center py-0.5 rounded hover:bg-[var(--bg-surface-hover)]/60 transition"
                  >
                    <span className="text-xs min-[900px]:text-sm text-[var(--text-secondary)]">
                      {meta.label}
                    </span>
                    <button
                      type="button"
                      disabled={wCount === 0}
                      onClick={() => onJumpToClassification('white', meta.key)}
                      style={{ color: wCount > 0 ? CLASSIFICATION_MAP[meta.key].color : undefined }}
                      className={`text-center text-xs min-[900px]:text-sm font-bold font-mono-chess rounded py-0.5 ${
                        wCount > 0
                          ? 'hover:underline cursor-pointer'
                          : 'text-[var(--text-muted)] opacity-45 cursor-default'
                      }`}
                    >
                      {wCount}
                    </button>
                    <div className="flex justify-center">
                      <ClassificationBadge classification={meta.key} size="xs" />
                    </div>
                    <button
                      type="button"
                      disabled={bCount === 0}
                      onClick={() => onJumpToClassification('black', meta.key)}
                      style={{ color: bCount > 0 ? CLASSIFICATION_MAP[meta.key].color : undefined }}
                      className={`text-center text-xs min-[900px]:text-sm font-bold font-mono-chess rounded py-0.5 ${
                        bCount > 0
                          ? 'hover:underline cursor-pointer'
                          : 'text-[var(--text-muted)] opacity-45 cursor-default'
                      }`}
                    >
                      {bCount}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </details>
      </div>

      {/* Bottom Pill CTA + Secondary Retry Link */}
      <div className="px-4 min-[900px]:px-6 pt-2.5 pb-4 shrink-0 safe-bottom max-w-[520px] min-[900px]:max-w-none w-full mx-auto flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={onStartReview}
          style={{
            backgroundColor: 'var(--cta-primary-bg)',
            color: 'var(--cta-primary-text)',
          }}
          className="w-full py-3.5 rounded-full font-bold text-[15px] min-[900px]:text-base tracking-tight shadow-md hover:brightness-105 active:scale-[0.99] transition cursor-pointer"
        >
          Full review
        </button>

        {drillCount > 0 && (
          <button
            type="button"
            onClick={onRetryMistakes}
            className="inline-flex items-center gap-1.5 py-1 text-xs min-[900px]:text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <RotateCcw size={13} />
            <span>
              Retry {drillCount} {drillCount === 1 ? 'mistake' : 'mistakes'}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
