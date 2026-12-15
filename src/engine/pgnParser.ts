import { Chess } from 'chessops/chess';
import { INITIAL_FEN, makeFen, parseFen } from 'chessops/fen';
import { parsePgn, startingPosition } from 'chessops/pgn';
import { makeSanAndPlay, parseSan } from 'chessops/san';
import { makeSquare, makeUci, parseUci, squareFile, squareRank } from 'chessops/util';
import type { Role } from 'chessops/types';
import type {
  ChessGameRecord,
  GameCollection,
  GameHeaders,
  GamePhase,
  ParsedPly,
  PgnVariationBranch,
  SideColor,
} from '../types/chess';

const PIECE_VALUES: Record<Role, number> = {
  pawn: 1,
  knight: 3,
  bishop: 3,
  rook: 5,
  queen: 9,
  king: 0,
};

function roleToLetter(role: Role): 'p' | 'n' | 'b' | 'r' | 'q' | 'k' {
  switch (role) {
    case 'pawn':
      return 'p';
    case 'knight':
      return 'n';
    case 'bishop':
      return 'b';
    case 'rook':
      return 'r';
    case 'queen':
      return 'q';
    case 'king':
      return 'k';
  }
}

export function normalizeFenKey(fen: string): string {
  // Position + turn + castling + en passant (ignores halfmove & fullmove clocks for transposition matching)
  const parts = fen.trim().split(/\s+/);
  return parts.slice(0, 4).join(' ');
}

export function computeMaterialPoints(pos: Chess): {
  whiteNonPawn: number;
  blackNonPawn: number;
  whiteTotal: number;
  blackTotal: number;
} {
  let whiteNonPawn = 0;
  let blackNonPawn = 0;
  let whiteTotal = 0;
  let blackTotal = 0;

  for (let sq = 0; sq < 64; sq++) {
    const piece = pos.board.get(sq);
    if (!piece || piece.role === 'king') continue;
    const v = PIECE_VALUES[piece.role];
    if (piece.color === 'white') {
      whiteTotal += v;
      if (piece.role !== 'pawn') whiteNonPawn += v;
    } else {
      blackTotal += v;
      if (piece.role !== 'pawn') blackNonPawn += v;
    }
  }
  return { whiteNonPawn, blackNonPawn, whiteTotal, blackTotal };
}

export function detectGamePhase(pos: Chess, ply: number): GamePhase {
  const { whiteNonPawn, blackNonPawn } = computeMaterialPoints(pos);
  const totalNonPawn = whiteNonPawn + blackNonPawn;
  if (totalNonPawn <= 26 || (whiteNonPawn <= 13 && blackNonPawn <= 13)) {
    return 'endgame';
  }
  if (ply <= 20) {
    return 'opening';
  }
  return 'middlegame';
}

