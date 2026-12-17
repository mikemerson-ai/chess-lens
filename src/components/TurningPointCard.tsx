import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, RotateCcw } from 'lucide-react';
import type { AnalyzedMove, SideColor } from '../types/chess';
import { applyUciMove } from '../engine/pgnParser';
import { formatEvalLabel } from '../engine/analyzer';
import { BOARD_THEMES, CLASSIFICATION_MAP } from '../utils/classificationMeta';
import { ChessBoard, type BoardArrow } from './ChessBoard';
import { ClassificationBadge } from './ClassificationBadge';
import { FigurineSan } from './ChessPieces';

interface TurningPointCardProps {
  move: AnalyzedMove;
  orientation: SideColor;
  boardTheme: keyof typeof BOARD_THEMES;
  onOpenOnBoard: (ply: number, previewLineUci?: string[]) => void;
}

/**
 * Interactive Turning Point & Must-Know Variation card.
 * Includes an interactive mini-diagram where users can click any move in the
 * best variation (or refutation) to watch the pieces & arrows move right inside the card.
 */
export const TurningPointCard: React.FC<TurningPointCardProps> = ({
  move,
  orientation,
  boardTheme,
  onOpenOnBoard,
}) => {
  const [lineMode, setLineMode] = useState<'best' | 'played'>(
    move.turningPointKind === 'positive' ? 'played' : 'best',
  );
  const [stepIdx, setStepIdx] = useState(0); // 0 = before move (or starting snapshot), 1..N = stepped moves

  const bestLine = move.topLines[0];
  const altLine = move.topLines[1];

  // Build steppable sequence for the chosen mode
  const sequence = useMemo(() => {
    const startFen = move.fenBefore;
    const ucis: string[] =
      lineMode === 'best'
        ? (bestLine?.pvUci || []).slice(0, 6)
        : [move.uci, ...(move.playedLine?.pvUci || []).slice(0, 5)];

    const frames: { fen: string; san?: string; uci?: string; from?: string; to?: string }[] = [
      { fen: startFen },
    ];
    let curFen = startFen;
    for (const uci of ucis) {
      const res = applyUciMove(curFen, uci);
      if (!res) break;
      curFen = res.fen;
      frames.push({ fen: res.fen, san: res.san, uci, from: res.from, to: res.to });
    }
    return frames;
  }, [move, lineMode, bestLine]);

  const clampedStep = Math.min(stepIdx, sequence.length - 1);
  const currentFrame = sequence[clampedStep];

  const arrows: BoardArrow[] = useMemo(() => {
    const list: BoardArrow[] = [];
    if (clampedStep === 0) {
      if (move.bestMoveUci && move.bestMoveUci.length >= 4) {
        list.push({
          from: move.bestMoveUci.slice(0, 2),
          to: move.bestMoveUci.slice(2, 4),
          color: '#81b64c',
          opacity: 0.88,
        });
      }
      if (move.uci !== move.bestMoveUci) {
        list.push({
          from: move.from,
          to: move.to,
          color: CLASSIFICATION_MAP[move.classification].bgColor,
          opacity: 0.72,
        });
      }
    } else if (clampedStep < sequence.length - 1) {
      const next = sequence[clampedStep + 1];
      if (next.from && next.to) {
        list.push({
          from: next.from,
          to: next.to,
          color: lineMode === 'best' ? '#81b64c' : '#e6912c',
          opacity: 0.82,
        });
      }
    }
    return list;
  }, [clampedStep, move, sequence, lineMode]);

  const kindBadge =
    move.turningPointKind === 'positive'
      ? { label: 'Positive Turning Point', cls: 'bg-[#26c2a3]/20 text-[#26c2a3] border-[#26c2a3]/40' }
      : move.turningPointKind === 'negative'
        ? { label: 'Critical Mistake', cls: 'bg-[#ca3431]/20 text-[#ff7769] border-[#ca3431]/40' }
        : { label: 'Must-Know Variation', cls: 'bg-[#5c8bb0]/20 text-[#7fb2db] border-[#5c8bb0]/40' };

  return (
    <div className="rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 min-[900px]:p-4 flex flex-col gap-2.5 min-[900px]:gap-3">
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ClassificationBadge classification={move.classification} size="sm" />
          <span className="font-bold text-sm min-[900px]:text-base truncate">
            {move.moveNumber}
            {move.color === 'white' ? '.' : '...'}{' '}
            <FigurineSan san={move.san} />
          </span>
          <span className={`text-[10px] min-[900px]:text-xs font-semibold px-2 py-0.5 rounded border ${kindBadge.cls}`}>
            {kindBadge.label}
          </span>
        </div>
        <span className="font-mono-chess text-xs min-[900px]:text-sm text-[var(--text-muted)] shrink-0">
          {formatEvalLabel(move.evalBeforeCp, move.evalBeforeMate)} →{' '}
          {formatEvalLabel(move.evalAfterCp, move.evalAfterMate)}
        </span>
      </div>

      {/* Interactive Mini-Diagram + Variation controls */}
      <div className="grid grid-cols-1 min-[420px]:grid-cols-[140px_1fr] min-[900px]:grid-cols-[160px_1fr] gap-3 min-[900px]:gap-4 items-start">
        <div className="flex flex-col gap-1.5 w-[176px] mx-auto min-[420px]:w-full min-[420px]:mx-0">
          <ChessBoard
            fen={currentFrame.fen}
            orientation={orientation}
            theme={boardTheme}
            compact
            lastMove={
              currentFrame.from && currentFrame.to
                ? { from: currentFrame.from, to: currentFrame.to }
                : null
            }
            arrows={arrows}
            badge={
              clampedStep === 1 && lineMode === 'played'
                ? { square: move.to, classification: move.classification }
                : null
            }
          />
          <div className="flex items-center justify-between bg-[var(--bg-sidebar)] rounded px-1.5 py-0.5 border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setStepIdx(0)}
              disabled={clampedStep === 0}
              className="p-1 rounded hover:bg-[var(--bg-surface-hover)] disabled:opacity-35 cursor-pointer"
              title="Reset diagram"
            >
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
              disabled={clampedStep === 0}
              className="p-1 rounded hover:bg-[var(--bg-surface-hover)] disabled:opacity-35 cursor-pointer"
              title="Previous move"
            >
              <ChevronLeft size={15} />
            </button>
            <span className="text-[10px] min-[900px]:text-xs font-mono-chess text-[var(--text-muted)]">
              {clampedStep}/{Math.max(0, sequence.length - 1)}
            </span>
            <button
              type="button"
              onClick={() => setStepIdx((s) => Math.min(sequence.length - 1, s + 1))}
              disabled={clampedStep >= sequence.length - 1}
              className="p-1 rounded hover:bg-[var(--bg-surface-hover)] disabled:opacity-35 cursor-pointer"
              title="Next move"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 min-[900px]:gap-2.5 min-w-0">
          <p className="text-xs min-[900px]:text-sm text-[var(--text-secondary)] leading-relaxed m-0 text-prose">
            {move.commentary}
          </p>

          {/* Line toggle: Best Line vs What Happened */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setLineMode('best');
                setStepIdx(1);
              }}
              className={`px-2.5 py-1 rounded text-[11px] min-[900px]:text-xs font-semibold transition cursor-pointer ${
                lineMode === 'best'
                  ? 'bg-[#81b64c] text-white'
                  : 'bg-[var(--bg-sidebar)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              Best Line
            </button>
            <button
              type="button"
              onClick={() => {
                setLineMode('played');
                setStepIdx(1);
              }}
              className={`px-2.5 py-1 rounded text-[11px] min-[900px]:text-xs font-semibold transition cursor-pointer ${
                lineMode === 'played'
                  ? 'bg-[#5c8bb0] text-white'
                  : 'bg-[var(--bg-sidebar)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              Played Line
            </button>
          </div>

          {/* Clickable variation move pills */}
          <div className="flex flex-wrap gap-1.5">
            {sequence.slice(1).map((frame, i) => {
              const idx = i + 1;
              const active = clampedStep === idx;
              return (
                <button
                  key={`${frame.uci}-${idx}`}
                  type="button"
                  onClick={() => setStepIdx(idx)}
                  className={`px-2 py-0.5 rounded text-[11px] min-[900px]:text-xs font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-[#81b64c] text-white'
                      : 'bg-[var(--bg-sidebar)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)]'
                  }`}
                >
                  <FigurineSan san={frame.san || ''} />
                </button>
              );
            })}
          </div>

          {altLine && altLine.pvSan.length > 0 && (
            <div className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)]">
              Alt:{' '}
              <span className="font-medium text-[var(--text-secondary)]">
                {altLine.pvSan.slice(0, 4).join(' ')}
              </span>{' '}
              ({formatEvalLabel(altLine.cp, altLine.mate)})
            </div>
          )}

          <button
            type="button"
            onClick={() => onOpenOnBoard(move.ply, bestLine?.pvUci)}
            className="self-start inline-flex items-center gap-1.5 text-[11px] min-[900px]:text-xs font-semibold text-[#81b64c] hover:underline mt-0.5 cursor-pointer"
          >
            <ExternalLink size={13} />
            Explore on Main Board
          </button>
        </div>
      </div>
    </div>
  );
};
