import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import type {
  AnalysisDepthPreset,
  AnalyzedMove,
  BookMoveOption,
  ChessGameRecord,
  EngineLine,
  GameReviewResult,
  MistakeMotif,
  MoveClassification,
  OpeningDeviationInfo,
  ParsedPly,
  PhaseGrade,
  SideColor,
  SideReviewStats,
} from '../types/chess';
import { isOfflineBookMove, lookupOfflineBook } from './openingBook';
import { computeMaterialPoints, getLegalMovesForFen } from './pgnParser';
import { evaluateBatchParallel, type EvalTaskResult } from './stockfishPool';

const PIECE_NAMES: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const DEPTH_PRESETS: Record<
  AnalysisDepthPreset,
  { pass1Depth: number; pass2Depth: number; label: string }
> = {
  fast: { pass1Depth: 11, pass2Depth: 14, label: 'Stockfish 19 Lite (Fast)' },
  balanced: { pass1Depth: 13, pass2Depth: 16, label: 'Stockfish 19 Lite' },
  deep: { pass1Depth: 15, pass2Depth: 18, label: 'Stockfish 19 Lite (Deep)' },
};

/**
 * Convert White-perspective centipawns or mate score to White's Win% [0..100].
 * Uses standard Lichess / Chess.com expected-points sigmoid.
 */
export function scoreToWhiteWinProb(cp?: number, mate?: number): number {
  if (mate !== undefined) {
    if (mate > 0) return 100;
    if (mate < 0) return 0;
    // mate === 0 -> inspect cp sign (we encode +10000 for white checkmate, -10000 for black)
    return (cp ?? 0) >= 0 ? 100 : 0;
  }
  const clamped = Math.max(-1500, Math.min(1500, cp ?? 0));
  const win = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
  return Math.max(0, Math.min(100, win));
}

export function lineToNumericCp(line?: EngineLine): number {
  if (!line) return 0;
  if (line.mate !== undefined) {
    if (line.mate === 0) return (line.cp ?? 0) >= 0 ? 10000 : -10000;
    return line.mate > 0 ? 9000 - Math.min(50, line.mate) * 20 : -9000 + Math.min(50, Math.abs(line.mate)) * 20;
  }
  return line.cp ?? 0;
}

export function formatEvalLabel(cp?: number, mate?: number): string {
  if (mate !== undefined) {
    if (mate === 0) return '#';
    return mate > 0 ? `M${mate}` : `-M${Math.abs(mate)}`;
  }
  const pawns = (cp ?? 0) / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return pawns > 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}

