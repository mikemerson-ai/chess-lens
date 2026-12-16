import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MoveClassification, SideColor } from '../types/chess';
import { getLegalMovesForFen, getTurnFromFen } from '../engine/pgnParser';
import { BOARD_THEMES, CLASSIFICATION_MAP } from '../utils/classificationMeta';
import { ChessPieceSvg } from './ChessPieces';

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
  opacity?: number;
}

interface ChessBoardProps {
  fen: string;
  orientation: SideColor;
  theme?: keyof typeof BOARD_THEMES;
  lastMove?: { from: string; to: string } | null;
  arrows?: BoardArrow[];
  badge?: { square: string; classification: MoveClassification } | null;
  hintSquare?: string | null;
  interactive?: boolean;
  compact?: boolean;
  onMove?: (uci: string) => void;
  className?: string;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function parseFenBoard(fen: string): Map<string, string> {
  const map = new Map<string, string>();
  const placement = fen.split(' ')[0] || '';
  const rows = placement.split('/');
  for (let r = 0; r < 8; r++) {
    let f = 0;
    const row = rows[r] || '';
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') {
        f += Number(ch);
      } else {
        const isWhite = ch === ch.toUpperCase();
        const code = `${isWhite ? 'w' : 'b'}${ch.toUpperCase()}`;
        if (f < 8) {
          map.set(`${FILES[f]}${RANKS[r]}`, code);
        }
        f++;
      }
    }
  }
  return map;
}

