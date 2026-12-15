import React from 'react';
import type { SideColor } from '../types/chess';
import { formatEvalLabel, scoreToWhiteWinProb } from '../engine/analyzer';

interface EvalBarProps {
  cp?: number;
  mate?: number;
  orientation: SideColor;
}

export const EvalBar: React.FC<EvalBarProps> = ({ cp = 0, mate, orientation }) => {
  const whitePct = Math.max(4, Math.min(96, scoreToWhiteWinProb(cp, mate)));
  const label = formatEvalLabel(cp, mate);
  const whiteAhead = mate !== undefined ? mate > 0 || (mate === 0 && cp >= 0) : cp >= 0;

  // When White is at the bottom, White fills from bottom up; when flipped (Black at bottom), White fills from top down
  const isWhiteBottom = orientation === 'white';

  return (
    <div
      className="relative flex flex-col w-5 sm:w-6 min-[900px]:w-7 h-full rounded-[4px] overflow-hidden bg-[#403d39] border border-black/30 select-none shrink-0"
      title={`Evaluation: ${label}`}
    >
      {isWhiteBottom ? (
        <>
          <div
            className="w-full bg-[#403d39] transition-all duration-300 ease-out"
            style={{ height: `${100 - whitePct}%` }}
          />
          <div
            className="w-full bg-[#f0efe9] transition-all duration-300 ease-out"
            style={{ height: `${whitePct}%` }}
          />
        </>
      ) : (
        <>
          <div
            className="w-full bg-[#f0efe9] transition-all duration-300 ease-out"
            style={{ height: `${whitePct}%` }}
          />
          <div
            className="w-full bg-[#403d39] transition-all duration-300 ease-out"
            style={{ height: `${100 - whitePct}%` }}
          />
        </>
      )}

      {/* Center 0.0 tick */}
      <div className="pointer-events-none absolute top-1/2 left-0 right-0 h-[1px] bg-black/25" />

      {/* Evaluation score pinned on winning side */}
      <span
        className={`pointer-events-none absolute left-0 right-0 text-center text-[9px] font-bold leading-none font-mono-chess ${
          whiteAhead
            ? isWhiteBottom
              ? 'bottom-1.5 text-[#262421]'
              : 'top-1.5 text-[#262421]'
            : isWhiteBottom
              ? 'top-1.5 text-[#f0efe9]'
              : 'bottom-1.5 text-[#f0efe9]'
        }`}
      >
        {label.replace('+', '')}
      </span>
    </div>
  );
};