/** Per-move accuracy [0..100] from Win% loss */
function winLossToAccuracy(winLoss: number): number {
  if (winLoss <= 0.3) return 100;
  const raw = 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

function emptyCounts(): Record<MoveClassification, number> {
  return {
    brilliant: 0,
    great: 0,
    book: 0,
    best: 0,
    excellent: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

function materialBalanceForSide(fen: string, color: SideColor): number {
  const setup = parseFen(fen);
  if (setup.isErr) return 0;
  const posRes = Chess.fromSetup(setup.value);
  if (posRes.isErr) return 0;
  const m = computeMaterialPoints(posRes.value);
  return color === 'white' ? m.whiteTotal - m.blackTotal : m.blackTotal - m.whiteTotal;
}

function detectSacrifice(ply: ParsedPly, topLine: EngineLine | undefined): boolean {
  if (ply.movedPiece === 'p' || ply.movedPiece === 'k') return false;
  if (!topLine || topLine.pvUci.length < 2) return false;
  // Check if opponent's immediate best reply captures our moved piece (or captures more material)
  const balBefore = materialBalanceForSide(ply.fenBefore, ply.color);
  const balAfter = materialBalanceForSide(ply.fenAfter, ply.color);
  if (balAfter < balBefore) return true;
  // Also check if PV shows opponent capturing on ply.to immediately
  const reply = topLine.pvUci[1];
  if (reply && reply.slice(2, 4) === ply.to && !ply.isCapture) {
    return true;
  }
  return false;
}

function classifySingleMove(params: {
  ply: ParsedPly;
  isBook: boolean;
  topLinesBefore: EngineLine[];
  bestLineAfter?: EngineLine;
  winBefore: number; // mover perspective 0..100
  winAfter: number; // mover perspective 0..100
  legalMoveCount: number;
}): {
  classification: MoveClassification;
  winLoss: number;
  accuracy: number;
  motifs: MistakeMotif[];
  isTurningPoint: boolean;
  turningPointKind?: 'positive' | 'negative' | 'variation';
  turningPointReason?: string;
} {
  const { ply, isBook, topLinesBefore, bestLineAfter, winBefore, winAfter, legalMoveCount } = params;
  const bestLine = topLinesBefore[0];
  const secondLine = topLinesBefore[1];
  const bestMoveUci = bestLine?.pvUci[0] || '';
  const isPlayedBest = bestMoveUci === ply.uci;
  const winLoss = Math.max(0, winBefore - winAfter);
  const accuracy = isBook ? 100 : winLossToAccuracy(winLoss);
  const motifs: MistakeMotif[] = [];

  if (isBook) {
    return {
      classification: 'book',
      winLoss: 0,
      accuracy: 100,
      motifs,
      isTurningPoint: false,
    };
  }

  // Mate checks
  const hadForcedMate =
    bestLine?.mate !== undefined &&
    ((ply.color === 'white' && bestLine.mate > 0) || (ply.color === 'black' && bestLine.mate < 0));
  const keptForcedMate =
    ply.isCheckmate ||
    (bestLineAfter?.mate !== undefined &&
      ((ply.color === 'white' && bestLineAfter.mate > 0) ||
        (ply.color === 'black' && bestLineAfter.mate < 0)));
  const allowedOppMate =
    bestLineAfter?.mate !== undefined &&
    bestLineAfter.mate !== 0 &&
    ((ply.color === 'white' && bestLineAfter.mate < 0) ||
      (ply.color === 'black' && bestLineAfter.mate > 0));
  const oppHadMateBefore =
    bestLine?.mate !== undefined &&
    ((ply.color === 'white' && bestLine.mate < 0) || (ply.color === 'black' && bestLine.mate > 0));

  // Second-best gap (for "Great / Only Move" detection)
  let secondBestGap = 0;
  if (bestLine && secondLine) {
    const w1 = scoreToWhiteWinProb(bestLine.cp, bestLine.mate);
    const w2 = scoreToWhiteWinProb(secondLine.cp, secondLine.mate);
    const m1 = ply.color === 'white' ? w1 : 100 - w1;
    const m2 = ply.color === 'white' ? w2 : 100 - w2;
    secondBestGap = Math.max(0, m1 - m2);
  }

  let classification: MoveClassification;

  if (ply.isCheckmate) {
    classification = 'best';
  } else if (allowedOppMate && !oppHadMateBefore) {
    classification = 'blunder';
    motifs.push('allowed-mate');
  } else if (hadForcedMate && !keptForcedMate && winAfter < 85) {
    classification = winLoss >= 20 ? 'blunder' : 'miss';
    motifs.push('missed-mate');
  } else if (isPlayedBest || winLoss <= 1.2) {
    // Check Brilliant vs Great vs Best
    const isCompetitive = winBefore >= 20 && winBefore <= 92;
    const isSac = detectSacrifice(ply, bestLine);
    if (isCompetitive && legalMoveCount > 2 && isSac && secondBestGap >= 14 && winAfter >= 45) {
      classification = 'brilliant';
    } else if (isCompetitive && legalMoveCount > 2 && secondBestGap >= 16) {
      classification = 'great';
    } else {
      classification = 'best';
    }
  } else if (winLoss <= 3.5) {
    classification = 'excellent';
  } else if (winLoss <= 7.5) {
    classification = 'good';
  } else if (winLoss <= 13) {
    classification = 'inaccuracy';
  } else if (winLoss <= 22) {
    // Distinguish Miss (failed to punish a clear winning position / opponent blunder) vs Mistake
    if (winBefore >= 68 && winAfter >= 44 && !allowedOppMate) {
      classification = 'miss';
      motifs.push('missed-tactic');
    } else {
      classification = 'mistake';
    }
  } else {
    if (winBefore >= 78 && winAfter >= 45) {
      classification = 'miss';
      motifs.push('missed-tactic');
    } else {
      classification = 'blunder';
    }
  }

  // Enrich tactical & situational motifs for imperfections
  if (
    classification === 'mistake' ||
    classification === 'blunder' ||
    classification === 'miss' ||
    classification === 'inaccuracy'
  ) {
    // Time trouble check (under 30s on clock & moved quickly or panicked)
    if (ply.clockSec !== undefined && ply.clockSec <= 30) {
      motifs.push('time-trouble');
    }
    if (ply.phase === 'endgame' && winLoss >= 12) {
      motifs.push('endgame-slip');
    }
    // Check if opponent's top refutation wins a piece right away
    const oppRefutation = bestLineAfter?.pvSan[0] || '';
    if (oppRefutation.includes('x') && winLoss >= 18 && !motifs.includes('allowed-mate')) {
      motifs.push('hanging-piece');
    } else if (
      bestLine &&
      bestLine.pvSan.length >= 2 &&
      (bestLine.pvSan[0].includes('x') || bestLine.pvSan[0].includes('+')) &&
      winLoss >= 14 &&
      !motifs.includes('missed-mate') &&
      !motifs.includes('missed-tactic')
    ) {
      motifs.push('missed-tactic');
    }
    if (ply.phase === 'opening' && winLoss >= 12) {
      motifs.push('opening-deviation');
    }
    if (motifs.length === 0 && winLoss >= 12) {
      motifs.push('positional-drift');
    }
  }

  // Determine Turning Points (BOTH positive & negative, plus must-know variations!)
  let isTurningPoint = false;
  let turningPointKind: 'positive' | 'negative' | 'variation' | undefined;
  let turningPointReason: string | undefined;

  if (classification === 'brilliant') {
    isTurningPoint = true;
    turningPointKind = 'positive';
    turningPointReason = 'Brilliant tactical resource that changes the game';
  } else if (classification === 'great') {
    isTurningPoint = true;
    turningPointKind = 'positive';
    turningPointReason = `Clutch only-move (+${Math.round(secondBestGap)}% edge over alternatives)`;
  } else if (classification === 'blunder') {
    isTurningPoint = true;
    turningPointKind = 'negative';
    turningPointReason = allowedOppMate
      ? 'Allows a forced checkmate sequence'
      : `Major swing (−${Math.round(winLoss)}% winning chances)`;
  } else if (classification === 'miss') {
    isTurningPoint = true;
    turningPointKind = 'negative';
    turningPointReason = hadForcedMate
      ? 'Missed a forced checkmate'
      : 'Missed a decisive tactical opportunity';
  } else if (classification === 'mistake' && winLoss >= 15) {
    isTurningPoint = true;
    turningPointKind = 'negative';
    turningPointReason = `Critical mistake (−${Math.round(winLoss)}% swing)`;
  } else if (
    (classification === 'best' || classification === 'excellent') &&
    secondBestGap >= 12 &&
    bestLine &&
    bestLine.pvSan.length >= 3 &&
    winBefore >= 25 &&
    winBefore <= 85
  ) {
    isTurningPoint = true;
    turningPointKind = 'variation';
    turningPointReason = 'Sharp position with a key concrete follow-up line';
  }

  return {
    classification,
    winLoss,
    accuracy,
    motifs,
    isTurningPoint,
    turningPointKind,
    turningPointReason,
  };
}

function buildCommentary(params: {
  ply: ParsedPly;
  classification: MoveClassification;
  evalAfterCp: number;
  evalAfterMate?: number;
  bestMoveSan: string;
  topLines: EngineLine[];
  playedLine?: EngineLine;
  isBook: boolean;
  openingName?: string;
  bookAlternatives?: BookMoveOption[];
  motifs: MistakeMotif[];
}): { headline: string; commentary: string } {
  const {
    ply,
    classification,
    evalAfterCp,
    evalAfterMate,
    bestMoveSan,
    topLines,
    playedLine,
    isBook,
    openingName,
    bookAlternatives,
    motifs,
  } = params;

  const moveLabel = `${ply.moveNumber}${ply.color === 'white' ? '.' : '...'} ${ply.san}`;
  const evalText = formatEvalLabel(evalAfterCp, evalAfterMate);
  const pieceName = PIECE_NAMES[ply.movedPiece] || 'piece';
  const bestPv = topLines[0]?.pvSan.slice(0, 5).join(' ') || bestMoveSan;
  const refutationPv = playedLine?.pvSan.slice(0, 4).join(' ') || '';

  if (isBook) {
    const others = (bookAlternatives || [])
      .filter((b) => b.uci !== ply.uci)
      .slice(0, 3)
      .map((b) => b.san);
    const otherStr = others.length > 0 ? ` Common book alternatives here: ${others.join(', ')}.` : '';
    return {
      headline: `${moveLabel} is a book move`,
      commentary: `${openingName ? `${openingName}. ` : ''}Standard opening theory.${otherStr}`,
    };
  }

  if (ply.isCheckmate) {
    return {
      headline: `${moveLabel} — Checkmate!`,
      commentary: `Decisive checkmate delivered with the ${pieceName}.`,
    };
  }

  if (classification === 'brilliant') {
    return {
      headline: `${moveLabel} is Brilliant!`,
      commentary: `A bold tactical sacrifice that stands up to Stockfish (${evalText}). Key continuation: ${bestPv}.`,
    };
  }

  if (classification === 'great') {
    return {
      headline: `${moveLabel} is a Great move`,
      commentary: `The only strong move in a critical position (${evalText}). Every other option gave up significant ground. Follow-up: ${bestPv}.`,
    };
  }

  if (classification === 'best') {
    const captureNote = ply.isCapture ? 'winning material cleanly' : 'keeping maximum pressure';
    return {
      headline: `${moveLabel} is the Best move`,
      commentary: `Top Stockfish choice (${evalText}), ${captureNote}.${bestPv && topLines[0]?.pvSan.length > 1 ? ` Expected line: ${bestPv}.` : ''}`,
    };
  }

  if (classification === 'excellent') {
    const alt = bestMoveSan && bestMoveSan !== ply.san ? ` Stockfish slightly preferred ${bestMoveSan}, but this keeps virtually the same evaluation (${evalText}).` : ` Strong, accurate play (${evalText}).`;
    return {
      headline: `${moveLabel} is Excellent`,
      commentary: `A very strong ${pieceName} move.${alt}`,
    };
  }

  if (classification === 'good') {
    const bookHint =
      bookAlternatives && bookAlternatives.length > 0
        ? ` Book options here were ${bookAlternatives.slice(0, 2).map((b) => b.san).join(' or ')}.`
        : '';
    return {
      headline: `${moveLabel} is a Good move`,
      commentary: `Playable (${evalText}), though ${bestMoveSan || 'another line'} was a bit sharper.${bookHint}`,
    };
  }

  if (classification === 'inaccuracy') {
    const bookHint =
      bookAlternatives && bookAlternatives.length > 0
        ? ` Theory prefers ${bookAlternatives.slice(0, 2).map((b) => b.san).join(' / ')}.`
        : '';
    return {
      headline: `${moveLabel} is an Inaccuracy`,
      commentary: `Slightly loosens your position (${evalText}). ${bestMoveSan ? `Better was ${bestMoveSan}` : 'A stronger option was available'}${bestPv && bestPv !== bestMoveSan ? ` (${bestPv})` : ''}.${bookHint}`,
    };
  }

  if (classification === 'miss') {
    const mateNote = motifs.includes('missed-mate')
      ? `You had a forced checkmate starting with ${bestMoveSan}!`
      : `You missed a big chance to seize the initiative with ${bestMoveSan}.`;
    return {
      headline: `${moveLabel} is a Miss`,
      commentary: `${mateNote} Winning line: ${bestPv}.`,
    };
  }

  if (classification === 'mistake') {
    const reason = motifs.includes('time-trouble')
      ? 'Played under low clock time — '
      : motifs.includes('endgame-slip')
        ? 'An endgame inaccuracy — '
        : '';
    const refNote = refutationPv ? ` Opponent can respond with ${refutationPv}.` : '';
    return {
      headline: `${moveLabel} is a Mistake`,
      commentary: `${reason}Eval shifts to ${evalText}.${refNote} Better was ${bestMoveSan}${bestPv && bestPv !== bestMoveSan ? ` (${bestPv})` : ''}.`,
    };
  }

  // Blunder
  let reason = `Drops significant advantage (${evalText}).`;
  if (motifs.includes('allowed-mate')) {
    reason = `Allows a forced checkmate${refutationPv ? ` after ${refutationPv}` : ''}!`;
  } else if (motifs.includes('missed-mate')) {
    reason = `Misses a forced checkmate starting with ${bestMoveSan}!`;
  } else if (motifs.includes('hanging-piece')) {
    reason = `Leaves material vulnerable${refutationPv ? ` to ${refutationPv}` : ''}.`;
  }
  const timeTag = motifs.includes('time-trouble') ? ' (low-clock blunder)' : '';
  return {
    headline: `${moveLabel} is a Blunder${timeTag}`,
    commentary: `${reason} Best was ${bestMoveSan}${bestPv && bestPv !== bestMoveSan ? ` (${bestPv})` : ''}.`,
  };
}

function gradeFromAccuracy(acc: number | null): PhaseGrade {
  if (acc === null) return 'good';
  if (acc >= 86) return 'excellent';
  if (acc >= 74) return 'good';
  if (acc >= 60) return 'okay';
  return 'needs-work';
}

function computeSideStats(
  moves: AnalyzedMove[],
  color: SideColor,
  opponentElo?: number,
): SideReviewStats {
  const sideMoves = moves.filter((m) => m.color === color);
  const counts = emptyCounts();
  for (const m of sideMoves) counts[m.classification]++;

  const avgAcc =
    sideMoves.length > 0
      ? sideMoves.reduce((sum, m) => sum + m.accuracy, 0) / sideMoves.length
      : 100;

  const phaseAcc = (phase: 'opening' | 'middlegame' | 'endgame') => {
    const subset = sideMoves.filter((m) => m.phase === phase);
    if (subset.length === 0) return null;
    return Number((subset.reduce((s, m) => s + m.accuracy, 0) / subset.length).toFixed(1));
  };

  const openingAcc = phaseAcc('opening');
  const middlegameAcc = phaseAcc('middlegame');
  const endgameAcc = phaseAcc('endgame');

  // Tactics score reflects blunder/miss avoidance & tactical finds
  const tacticalMistakes = counts.blunder * 2 + counts.miss + counts.mistake * 0.7;
  const tacticalAcc = Math.max(
    30,
    Math.min(100, 96 - tacticalMistakes * (sideMoves.length > 0 ? 110 / Math.max(12, sideMoves.length) : 8) + (counts.brilliant + counts.great) * 4),
  );

  // Calibrated Chess.com-style Estimated Game Rating (anchored around opponent Elo or 1300 baseline)
  const baseElo = opponentElo && opponentElo >= 400 && opponentElo <= 2900 ? opponentElo : 1350;
  // Map accuracy [45..98] to performance offset [-550..+750], rounded to nearest 50
  const rawRating = baseElo + (avgAcc - 74) * 26;
  const clampedRating = Math.max(400, Math.min(2800, Math.round(rawRating / 50) * 50));

  return {
    accuracy: Number(avgAcc.toFixed(1)),
    estimatedRating: clampedRating,
    counts,
    phaseAccuracy: {
      opening: openingAcc,
      middlegame: middlegameAcc,
      endgame: endgameAcc,
    },
    phaseGrades: {
      opening: gradeFromAccuracy(openingAcc),
      tactics: gradeFromAccuracy(tacticalAcc),
      strategy: gradeFromAccuracy(middlegameAcc),
      endgame: gradeFromAccuracy(endgameAcc),
    },
  };
}

/**
 * Full Two-Pass Adaptive Game Review using parallel Stockfish 19 Lite workers.
 * Pass 1: Scans all unique non-trivial positions at fast depth (MultiPV 2) in parallel.
 * Pass 2: Auto-deepens detected turning points & sharp positions to higher depth (MultiPV 3).
 */
export async function analyzeFullGame(
  game: ChessGameRecord,
  preset: AnalysisDepthPreset,
  opts: {
    signal?: AbortSignal;
    onProgress?: (progress: { stage: string; percent: number }) => void;
  } = {},
): Promise<GameReviewResult> {
  const cfg = DEPTH_PRESETS[preset];
  const plies = game.plies;
  if (plies.length === 0) {
    throw new Error('This PGN has no moves to analyze.');
  }

  // Step 1: Tag book moves offline first so we know opening name & first deviation
  let stillInBook = true;
  let lastBookOpening = game.headers.opening || 'Standard Opening';
  let lastBookEco = game.headers.eco || '';
  const bookMeta: {
    isBook: boolean;
    eco?: string;
    openingName?: string;
    alternatives: BookMoveOption[];
  }[] = [];

  for (let i = 0; i < plies.length; i++) {
    const p = plies[i];
    const lookup = isOfflineBookMove(p.fenBefore, p.uci);
    if (lookup.openingName) lastBookOpening = lookup.openingName;
    if (lookup.eco) lastBookEco = lookup.eco;

    const afterLookup = lookupOfflineBook(p.fenAfter);
    if (afterLookup.openingName) lastBookOpening = afterLookup.openingName;
    if (afterLookup.eco) lastBookEco = afterLookup.eco;

    const isBookMove = stillInBook && lookup.isBook;
    if (!isBookMove) stillInBook = false;

    bookMeta.push({
      isBook: isBookMove,
      eco: afterLookup.eco || lookup.eco || lastBookEco,
      openingName: afterLookup.openingName || lookup.openingName || lastBookOpening,
      alternatives: lookup.alternatives,
    });
  }

  // Step 2: Build unique FEN evaluation list (fen_0 = startingFen, fen_i = plies[i-1].fenAfter)
  const fens: string[] = [game.startingFen, ...plies.map((p) => p.fenAfter)];
  const pass1Tasks: { id: string; fen: string; depth: number; multiPv: number }[] = [];

  for (let i = 0; i < fens.length; i++) {
    // Skip deep eval on pure book positions except the transition ply out of book
    const isBeforeBookOnly =
      i < plies.length &&
      bookMeta[i].isBook &&
      (i === 0 || bookMeta[i - 1].isBook);
    const depth = isBeforeBookOnly ? Math.min(8, cfg.pass1Depth) : cfg.pass1Depth;
    pass1Tasks.push({
      id: `p_${i}`,
      fen: fens[i],
      depth,
      multiPv: isBeforeBookOnly ? 1 : 2,
    });
  }

  opts.onProgress?.({ stage: 'Pass 1/2: Scanning all moves with Stockfish 19 Lite...', percent: 5 });

  const evalMap = await evaluateBatchParallel(pass1Tasks, {
    signal: opts.signal,
    onProgress: (done, total) => {
      const pct = Math.round(5 + (done / Math.max(1, total)) * 65);
      opts.onProgress?.({
        stage: `Pass 1/2: Analyzing move ${Math.min(plies.length, done)} of ${plies.length}...`,
        percent: pct,
      });
    },
  });

  // Step 3: Identify candidate turning points for Pass 2 deep verification (MultiPV 3)
  const deepIndices = new Set<number>();
  for (let i = 0; i < plies.length; i++) {
    if (bookMeta[i].isBook) continue;
    const beforeEval = evalMap.get(`p_${i}`);
    const afterEval = evalMap.get(`p_${i + 1}`);
    const bLine = beforeEval?.lines[0];
    const aLine = afterEval?.lines[0];
    const wBefore = scoreToWhiteWinProb(bLine?.cp, bLine?.mate);
    const wAfter = scoreToWhiteWinProb(aLine?.cp, aLine?.mate);
    const swing = Math.abs(wBefore - wAfter);
    const second = beforeEval?.lines[1];
    const gap = second
      ? Math.abs(wBefore - scoreToWhiteWinProb(second.cp, second.mate))
      : 0;

    if (swing >= 11 || gap >= 14) {
      deepIndices.add(i);
      if (i + 1 < fens.length) deepIndices.add(i + 1);
    }
  }

  // Cap Pass 2 to at most 18 critical positions so total time stays snappy
  const pass2Ids = Array.from(deepIndices).slice(0, 18);
  if (pass2Ids.length > 0 && !opts.signal?.aborted) {
    opts.onProgress?.({
      stage: `Pass 2/2: Deepening ${pass2Ids.length} critical positions (depth ${cfg.pass2Depth})...`,
      percent: 72,
    });
    const pass2Tasks = pass2Ids.map((idx) => ({
      id: `p_${idx}`,
      fen: fens[idx],
      depth: cfg.pass2Depth,
      multiPv: 3,
    }));
    const deepResults = await evaluateBatchParallel(pass2Tasks, {
      signal: opts.signal,
      onProgress: (done, total) => {
        const pct = Math.round(72 + (done / Math.max(1, total)) * 25);
        opts.onProgress?.({
          stage: `Pass 2/2: Verifying turning points (${done}/${total})...`,
          percent: pct,
        });
      },
    });
    for (const [k, v] of deepResults.entries()) {
      evalMap.set(k, v);
    }
  }

  // Step 4: Classify every move, detect motifs, generate commentary & turning points
  const analyzedMoves: AnalyzedMove[] = [];
  let firstDeviation: OpeningDeviationInfo | undefined;

  for (let i = 0; i < plies.length; i++) {
    const ply = plies[i];
    const beforeRes: EvalTaskResult | undefined = evalMap.get(`p_${i}`);
    const afterRes: EvalTaskResult | undefined = evalMap.get(`p_${i + 1}`);

    const topLinesBefore = beforeRes?.lines || [];
    const bestLineBefore = topLinesBefore[0];
    const bestLineAfter = afterRes?.lines[0];

    const whiteWinBefore = scoreToWhiteWinProb(bestLineBefore?.cp, bestLineBefore?.mate);
    const whiteWinAfter = scoreToWhiteWinProb(bestLineAfter?.cp, bestLineAfter?.mate);
    const moverWinBefore = ply.color === 'white' ? whiteWinBefore : 100 - whiteWinBefore;
    const moverWinAfter = ply.color === 'white' ? whiteWinAfter : 100 - whiteWinAfter;

    const legalCount = getLegalMovesForFen(ply.fenBefore).length;
    const bm = bookMeta[i];

    const cls = classifySingleMove({
      ply,
      isBook: bm.isBook,
      topLinesBefore,
      bestLineAfter,
      winBefore: moverWinBefore,
      winAfter: moverWinAfter,
      legalMoveCount: legalCount,
    });

    // Track first deviation out of opening book
    if (!firstDeviation && !bm.isBook && bm.alternatives.length > 0 && i > 0) {
      firstDeviation = {
        ply: ply.ply,
        moveNumber: ply.moveNumber,
        color: ply.color,
        playedSan: ply.san,
        bookMoves: bm.alternatives,
        openingName: bm.openingName || lastBookOpening,
        eco: bm.eco || lastBookEco,
        evalLoss: Number(cls.winLoss.toFixed(1)),
      };
    }

    const bestMoveUci = bestLineBefore?.pvUci[0] || '';
    const bestMoveSan = bestLineBefore?.pvSan[0] || '';

    const evalBeforeCp = lineToNumericCp(bestLineBefore);
    const evalAfterCp = lineToNumericCp(bestLineAfter);

    const { headline, commentary } = buildCommentary({
      ply,
      classification: cls.classification,
      evalAfterCp,
      evalAfterMate: bestLineAfter?.mate,
      bestMoveSan,
      topLines: topLinesBefore,
      playedLine: bestLineAfter,
      isBook: bm.isBook,
      openingName: bm.openingName,
      bookAlternatives: bm.alternatives,
      motifs: cls.motifs,
    });

    analyzedMoves.push({
      ...ply,
      classification: cls.classification,
      evalBeforeCp,
      evalBeforeMate: bestLineBefore?.mate,
      evalAfterCp,
      evalAfterMate: bestLineAfter?.mate,
      winProbBefore: Number(moverWinBefore.toFixed(1)),
      winProbAfter: Number(moverWinAfter.toFixed(1)),
      winProbLoss: Number(cls.winLoss.toFixed(1)),
      accuracy: Number(cls.accuracy.toFixed(1)),
      bestMoveUci,
      bestMoveSan,
      topLines: topLinesBefore,
      playedLine: bestLineAfter,
      isBook: bm.isBook,
      openingName: bm.openingName,
      eco: bm.eco,
      bookAlternatives: bm.alternatives,
      commentary,
      coachHeadline: headline,
      motifs: cls.motifs,
      isTurningPoint: cls.isTurningPoint,
      turningPointKind: cls.turningPointKind,
      turningPointReason: cls.turningPointReason,
    });
  }

  const whiteStats = computeSideStats(analyzedMoves, 'white', game.headers.blackElo);
  const blackStats = computeSideStats(analyzedMoves, 'black', game.headers.whiteElo);
  const turningPointPlies = analyzedMoves
    .filter((m) => m.isTurningPoint)
    .map((m) => m.ply);

  opts.onProgress?.({ stage: 'Review complete!', percent: 100 });

  return {
    analyzedAt: Date.now(),
    engineLabel: cfg.label,
    depthPreset: preset,
    moves: analyzedMoves,
    white: whiteStats,
    black: blackStats,
    openingName: lastBookOpening,
    eco: lastBookEco,
    firstDeviation,
    turningPointPlies,
  };
}