function squareToCoords(square: string, orientation: SideColor): { x: number; y: number } {
  const fileIdx = FILES.indexOf(square[0]);
  const rankIdx = RANKS.indexOf(square[1]);
  const col = orientation === 'white' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'white' ? rankIdx : 7 - rankIdx;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

interface DragState {
  pointerId: number;
  from: string;
  piece: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  isTouch: boolean;
  moved: boolean;
  hoverSquare: string | null;
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation,
  theme = 'classic-green',
  lastMove,
  arrows = [],
  badge,
  hintSquare,
  interactive = false,
  compact = false,
  onMove,
  className = '',
}) => {
  const boardRef = useRef<HTMLDivElement>(null);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: string;
    to: string;
    color: SideColor;
  } | null>(null);

  // Clear selection/drag whenever the position changes
  useEffect(() => {
    setSelectedSquare(null);
    setDrag(null);
    setPendingPromotion(null);
  }, [fen]);

  const pieces = useMemo(() => parseFenBoard(fen), [fen]);
  const turn = useMemo(() => getTurnFromFen(fen), [fen]);
  const legalMoves = useMemo(
    () => (interactive ? getLegalMovesForFen(fen) : []),
    [fen, interactive],
  );

  const legalDestsForSelected = useMemo(() => {
    const src = drag?.from || selectedSquare;
    if (!src) return new Set<string>();
    return new Set(legalMoves.filter((m) => m.from === src).map((m) => m.to));
  }, [legalMoves, selectedSquare, drag]);

  const colors = BOARD_THEMES[theme] || BOARD_THEMES['classic-green'];

  const displayRanks = orientation === 'white' ? RANKS : [...RANKS].reverse();
  const displayFiles = orientation === 'white' ? FILES : [...FILES].reverse();

  const clientPointToSquare = (clientX: number, clientY: number): string | null => {
    const el = boardRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const col = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const row = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return `${displayFiles[col]}${displayRanks[row]}`;
  };

  const attemptMove = (from: string, to: string) => {
    const matches = legalMoves.filter((m) => m.from === from && m.to === to);
    if (matches.length === 0) return false;
    if (matches.length > 1 && matches[0].promotion) {
      setPendingPromotion({ from, to, color: turn });
      setSelectedSquare(null);
      setDrag(null);
      return true;
    }
    setSelectedSquare(null);
    setDrag(null);
    onMove?.(matches[0].uci);
    return true;
  };

  const isOwnPiece = (piece?: string) =>
    Boolean(
      piece && ((turn === 'white' && piece[0] === 'w') || (turn === 'black' && piece[0] === 'b')),
    );

  const handleBoardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive || pendingPromotion) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const sq = clientPointToSquare(e.clientX, e.clientY);
    if (!sq) return;

    // If a piece was already tapped/selected and user taps a legal target square, execute immediately
    if (selectedSquare && selectedSquare !== sq && attemptMove(selectedSquare, sq)) {
      return;
    }

    const piece = pieces.get(sq);
    if (isOwnPiece(piece)) {
      const rect = boardRef.current!.getBoundingClientRect();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore capture errors on synthetic events
      }
      setDrag({
        pointerId: e.pointerId,
        from: sq,
        piece: piece!,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        isTouch: e.pointerType === 'touch',
        moved: false,
        hoverSquare: sq,
      });
    } else {
      setSelectedSquare(null);
    }
  };

  const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const el = boardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    const moved = drag.moved || dist > 6;
    const hoverSq = clientPointToSquare(e.clientX, e.clientY);
    setDrag({
      ...drag,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      moved,
      hoverSquare: hoverSq,
    });
  };

  const handleBoardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const targetSq = clientPointToSquare(e.clientX, e.clientY);

    if (drag.moved && targetSq && targetSq !== drag.from) {
      if (!attemptMove(drag.from, targetSq)) {
        setSelectedSquare(drag.from);
        setDrag(null);
      }
    } else {
      // Tap / click without dragging: toggle selection for tap-to-move
      setSelectedSquare((prev) => (prev === drag.from ? null : drag.from));
      setDrag(null);
    }
  };

  const handleBoardPointerCancel = () => {
    setDrag(null);
  };

  const badgeMeta = badge ? CLASSIFICATION_MAP[badge.classification] : null;
  const boardWidthPx = boardRef.current?.clientWidth || 320;
  const squareSizePx = boardWidthPx / 8;

  return (
    <div
      ref={boardRef}
      className={`@container relative select-none aspect-square w-full overflow-hidden rounded-[10px] shadow-md ${
        interactive ? 'touch-none' : ''
      } ${className}`}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handleBoardPointerDown}
      onPointerMove={handleBoardPointerMove}
      onPointerUp={handleBoardPointerUp}
      onPointerCancel={handleBoardPointerCancel}
    >
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayRanks.map((rank, rIdx) =>
          displayFiles.map((file, fIdx) => {
            const sq = `${file}${rank}`;
            const isLight = (FILES.indexOf(file) + RANKS.indexOf(rank)) % 2 === 0;
            const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq);
            const isSelected = selectedSquare === sq || drag?.from === sq;
            const isHoverTarget = Boolean(
              drag?.moved && drag.hoverSquare === sq && legalDestsForSelected.has(sq),
            );
            const isHint = hintSquare === sq;
            const isLegalDest = legalDestsForSelected.has(sq);
            const piece = pieces.get(sq);
            const isDraggingThisPiece = Boolean(drag?.moved && drag.from === sq);

            let bg: string = isLight ? colors.light : colors.dark;
            if (isLast || isSelected) {
              bg = isLight ? colors.highlightLight : colors.highlightDark;
            }

            const coordColor = isLight ? colors.dark : colors.light;
            const showRankLabel = !compact && fIdx === 0;
            const showFileLabel = !compact && rIdx === 7;

            return (
              <div
                key={sq}
                style={{ backgroundColor: bg }}
                className={`relative flex items-center justify-center ${
                  interactive ? 'cursor-pointer' : ''
                }`}
              >
                {/* Embedded Coordinates */}
                {showRankLabel && (
                  <span
                    style={{ color: coordColor }}
                    className="pointer-events-none absolute top-[2px] left-[3px] text-[clamp(9px,2.1cqi,14px)] font-bold leading-none"
                  >
                    {rank}
                  </span>
                )}
                {showFileLabel && (
                  <span
                    style={{ color: coordColor }}
                    className="pointer-events-none absolute bottom-[2px] right-[3px] text-[clamp(9px,2.1cqi,14px)] font-bold leading-none"
                  >
                    {file}
                  </span>
                )}

                {/* Touch/mouse drag hover ring */}
                {isHoverTarget && (
                  <div className="pointer-events-none absolute inset-0 ring-4 ring-inset ring-white/75 z-20" />
                )}

                {/* Hint pulse ring for Retry Mistakes */}
                {isHint && (
                  <div className="pointer-events-none absolute inset-0 ring-4 ring-inset ring-[#26c2a3] bg-[#26c2a3]/25 animate-pulse z-10" />
                )}

                {/* Piece */}
                {piece && (
                  <div
                    className={`w-[88%] h-[88%] z-10 transition-opacity duration-75 ${
                      isDraggingThisPiece ? 'opacity-25' : 'opacity-100'
                    }`}
                  >
                    <ChessPieceSvg piece={piece} />
                  </div>
                )}

                {/* Legal target indicator */}
                {isLegalDest && (
                  <div
                    className={`pointer-events-none absolute z-20 ${
                      piece
                        ? 'inset-[4%] rounded-full border-[4px] sm:border-[5px] border-black/22'
                        : 'w-[30%] h-[30%] rounded-full bg-black/22'
                    }`}
                  />
                )}

                {/* Move classification corner badge on destination square */}
                {badge && badgeMeta && badge.square === sq && (
                  <div
                    title={badgeMeta.label}
                    style={{
                      backgroundColor: badgeMeta.bgColor,
                      color: badgeMeta.textColor,
                    }}
                    className={`pointer-events-none absolute -top-[10%] -right-[10%] z-30 flex items-center justify-center rounded-full font-extrabold shadow-md ring-2 ring-[#262421] ${
                      compact
                        ? 'w-[18px] h-[18px] text-[9px]'
                        : 'w-[clamp(20px,5cqi,34px)] h-[clamp(20px,5cqi,34px)] text-[clamp(10px,2.4cqi,16px)]'
                    }`}
                  >
                    {badgeMeta.symbol === 'B' ? '📖' : badgeMeta.symbol}
                  </div>
                )}
              </div>
            );
          }),
        )}
      </div>

      {/* Floating Dragged Piece (smooth 60fps Pointer Events for touch & mouse) */}
      {drag?.moved && (
        <div
          className="pointer-events-none absolute z-40"
          style={{
            width: `${squareSizePx * (drag.isTouch ? 1.18 : 1.02)}px`,
            height: `${squareSizePx * (drag.isTouch ? 1.18 : 1.02)}px`,
            left: 0,
            top: 0,
            transform: `translate3d(${drag.x - (squareSizePx * (drag.isTouch ? 1.18 : 1.02)) / 2}px, ${
              drag.y -
              (squareSizePx * (drag.isTouch ? 1.18 : 1.02)) / 2 -
              (drag.isTouch ? 24 : 0)
            }px, 0)`,
            filter: 'drop-shadow(0 8px 14px rgba(0,0,0,0.45))',
          }}
        >
          <ChessPieceSvg piece={drag.piece} />
        </div>
      )}

      {/* SVG Arrows Overlay */}
      {arrows.length > 0 && (
        <svg
          viewBox="0 0 800 800"
          className="pointer-events-none absolute inset-0 w-full h-full z-20"
        >
          {arrows.map((arrow, idx) => {
            const p1 = squareToCoords(arrow.from, orientation);
            const p2 = squareToCoords(arrow.to, orientation);
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const len = Math.hypot(dx, dy);
            if (len < 1) return null;
            const ux = dx / len;
            const uy = dy / len;
            const startX = p1.x + ux * 18;
            const startY = p1.y + uy * 18;
            const headLen = 30;
            const headWidth = 24;
            const shaftEndX = p2.x - ux * headLen;
            const shaftEndY = p2.y - uy * headLen;
            const tipX = p2.x - ux * 6;
            const tipY = p2.y - uy * 6;
            const perpX = -uy;
            const perpY = ux;
            const leftX = shaftEndX + perpX * headWidth;
            const leftY = shaftEndY + perpY * headWidth;
            const rightX = shaftEndX - perpX * headWidth;
            const rightY = shaftEndY - perpY * headWidth;

            return (
              <g key={`${arrow.from}-${arrow.to}-${idx}`} opacity={arrow.opacity ?? 0.82}>
                <line
                  x1={startX}
                  y1={startY}
                  x2={shaftEndX}
                  y2={shaftEndY}
                  stroke={arrow.color}
                  strokeWidth="16"
                  strokeLinecap="round"
                />
                <polygon
                  points={`${tipX},${tipY} ${leftX},${leftY} ${rightX},${rightY}`}
                  fill={arrow.color}
                />
              </g>
            );
          })}
        </svg>
      )}

      {/* Promotion Picker Overlay */}
      {pendingPromotion && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/55"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex gap-2 rounded-xl bg-[#262421] p-3 shadow-2xl border border-[#4d4a45]">
            {(['q', 'r', 'b', 'n'] as const).map((promo) => (
              <button
                key={promo}
                type="button"
                onClick={() => {
                  const uci = `${pendingPromotion.from}${pendingPromotion.to}${promo}`;
                  setPendingPromotion(null);
                  setSelectedSquare(null);
                  onMove?.(uci);
                }}
                className="w-14 h-14 rounded-lg bg-[#383633] hover:bg-[#81b64c]/40 p-1.5 transition"
                aria-label={`Promote to ${promo}`}
              >
                <ChessPieceSvg
                  piece={`${pendingPromotion.color === 'white' ? 'w' : 'b'}${promo.toUpperCase()}`}
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
