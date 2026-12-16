import React from 'react';
import type { AnalyzedMove } from '../types/chess';
import { scoreToWhiteWinProb } from '../engine/analyzer';
import { CLASSIFICATION_MAP } from '../utils/classificationMeta';

interface EvalGraphProps {
  moves: AnalyzedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  height?: number;
  variant?: 'classic' | 'minimal';
}

export const EvalGraph: React.FC<EvalGraphProps> = ({
  moves,
  currentPly,
  onSelectPly,
  height = 72,
  variant = 'classic',
}) => {
  if (moves.length === 0) return null;

  const width = 360;
  const points = [
    { ply: 0, whitePct: 50, move: null as AnalyzedMove | null },
    ...moves.map((m) => ({
      ply: m.ply,
      whitePct: scoreToWhiteWinProb(m.evalAfterCp, m.evalAfterMate),
      move: m,
    })),
  ];

  const xFor = (idx: number) =>
    points.length <= 1 ? 0 : (idx / (points.length - 1)) * width;
  const yFor = (whitePct: number) => height - (whitePct / 100) * height;

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(pt.whitePct).toFixed(1)}`)
    .join(' ');
  const whiteFillPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

  const currentIdx = Math.max(0, Math.min(points.length - 1, currentPly));
  const curX = xFor(currentIdx);
  const curY = yFor(points[currentIdx].whitePct);

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ply = Math.round(ratio * moves.length);
    onSelectPly(ply);
  };

  if (variant === 'minimal') {
    const gradId = `eval-grad-${height}`;
    return (
      <div className="w-full rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full block cursor-pointer"
          style={{ height }}
          onClick={handleClick}
          role="img"
          aria-label="Evaluation advantage graph"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7d9f85" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#7d9f85" stopOpacity="0.04" />
            </linearGradient>
          </defs>
          <line
            x1="0"
            y1={height / 2}
            x2={width}
            y2={height / 2}
            stroke="var(--border-strong)"
            strokeWidth="0.9"
            strokeDasharray="3 3"
            opacity="0.7"
          />
          <path d={whiteFillPath} fill={`url(#${gradId})`} />
          <path
            d={linePath}
            fill="none"
            stroke="#81b64c"
            strokeWidth="1.9"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {currentPly > 0 && (
            <>
              <line
                x1={curX}
                y1="0"
                x2={curX}
                y2={height}
                stroke="var(--text-primary)"
                strokeWidth="1"
                opacity="0.35"
              />
              <circle
                cx={curX}
                cy={curY}
                r="3.2"
                fill="#81b64c"
                stroke="var(--bg-card)"
                strokeWidth="1.4"
              />
            </>
          )}
        </svg>
      </div>
    );
  }

  return (
    <div className="w-full rounded-md overflow-hidden border border-[var(--border-subtle)] bg-[#3a3835]">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full block cursor-pointer"
        style={{ height }}
        onClick={handleClick}
        role="img"
        aria-label="Evaluation advantage graph"
      >
        {/* Black background */}
        <rect x="0" y="0" width={width} height={height} fill="#3c3a36" />
        {/* White area fill */}
        <path d={whiteFillPath} fill="#e8e6df" />
        {/* Midline 0.0 */}
        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="#7c7870"
          strokeWidth="0.8"
          strokeDasharray="3 3"
          opacity="0.7"
        />
        {/* Eval line */}
        <path d={linePath} fill="none" stroke="#81b64c" strokeWidth="1.5" opacity="0.85" />

        {/* Turning point markers */}
        {points.map((pt, idx) => {
          if (!pt.move || !pt.move.isTurningPoint) return null;
          const color = CLASSIFICATION_MAP[pt.move.classification].bgColor;
          return (
            <circle
              key={pt.ply}
              cx={xFor(idx)}
              cy={yFor(pt.whitePct)}
              r="3.2"
              fill={color}
              stroke="#262421"
              strokeWidth="1"
            />
          );
        })}

        {/* Current ply cursor */}
        <line
          x1={curX}
          y1="0"
          x2={curX}
          y2={height}
          stroke="#f5f682"
          strokeWidth="1.5"
          opacity="0.9"
        />
        <circle cx={curX} cy={curY} r="3.8" fill="#f5f682" stroke="#262421" strokeWidth="1.2" />
      </svg>
    </div>
  );
};
