import type { ChessGameRecord, SideColor, UserProfile } from '../types/chess';
import { scoreToWhiteWinProb } from '../engine/analyzer';
import { BOARD_THEMES } from './classificationMeta';

const UNICODE_PIECES: Record<string, string> = {
  wK: '♔',
  wQ: '♕',
  wR: '♖',
  wB: '♗',
  wN: '♘',
  wP: '♙',
  bK: '♚',
  bQ: '♛',
  bR: '♜',
  bB: '♝',
  bN: '♞',
  bP: '♟',
};

export function getReviewOutcomeHeadline(game: ChessGameRecord, focusSide: SideColor): string {
  const fullMoves = Math.max(1, Math.ceil(game.plies.length / 2));
  const result = (game.headers.result || '*').trim();
  const isUserFocused =
    game.collection === 'my-games' &&
    (game.userSide === 'white' || game.userSide === 'black') &&
    game.userSide === focusSide;

  if (result === '1/2-1/2') {
    return `Draw in ${fullMoves} moves.`;
  }
  if (result === '1-0') {
    if (isUserFocused) {
      return focusSide === 'white' ? `You won in ${fullMoves} moves.` : `You lost in ${fullMoves} moves.`;
    }
    return `White won in ${fullMoves} moves.`;
  }
  if (result === '0-1') {
    if (isUserFocused) {
      return focusSide === 'black' ? `You won in ${fullMoves} moves.` : `You lost in ${fullMoves} moves.`;
    }
    return `Black won in ${fullMoves} moves.`;
  }
  return `Reviewed ${fullMoves} moves.`;
}