/** Parse [%clk H:MM:SS(.d)] or [%clk MM:SS] into seconds */
export function parseClockComment(comments?: string[]): { clockSec?: number; cleanComment?: string } {
  if (!comments || comments.length === 0) return {};
  const joined = comments.join(' ').trim();
  const clkMatch = joined.match(/\[%clk\s+(\d+):(\d+)(?::(\d+(?:\.\d+)?))?\]/);
  let clockSec: number | undefined;
  if (clkMatch) {
    if (clkMatch[3] !== undefined) {
      clockSec = Number(clkMatch[1]) * 3600 + Number(clkMatch[2]) * 60 + Number(clkMatch[3]);
    } else {
      clockSec = Number(clkMatch[1]) * 60 + Number(clkMatch[2]);
    }
  }
  const cleaned = joined
    .replace(/\[%[a-zA-Z]+\s+[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { clockSec, cleanComment: cleaned || undefined };
}

/** Parse TimeControl header e.g. "600", "600+5", "180+2" */
export function parseTimeControl(tc?: string): { baseSec?: number; incSec: number } {
  if (!tc || tc === '-' || tc === '?') return { incSec: 0 };
  const m = tc.match(/^(\d+)(?:\+(\d+))?$/);
  if (!m) return { incSec: 0 };
  return { baseSec: Number(m[1]), incSec: m[2] ? Number(m[2]) : 0 };
}

export function formatClock(sec?: number): string {
  if (sec === undefined || Number.isNaN(sec)) return '--:--';
  const clamped = Math.max(0, sec);
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(Math.floor(secs)).padStart(2, '0')}`;
  }
  if (clamped < 20 && clamped % 1 !== 0) {
    return `${mins}:${secs.toFixed(1).padStart(4, '0')}`;
  }
  return `${mins}:${String(Math.floor(secs)).padStart(2, '0')}`;
}

export function formatSpentTime(sec?: number): string {
  if (sec === undefined || Number.isNaN(sec)) return '';
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}m${s}s`;
  }
  return `${sec.toFixed(1)}s`;
}

/** Convert a sequence of UCI moves from a starting FEN into SAN moves */
export function uciLineToSan(fen: string, uciMoves: string[], maxPlies = 10): string[] {
  const setup = parseFen(fen);
  if (setup.isErr) return [];
  const posRes = Chess.fromSetup(setup.value);
  if (posRes.isErr) return [];
  const pos = posRes.value;
  const sans: string[] = [];

  for (let i = 0; i < Math.min(uciMoves.length, maxPlies); i++) {
    const mv = parseUci(uciMoves[i]);
    if (!mv || !pos.isLegal(mv)) break;
    const san = makeSanAndPlay(pos, mv);
    sans.push(san);
  }
  return sans;
}

/** Play a single UCI move on a FEN and return resulting FEN + SAN */
export function applyUciMove(
  fen: string,
  uci: string,
): { fen: string; san: string; from: string; to: string; promotion?: string } | null {
  const setup = parseFen(fen);
  if (setup.isErr) return null;
  const posRes = Chess.fromSetup(setup.value);
  if (posRes.isErr) return null;
  const pos = posRes.value;
  const mv = parseUci(uci);
  if (!mv || !pos.isLegal(mv)) return null;
  const san = makeSanAndPlay(pos, mv);
  return {
    fen: makeFen(pos.toSetup()),
    san,
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? uci[4] : undefined,
  };
}

/** Get legal moves from a FEN as { from, to, uci, san, promotion? }[] */
export function getLegalMovesForFen(fen: string): {
  from: string;
  to: string;
  uci: string;
  promotion?: string;
}[] {
  const setup = parseFen(fen);
  if (setup.isErr) return [];
  const posRes = Chess.fromSetup(setup.value);
  if (posRes.isErr) return [];
  const pos = posRes.value;
  const dests = pos.allDests();
  const list: { from: string; to: string; uci: string; promotion?: string }[] = [];

  for (const [fromSq, toSet] of dests) {
    const piece = pos.board.get(fromSq);
    for (const toSq of toSet) {
      const from = makeSquare(fromSq);
      const to = makeSquare(toSq);
      const isPromo =
        piece?.role === 'pawn' && (squareRank(toSq) === 0 || squareRank(toSq) === 7);
      if (isPromo) {
        for (const p of ['q', 'r', 'b', 'n'] as const) {
          list.push({ from, to, uci: `${from}${to}${p}`, promotion: p });
        }
      } else {
        list.push({ from, to, uci: `${from}${to}` });
      }
    }
  }
  return list;
}

export function getTurnFromFen(fen: string): SideColor {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

export function getMoveNumberFromFen(fen: string): number {
  const n = Number(fen.split(' ')[5]);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function detectUserSideFromHeaders(
  headers: GameHeaders,
  usernames: string[],
): SideColor | undefined {
  const normalized = usernames.map((u) => u.trim().toLowerCase()).filter(Boolean);
  if (normalized.length === 0) return undefined;
  const w = headers.white.trim().toLowerCase();
  const b = headers.black.trim().toLowerCase();
  if (normalized.includes(w)) return 'white';
  if (normalized.includes(b)) return 'black';
  return undefined;
}

function extractVariationBranch(
  startPos: Chess,
  node: { data: { san: string; comments?: string[] }; children: any[] },
): PgnVariationBranch | null {
  const pos = startPos.clone();
  const moves: string[] = [];
  const uciMoves: string[] = [];
  let comment: string | undefined;
  let curr: any = node;
  let safety = 0;

  while (curr && safety < 24) {
    safety++;
    const mv = parseSan(pos, curr.data.san);
    if (!mv) break;
    const uci = makeUci(mv);
    const san = makeSanAndPlay(pos, mv);
    moves.push(san);
    uciMoves.push(uci);
    if (!comment && curr.data.comments?.length) {
      comment = parseClockComment(curr.data.comments).cleanComment;
    }
    curr = curr.children?.[0];
  }
  if (moves.length === 0) return null;
  return { moves, uciMoves, comment };
}

/** Parse one or many PGN games from raw text */
export function parsePgnDocuments(
  rawText: string,
  collection: GameCollection,
  usernames: string[] = [],
): ChessGameRecord[] {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];

  const parsedGames = parsePgn(cleaned);
  const results: ChessGameRecord[] = [];

  for (let idx = 0; idx < parsedGames.length; idx++) {
    const game = parsedGames[idx];
    const posRes = startingPosition(game.headers);
    const pos = posRes.isOk ? posRes.value : Chess.default();
    const startingFen = makeFen(pos.toSetup());

    const whiteEloRaw = game.headers.get('WhiteElo');
    const blackEloRaw = game.headers.get('BlackElo');
    const headers: GameHeaders = {
      event: game.headers.get('Event') || undefined,
      site: game.headers.get('Site') || undefined,
      date: game.headers.get('Date') || game.headers.get('UTCDate') || undefined,
      round: game.headers.get('Round') || undefined,
      white: game.headers.get('White') || 'White',
      black: game.headers.get('Black') || 'Black',
      whiteElo: whiteEloRaw && /^\d+$/.test(whiteEloRaw) ? Number(whiteEloRaw) : undefined,
      blackElo: blackEloRaw && /^\d+$/.test(blackEloRaw) ? Number(blackEloRaw) : undefined,
      result: game.headers.get('Result') || '*',
      timeControl: game.headers.get('TimeControl') || undefined,
      eco: game.headers.get('ECO') || undefined,
      opening: game.headers.get('Opening') || game.headers.get('ECOUrl')?.split('/').pop()?.replace(/-/g, ' ') || undefined,
      termination: game.headers.get('Termination') || undefined,
    };

    const { baseSec, incSec } = parseTimeControl(headers.timeControl);
    let lastWhiteClock = baseSec;
    let lastBlackClock = baseSec;

    const plies: ParsedPly[] = [];
    let node = game.moves;
    let plyIndex = 0;

    while (node.children.length > 0) {
      const mainChild = node.children[0];
      const sideVariations = node.children.slice(1);
      const fenBefore = makeFen(pos.toSetup());
      const turn: SideColor = pos.turn;
      const moveNumber = pos.fullmoves;

      const mv = parseSan(pos, mainChild.data.san);
      if (!mv) break;

      const uci = makeUci(mv);
      const from = uci.slice(0, 2);
      const to = uci.slice(2, 4);
      const promotion = uci.length > 4 ? uci[4] : undefined;

      // Capture & moved piece inspection before playing
      let movedPiece: ParsedPly['movedPiece'] = 'p';
      let capturedPiece: ParsedPly['capturedPiece'];
      let isCapture = false;

      if ('from' in mv) {
        const mp = pos.board.get(mv.from);
        if (mp) movedPiece = roleToLetter(mp.role);
        const targetPiece = pos.board.get(mv.to);
        if (targetPiece && targetPiece.color !== turn) {
          isCapture = true;
          if (targetPiece.role !== 'king') {
            capturedPiece = roleToLetter(targetPiece.role) as ParsedPly['capturedPiece'];
          }
        } else if (
          mp?.role === 'pawn' &&
          squareFile(mv.from) !== squareFile(mv.to)
        ) {
          // En passant
          isCapture = true;
          capturedPiece = 'p';
        }
      }

      // Extract any PGN side variations branching from this exact position
      const pgnVariations: PgnVariationBranch[] = [];
      for (const vChild of sideVariations) {
        const branch = extractVariationBranch(pos, vChild);
        if (branch) pgnVariations.push(branch);
      }

      const san = makeSanAndPlay(pos, mv);
      const fenAfter = makeFen(pos.toSetup());
      plyIndex++;

      const { clockSec, cleanComment } = parseClockComment(mainChild.data.comments);
      let timeSpentSec: number | undefined;
      if (clockSec !== undefined) {
        if (turn === 'white') {
          if (lastWhiteClock !== undefined) {
            timeSpentSec = Math.max(0.1, Number((lastWhiteClock + incSec - clockSec).toFixed(1)));
          }
          lastWhiteClock = clockSec;
        } else {
          if (lastBlackClock !== undefined) {
            timeSpentSec = Math.max(0.1, Number((lastBlackClock + incSec - clockSec).toFixed(1)));
          }
          lastBlackClock = clockSec;
        }
      }

      plies.push({
        ply: plyIndex,
        moveNumber,
        color: turn,
        san,
        uci,
        from,
        to,
        promotion,
        fenBefore,
        fenAfter,
        clockSec,
        timeSpentSec,
        pgnComment: cleanComment,
        pgnVariations: pgnVariations.length > 0 ? pgnVariations : undefined,
        isCapture,
        isCheck: pos.isCheck(),
        isCheckmate: pos.isCheckmate(),
        capturedPiece,
        movedPiece,
        phase: detectGamePhase(pos, plyIndex),
      });

      node = mainChild;
    }

    if (plies.length === 0 && startingFen === INITIAL_FEN) {
      continue;
    }

    // Reconstruct clean single-game PGN slice if multiple games were pasted
    const singlePgn =
      parsedGames.length === 1
        ? cleaned
        : buildSinglePgnString(headers, plies);

    const detectedSide =
      collection === 'my-games'
        ? detectUserSideFromHeaders(headers, usernames) || 'white'
        : 'both';

    results.push({
      id: `game_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 8)}`,
      collection,
      createdAt: Date.now() - idx * 1000,
      pgn: singlePgn,
      headers,
      startingFen,
      plies,
      userSide: detectedSide,
    });
  }

  return results;
}

function buildSinglePgnString(headers: GameHeaders, plies: ParsedPly[]): string {
  const lines: string[] = [];
  if (headers.event) lines.push(`[Event "${headers.event}"]`);
  if (headers.site) lines.push(`[Site "${headers.site}"]`);
  if (headers.date) lines.push(`[Date "${headers.date}"]`);
  lines.push(`[White "${headers.white}"]`);
  lines.push(`[Black "${headers.black}"]`);
  if (headers.whiteElo) lines.push(`[WhiteElo "${headers.whiteElo}"]`);
  if (headers.blackElo) lines.push(`[BlackElo "${headers.blackElo}"]`);
  lines.push(`[Result "${headers.result}"]`);
  if (headers.timeControl) lines.push(`[TimeControl "${headers.timeControl}"]`);
  if (headers.eco) lines.push(`[ECO "${headers.eco}"]`);
  lines.push('');

  const moveTokens: string[] = [];
  for (const p of plies) {
    if (p.color === 'white') {
      moveTokens.push(`${p.moveNumber}. ${p.san}`);
    } else {
      moveTokens.push(p.san);
    }
  }
  moveTokens.push(headers.result || '*');
  lines.push(moveTokens.join(' '));
  return lines.join('\n');
}