export function buildReviewSummaryText(game: ChessGameRecord, focusSide: SideColor): string {
  const review = game.review;
  if (!review) return '';

  const stats = focusSide === 'white' ? review.white : review.black;
  const playerName = focusSide === 'white' ? game.headers.white : game.headers.black;
  const headline = getReviewOutcomeHeadline(game, focusSide);
  const goodTotal = stats.counts.excellent + stats.counts.good + stats.counts.book;

  const lines = [
    `ChessLens Game Review`,
    headline,
    `${game.headers.white} vs ${game.headers.black} (${game.headers.result})`,
    `${review.openingName}${review.eco ? ` (${review.eco})` : ''}`,
    ``,
    `${playerName} (${focusSide === 'white' ? 'White' : 'Black'}): ${stats.accuracy.toFixed(1)}% accuracy · Est. ${stats.estimatedRating}`,
    ...(stats.counts.brilliant > 0 ? [`• Brilliant: ${stats.counts.brilliant}`] : []),
    ...(stats.counts.great > 0 ? [`• Great: ${stats.counts.great}`] : []),
    `• Best: ${stats.counts.best} | Good: ${goodTotal} | Inaccuracy: ${stats.counts.inaccuracy}`,
    `• Mistake: ${stats.counts.mistake} | Blunder: ${stats.counts.blunder} | Missed: ${stats.counts.miss}`,
  ];

  return lines.join('\n');
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function parseFenGrid(fen: string): (string | null)[][] {
  const rows = (fen.split(' ')[0] || '').split('/');
  return Array.from({ length: 8 }, (_, r) => {
    const out: (string | null)[] = [];
    for (const ch of rows[r] || '') {
      if (ch >= '1' && ch <= '8') {
        for (let k = 0; k < Number(ch); k++) out.push(null);
      } else {
        const isWhite = ch === ch.toUpperCase();
        out.push(`${isWhite ? 'w' : 'b'}${ch.toUpperCase()}`);
      }
    }
    while (out.length < 8) out.push(null);
    return out.slice(0, 8);
  });
}

function isDocumentLightTheme(): boolean {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content;
  if (meta === 'light') return true;
  if (meta === 'dark') return false;
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ?? false;
}

export function downloadReviewCardPng(
  game: ChessGameRecord,
  focusSide: SideColor,
  orientation: SideColor,
  boardTheme: UserProfile['boardTheme'],
): void {
  const review = game.review;
  if (!review) return;

  const isLight = isDocumentLightTheme();
  const stats = focusSide === 'white' ? review.white : review.black;
  const headline = getReviewOutcomeHeadline(game, focusSide);
  const colors = BOARD_THEMES[boardTheme] || BOARD_THEMES['sage-paper'];

  const W = 1080;
  const H = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const palette = isLight
    ? {
        bg: '#f6f5f0',
        card: '#ffffff',
        border: '#e6e2d8',
        text: '#1f1e1b',
        secondary: '#59554d',
        muted: '#7d786e',
        waveBg: '#efede6',
      }
    : {
        bg: '#1d1c19',
        card: '#282622',
        border: '#3a3732',
        text: '#f4f2ec',
        secondary: '#b8b4ab',
        muted: '#8d887e',
        waveBg: '#22201d',
      };

  // Canvas Background
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle top brand bar
  ctx.fillStyle = palette.muted;
  ctx.font = '600 24px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CHESSLENS · GAME REVIEW', W / 2, 74);

  // Hero Headline (left)
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.text;
  ctx.font = '600 58px Newsreader, Georgia, serif';
  ctx.fillText(headline, 72, 168);

  // Subtitle
  ctx.fillStyle = palette.muted;
  ctx.font = '500 26px Inter, system-ui, sans-serif';
  const subtitle = `${review.openingName} · Est. ${stats.estimatedRating}`;
  ctx.fillText(subtitle.length > 46 ? `${subtitle.slice(0, 45)}…` : subtitle, 72, 214);

  // Hero Accuracy (right)
  ctx.textAlign = 'right';
  ctx.fillStyle = palette.text;
  ctx.font = '600 62px Newsreader, Georgia, serif';
  ctx.fillText(`${stats.accuracy.toFixed(1)}%`, W - 72, 168);
  ctx.fillStyle = palette.muted;
  ctx.font = '500 24px Inter, system-ui, sans-serif';
  ctx.fillText(
    `${focusSide === 'white' ? game.headers.white : game.headers.black} · accuracy`,
    W - 72,
    210,
  );

  // Board container card
  const boardSize = 620;
  const boardX = (W - boardSize) / 2;
  const boardY = 264;
  const lastPly = game.plies[game.plies.length - 1];
  const fen = lastPly?.fenAfter || game.startingFen;
  const grid = parseFenGrid(fen);

  ctx.save();
  drawRoundedRect(ctx, boardX - 18, boardY - 18, boardSize + 36, boardSize + 108, 28);
  ctx.fillStyle = palette.card;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Clip board squares
  ctx.save();
  drawRoundedRect(ctx, boardX, boardY, boardSize, boardSize, 18);
  ctx.clip();

  const sqSize = boardSize / 8;
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const ranks = ['8', '7', '6', '5', '4', '3', '2', '1'];

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const boardR = orientation === 'white' ? r : 7 - r;
      const boardF = orientation === 'white' ? f : 7 - f;
      const sqName = `${files[boardF]}${ranks[boardR]}`;
      const isLightSq = (boardR + boardF) % 2 === 0;
      const isLast = lastPly && (lastPly.from === sqName || lastPly.to === sqName);

      ctx.fillStyle = isLast
        ? isLightSq
          ? colors.highlightLight
          : colors.highlightDark
        : isLightSq
          ? colors.light
          : colors.dark;
      ctx.fillRect(boardX + f * sqSize, boardY + r * sqSize, sqSize, sqSize);

      const piece = grid[boardR]?.[boardF];
      if (piece && UNICODE_PIECES[piece]) {
        const cx = boardX + (f + 0.5) * sqSize;
        const cy = boardY + (r + 0.54) * sqSize;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `${Math.round(sqSize * 0.78)}px "Segoe UI Symbol", "Apple Symbols", Georgia, serif`;
        if (piece[0] === 'w') {
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#1f1e1b';
          ctx.lineWidth = 2.4;
          ctx.strokeText(UNICODE_PIECES[piece], cx, cy);
          ctx.fillText(UNICODE_PIECES[piece], cx, cy);
        } else {
          ctx.fillStyle = '#1c1b19';
          ctx.fillText(UNICODE_PIECES[piece], cx, cy);
        }
      }
    }
  }
  ctx.restore();

  // Minimal Eval Wave inside card beneath board
  const waveX = boardX;
  const waveY = boardY + boardSize + 18;
  const waveW = boardSize;
  const waveH = 54;
  drawRoundedRect(ctx, waveX, waveY, waveW, waveH, 12);
  ctx.fillStyle = palette.waveBg;
  ctx.fill();

  const pts = [50, ...review.moves.map((m) => scoreToWhiteWinProb(m.evalAfterCp, m.evalAfterMate))];
  if (pts.length > 1) {
    ctx.save();
    drawRoundedRect(ctx, waveX, waveY, waveW, waveH, 12);
    ctx.clip();

    ctx.beginPath();
    ctx.moveTo(waveX, waveY + waveH / 2);
    ctx.lineTo(waveX + waveW, waveY + waveH / 2);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    pts.forEach((pct, i) => {
      const px = waveX + (i / (pts.length - 1)) * waveW;
      const py = waveY + waveH - (pct / 100) * waveH;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = '#81b64c';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // 3x2 Stat Cards Grid
  const goodCount = stats.counts.excellent + stats.counts.good + stats.counts.book;
  const statItems = [
    { label: 'Best', count: stats.counts.best, color: '#81b64c', symbol: '★' },
    { label: 'Good', count: goodCount, color: '#7fa650', symbol: '✓' },
    { label: 'Inaccuracy', count: stats.counts.inaccuracy, color: '#f0c15c', symbol: '?!' },
    { label: 'Mistake', count: stats.counts.mistake, color: '#e6912c', symbol: '?' },
    { label: 'Blunder', count: stats.counts.blunder, color: '#ca3431', symbol: '??' },
    { label: 'Missed', count: stats.counts.miss, color: '#ee6b5b', symbol: '×' },
  ];

  const gridX = 72;
  const gridY = 1020;
  const gap = 22;
  const cardW = (W - 144 - gap * 2) / 3;
  const cardH = 148;

  statItems.forEach((item, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const cx = gridX + col * (cardW + gap);
    const cy = gridY + row * (cardH + gap);

    drawRoundedRect(ctx, cx, cy, cardW, cardH, 24);
    ctx.fillStyle = palette.card;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Badge circle
    ctx.beginPath();
    ctx.arc(cx + 46, cy + 52, 22, 0, Math.PI * 2);
    ctx.fillStyle = item.color;
    ctx.fill();

    ctx.fillStyle = item.color === '#f0c15c' ? '#262421' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 20px Inter, system-ui, sans-serif';
    ctx.fillText(item.symbol, cx + 46, cy + 53);

    // Number
    ctx.fillStyle = palette.text;
    ctx.textAlign = 'left';
    ctx.font = '700 44px Inter, system-ui, sans-serif';
    ctx.fillText(String(item.count), cx + 84, cy + 54);

    // Label
    ctx.fillStyle = palette.muted;
    ctx.font = '500 24px Inter, system-ui, sans-serif';
    ctx.fillText(item.label, cx + 26, cy + 112);
  });

  // Footer caption
  ctx.fillStyle = palette.muted;
  ctx.textAlign = 'center';
  ctx.font = '500 22px Inter, system-ui, sans-serif';
  ctx.fillText(
    `${game.headers.white} vs ${game.headers.black}  ·  ${review.engineLabel}`,
    W / 2,
    H - 54,
  );

  // Trigger download
  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  const safeWhite = (game.headers.white || 'white').replace(/[^a-z0-9-_]/gi, '_');
  const safeBlack = (game.headers.black || 'black').replace(/[^a-z0-9-_]/gi, '_');
  a.href = dataUrl;
  a.download = `chesslens-review-${safeWhite}-vs-${safeBlack}.png`;
  a.click();
}
