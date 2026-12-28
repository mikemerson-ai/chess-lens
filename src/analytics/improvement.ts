import type {
  AnalyzedMove,
  ChessGameRecord,
  CrossGameDrillItem,
  DrillSequenceStep,
  ImprovementSummary,
  MistakeDrillRecord,
  MistakeMotif,
  OpeningColorBucket,
  OpeningDiagnosticStat,
  PhaseGrade,
  SideColor,
  SkillDimensionStat,
  StartupBlunderBrief,
  ThemePatternStat,
} from '../types/chess';
import { applyUciMove } from '../engine/pgnParser';

export const MOTIF_META: Record<MistakeMotif, { label: string; advice: string }> = {
  'hanging-piece': {
    label: 'Hanging Pieces / Loose Material',
    advice:
      'Before moving, run a quick 2-second blunder check: "What did my last move stop defending, and can my opponent capture anything immediately?"',
  },
  'missed-tactic': {
    label: 'Missed Tactical Punishments',
    advice:
      'Whenever your opponent makes an aggressive or uncoordinated move, scan all checks, captures, and forcing attacks (CCT) before playing a quiet move.',
  },
  'missed-mate': {
    label: 'Missed Checkmates',
    advice:
      'When your opponent’s king is exposed, calculate forcing checks first—even piece sacrifices—before retreating or trading queens.',
  },
  'allowed-mate': {
    label: 'Allowed Mate Threats',
    advice:
      'Watch back-rank weaknesses and queen+bishop batteries aimed at your king; create luft (h3/h6) or challenge attacking pieces early.',
  },
  'opening-deviation': {
    label: 'Early Opening Deviations',
    advice:
      'Review the first move where you leave book in your main openings—focus on developing minor pieces and castling before launching flank attacks.',
  },
  'endgame-slip': {
    label: 'Endgame Conversion / Technique Slips',
    advice:
      'Activate your king immediately in the endgame, push passed pawns with rook support behind them, and double-check pawn races before trading.',
  },
  'time-trouble': {
    label: 'Low-Clock / Time-Trouble Errors',
    advice:
      'Notice where you spent 25+ seconds in the early middlegame. Aim to bank time during routine developing moves so you keep >1 minute for critical tactics.',
  },
  'king-safety': {
    label: 'King Safety Weaknesses',
    advice:
      'Avoid pushing pawns in front of your castled king unnecessarily and castle promptly before opening central files.',
  },
  'positional-drift': {
    label: 'Positional / Strategic Drift',
    advice:
      'When there is no immediate tactic, ask: "Which of my pieces is least active, and what is my opponent’s next threat?"',
  },
};

function resolveResultForSide(
  result: string,
  side: SideColor,
): 'win' | 'loss' | 'draw' | 'unknown' {
  if (result === '1-0') return side === 'white' ? 'win' : 'loss';
  if (result === '0-1') return side === 'black' ? 'win' : 'loss';
  if (result === '1/2-1/2') return 'draw';
  return 'unknown';
}

function parseSortableDate(dateStr?: string, fallbackTs = 0): number {
  if (!dateStr) return fallbackTs;
  const cleaned = dateStr.replace(/\./g, '-');
  const t = Date.parse(cleaned);
  return Number.isNaN(t) ? fallbackTs : t;
}

export function getDrillItemId(gameId: string, ply: number): string {
  return `${gameId}:${ply}`;
}

export function isDrillItemDue(record: MistakeDrillRecord | undefined, now = Date.now()): boolean {
  if (!record) return true;
  if (record.mastered) return false;
  return record.nextDueAt <= now;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function computeNextDrillRecord(
  gameId: string,
  ply: number,
  prev: MistakeDrillRecord | undefined,
  outcome: 'clean-solve' | 'assisted-solve' | 'revealed',
  now = Date.now(),
): MistakeDrillRecord {
  const id = getDrillItemId(gameId, ply);
  const attempts = (prev?.attempts ?? 0) + 1;
  const prevStreak = prev?.solvedStreak ?? 0;

  if (outcome === 'clean-solve') {
    const solvedStreak = prevStreak + 1;
    const intervalMs =
      solvedStreak === 1 ? 1 * DAY_MS : solvedStreak === 2 ? 3 * DAY_MS : 7 * DAY_MS;
    return {
      id,
      gameId,
      ply,
      attempts,
      solvedStreak,
      lastReviewedAt: now,
      nextDueAt: now + intervalMs,
      mastered: solvedStreak >= 3,
    };
  }

  if (outcome === 'assisted-solve') {
    const solvedStreak = Math.max(1, prevStreak);
    return {
      id,
      gameId,
      ply,
      attempts,
      solvedStreak,
      lastReviewedAt: now,
      nextDueAt: now + 12 * HOUR_MS,
      mastered: false,
    };
  }

  return {
    id,
    gameId,
    ply,
    attempts,
    solvedStreak: 0,
    lastReviewedAt: now,
    nextDueAt: now,
    mastered: false,
  };
}

export function buildCrossGameDrillQueue(
  allGames: ChessGameRecord[],
  drillProgress: Record<string, MistakeDrillRecord>,
  options?: { motif?: MistakeMotif; limit?: number; includeScheduled?: boolean },
): CrossGameDrillItem[] {
  const now = Date.now();
  const myReviewed = allGames
    .filter((g) => g.collection === 'my-games' && g.review)
    .sort(
      (a, b) =>
        parseSortableDate(b.headers.date, b.createdAt) -
        parseSortableDate(a.headers.date, a.createdAt),
    );

  const candidates: CrossGameDrillItem[] = [];

  for (const game of myReviewed) {
    const review = game.review!;
    const userSide: SideColor = game.userSide === 'black' ? 'black' : 'white';
    const oppName = userSide === 'white' ? game.headers.black : game.headers.white;
    const gameTitle = `vs ${oppName}`;
    const date = game.headers.date || new Date(game.createdAt).toLocaleDateString();
    const opening = review.openingName || game.headers.opening || 'Unknown Opening';

    for (const mv of review.moves) {
      if (mv.color !== userSide) continue;
      if (
        mv.classification !== 'blunder' &&
        mv.classification !== 'mistake' &&
        mv.classification !== 'miss'
      ) {
        continue;
      }
      if (options?.motif && !mv.motifs.includes(options.motif)) {
        continue;
      }

      const id = getDrillItemId(game.id, mv.ply);
      const record = drillProgress[id];
      const prevPly = mv.ply > 1 ? game.plies[mv.ply - 2] : undefined;

      candidates.push({
        id,
        gameId: game.id,
        gameTitle,
        whiteName: game.headers.white || 'White',
        blackName: game.headers.black || 'Black',
        whiteElo: game.headers.whiteElo,
        blackElo: game.headers.blackElo,
        date,
        opening,
        userSide,
        move: mv,
        prevMove: prevPly ? { from: prevPly.from, to: prevPly.to } : undefined,
        motifLabels: mv.motifs.map((m) => MOTIF_META[m].label),
        drillRecord: record,
      });
    }
  }

  // Prioritize: (1) due & unmastered first, (2) scheduled-but-unmastered, (3) mastered;
  // within each tier, sort by highest winProbLoss (most costly mistakes first)
  const tierOf = (rec?: MistakeDrillRecord) => {
    if (!rec) return 0; // never practiced -> due now
    if (!rec.mastered && rec.nextDueAt <= now) return 0; // due now
    if (!rec.mastered) return 1; // practiced recently, not yet mastered
    return 2; // mastered
  };

  candidates.sort((a, b) => {
    const tierDiff = tierOf(a.drillRecord) - tierOf(b.drillRecord);
    if (tierDiff !== 0) return tierDiff;
    const impactDiff = b.move.winProbLoss - a.move.winProbLoss;
    if (Math.abs(impactDiff) > 0.5) return impactDiff;
    return (a.drillRecord?.lastReviewedAt ?? 0) - (b.drillRecord?.lastReviewedAt ?? 0);
  });

  const dueOnly = candidates.filter((c) => isDrillItemDue(c.drillRecord, now));
  const pool =
    options?.includeScheduled || dueOnly.length === 0 ? candidates : dueOnly;

  return options?.limit ? pool.slice(0, options.limit) : pool;
}

/**
 * Build a validated multi-move redo sequence from Stockfish's best PV (up to 3 user moves = 5 plies).
 * Always ends on a user move (odd length: 1, 3, or 5 plies) and stops early if checkmate occurs.
 */
export function buildDrillSequence(move: AnalyzedMove): {
  steps: DrillSequenceStep[];
  totalUserMoves: number;
} {
  const bestLine = move.topLines[0];
  const rawPv = bestLine?.pvUci?.length ? bestLine.pvUci : move.bestMoveUci ? [move.bestMoveUci] : [];
  if (rawPv.length === 0) {
    return { steps: [], totalUserMoves: 0 };
  }

  // Ask for up to 3 user moves (5 plies) on forced mates or major blunders (>= 20% win-prob loss),
  // otherwise up to 2 user moves (3 plies).
  const isHighImpact = bestLine?.mate !== undefined || move.winProbLoss >= 20;
  const maxPlies = isHighImpact ? 5 : 3;

  const validated: DrillSequenceStep[] = [];
  let curFen = move.fenBefore;

  for (let i = 0; i < Math.min(rawPv.length, maxPlies); i++) {
    const uci = rawPv[i];
    const applied = applyUciMove(curFen, uci);
    if (!applied) break;
    const isUserMove = i % 2 === 0;
    validated.push({
      plyOffset: i,
      uci,
      san: applied.san,
      from: applied.from,
      to: applied.to,
      fenBefore: curFen,
      fenAfter: applied.fen,
      isUserMove,
    });
    curFen = applied.fen;
    if (applied.san.endsWith('#')) {
      break;
    }
  }

  // Trim trailing opponent move so the puzzle always finishes on a user move
  while (validated.length > 1 && !validated[validated.length - 1].isUserMove) {
    validated.pop();
  }

  const totalUserMoves = validated.filter((s) => s.isUserMove).length;
  return { steps: validated, totalUserMoves };
}

/**
 * Computes the Startup Blunder Warmup brief from all due mistakes in "My Games".
 * Returns null if there are no due unmastered mistakes to greet the user with.
 */
export function getStartupBlunderBrief(
  allGames: ChessGameRecord[],
  drillProgress: Record<string, MistakeDrillRecord>,
): StartupBlunderBrief | null {
  const now = Date.now();
  const allCandidates = buildCrossGameDrillQueue(allGames, drillProgress, {
    includeScheduled: true,
  });
  const dueItems = allCandidates.filter((item) => isDrillItemDue(item.drillRecord, now));
  if (dueItems.length === 0) return null;

  // Count motif frequencies across all personal mistakes to highlight recurring leaks
  const motifCounts = new Map<MistakeMotif, number>();
  for (const item of allCandidates) {
    for (const m of item.move.motifs) {
      motifCounts.set(m, (motifCounts.get(m) ?? 0) + 1);
    }
  }

  const topBlunder = dueItems[0];
  let recurringMotif: StartupBlunderBrief['recurringMotif'];

  // Prefer a recurring motif from the top blunder itself (>= 2 occurrences)
  for (const m of topBlunder.move.motifs) {
    const count = motifCounts.get(m) ?? 0;
    if (count >= 2 && (!recurringMotif || count > recurringMotif.count)) {
      recurringMotif = {
        motif: m,
        label: MOTIF_META[m].label,
        count,
        advice: MOTIF_META[m].advice,
      };
    }
  }

  // Fallback to the #1 recurring motif overall if >= 2 occurrences
  if (!recurringMotif) {
    let bestMotif: MistakeMotif | null = null;
    let bestCount = 1;
    for (const [m, count] of motifCounts.entries()) {
      if (count > bestCount) {
        bestCount = count;
        bestMotif = m;
      }
    }
    if (bestMotif) {
      recurringMotif = {
        motif: bestMotif,
        label: MOTIF_META[bestMotif].label,
        count: bestCount,
        advice: MOTIF_META[bestMotif].advice,
      };
    }
  }

  return {
    topItems: dueItems.slice(0, 5),
    dueCount: dueItems.length,
    recurringMotif,
  };
}

export function computeImprovementSummary(
  allGames: ChessGameRecord[],
  drillProgress: Record<string, MistakeDrillRecord> = {},
): ImprovementSummary {
  const now = Date.now();
  // Strictly isolate personal stats to "my-games" with completed reviews
  const myReviewed = allGames
    .filter((g) => g.collection === 'my-games' && g.review)
    .sort(
      (a, b) =>
        parseSortableDate(a.headers.date, a.createdAt) -
        parseSortableDate(b.headers.date, b.createdAt),
    );

  if (myReviewed.length === 0) {
    return {
      totalReviewedGames: 0,
      avgAccuracy: 0,
      accuracyDelta: null,
      avgEstimatedRating: 0,
      ratingDelta: null,
      blundersPerGame: 0,
      mistakesPerGame: 0,
      drillStats: { totalMistakes: 0, dueCount: 0, masteredCount: 0 },
      phaseAverages: { opening: null, middlegame: null, endgame: null },
      skillProfile: [],
      openingDiagnostics: [],
      timeline: [],
      commonMistakes: [],
      actionPlan: [
        'Upload your PGN games under "My Games" and run Game Review to start tracking your accuracy, common mistakes, and improvement over time.',
      ],
    };
  }

  const gradeToScore = (g: PhaseGrade): number => {
    if (g === 'excellent') return 92;
    if (g === 'good') return 80;
    if (g === 'okay') return 66;
    return 48;
  };

  const resolveOpeningBucket = (game: ChessGameRecord, userSide: SideColor): OpeningColorBucket => {
    if (userSide === 'white') return 'white';
    const firstMove = game.plies[0]?.san;
    if (firstMove === 'e4') return 'black-e4';
    if (firstMove === 'd4') return 'black-d4';
    return 'black-other';
  };

  const timeline: ImprovementSummary['timeline'] = [];
  const openingAccs: number[] = [];
  const middlegameAccs: number[] = [];
  const endgameAccs: number[] = [];
  const tacticalMoveAccs: number[] = [];
  const tacticalGradeScores: number[] = [];
  const strategyMoveAccs: number[] = [];
  const strategyGradeScores: number[] = [];

  let hasClockData = false;
  let timeTroubleErrors = 0;
  let slowThinkErrors = 0;
  let winningGamesReached = 0;
  let winningGamesConverted = 0;

  const motifBucket = new Map<
    MistakeMotif,
    {
      count: number;
      totalWinProbLost: number;
      dueCount: number;
      masteredCount: number;
      examples: { gameId: string; gameTitle: string; ply: number; san: string }[];
    }
  >();
  const openingDiagMap = new Map<
    string,
    {
      opening: string;
      eco: string;
      bucket: OpeningColorBucket;
      accs: number[];
      wins: number;
      draws: number;
      losses: number;
      earlyDeviations: number;
      earlyCollapseLosses: number;
      jumpTarget?: { gameId: string; ply: number; label: string };
    }
  >();

  let totalBlunders = 0;
  let totalMistakes = 0;
  let drillTotalMistakes = 0;
  let drillDueCount = 0;
  let drillMasteredCount = 0;

  for (const game of myReviewed) {
    const review = game.review!;
    const userSide: SideColor = game.userSide === 'black' ? 'black' : 'white';
    const sideStats = userSide === 'white' ? review.white : review.black;
    const oppName = userSide === 'white' ? game.headers.black : game.headers.white;
    const gameTitle = `vs ${oppName}`;
    const gameResult = resolveResultForSide(game.headers.result, userSide);

    if (sideStats.phaseAccuracy.opening !== null) openingAccs.push(sideStats.phaseAccuracy.opening);
    if (sideStats.phaseAccuracy.middlegame !== null)
      middlegameAccs.push(sideStats.phaseAccuracy.middlegame);
    if (sideStats.phaseAccuracy.endgame !== null) endgameAccs.push(sideStats.phaseAccuracy.endgame);

    tacticalGradeScores.push(gradeToScore(sideStats.phaseGrades.tactics));
    strategyGradeScores.push(gradeToScore(sideStats.phaseGrades.strategy));

    totalBlunders += sideStats.counts.blunder;
    totalMistakes += sideStats.counts.mistake + sideStats.counts.miss;

    timeline.push({
      gameId: game.id,
      label: gameTitle,
      date: game.headers.date || new Date(game.createdAt).toLocaleDateString(),
      accuracy: sideStats.accuracy,
      estimatedRating: sideStats.estimatedRating,
      blunders: sideStats.counts.blunder,
      mistakes: sideStats.counts.mistake + sideStats.counts.miss,
      result: gameResult,
      opening: review.openingName || game.headers.opening || 'Unknown Opening',
      userSide,
    });

    let reachedWinningEval = false;
    let hadEarlyCollapse = false;
    let earliestCollapsePly: { ply: number; moveNumber: number; san: string } | null = null;

    // Aggregate recurring mistake motifs, skill signals & drill mastery on the user's moves only
    for (const mv of review.moves) {
      if (mv.color !== userSide) continue;

      if (mv.clockSec !== undefined || mv.timeSpentSec !== undefined) {
        hasClockData = true;
      }

      // Check if user reached a clearly winning position (+2.5 or forced mate for user)
      const userEvalBefore = userSide === 'white' ? mv.evalBeforeCp : -mv.evalBeforeCp;
      const userMateBefore =
        mv.evalBeforeMate !== undefined
          ? userSide === 'white'
            ? mv.evalBeforeMate
            : -mv.evalBeforeMate
          : undefined;
      if (userEvalBefore >= 250 || (userMateBefore !== undefined && userMateBefore > 0)) {
        reachedWinningEval = true;
      }

      const isError =
        mv.classification === 'blunder' ||
        mv.classification === 'mistake' ||
        mv.classification === 'miss';
      const isInaccOrWorse = isError || mv.classification === 'inaccuracy';

      // Track pre-move-15 collapse for losses
      const userEvalAfter = userSide === 'white' ? mv.evalAfterCp : -mv.evalAfterCp;
      if (
        mv.moveNumber <= 15 &&
        isInaccOrWorse &&
        (mv.winProbLoss >= 15 || userEvalAfter <= -200)
      ) {
        hadEarlyCollapse = true;
        if (!earliestCollapsePly) {
          earliestCollapsePly = { ply: mv.ply, moveNumber: mv.moveNumber, san: mv.san };
        }
      }

      // Tactics vs Strategy move classification for 6-Skill Profile
      const isTacticalMotif = mv.motifs.some(
        (m) =>
          m === 'hanging-piece' ||
          m === 'missed-tactic' ||
          m === 'missed-mate' ||
          m === 'allowed-mate',
      );
      const sharpGap =
        mv.topLines.length >= 2 &&
        Math.abs((mv.topLines[0].cp ?? 0) - (mv.topLines[1].cp ?? 0)) >= 120;
      if (
        isTacticalMotif ||
        sharpGap ||
        mv.isCapture ||
        mv.isCheck ||
        mv.classification === 'brilliant' ||
        mv.classification === 'great'
      ) {
        if (!mv.isBook) tacticalMoveAccs.push(mv.accuracy);
      } else if (!mv.isBook && mv.phase === 'middlegame') {
        strategyMoveAccs.push(mv.accuracy);
      }

      // Time management signals
      if (isError && (mv.motifs.includes('time-trouble') || (mv.clockSec !== undefined && mv.clockSec <= 30))) {
        timeTroubleErrors++;
      } else if (isInaccOrWorse && mv.timeSpentSec !== undefined && mv.timeSpentSec >= 35) {
        slowThinkErrors++;
      }

      if (!isError) continue;

      const drillRec = drillProgress[getDrillItemId(game.id, mv.ply)];
      const isDue = isDrillItemDue(drillRec, now);
      const isMastered = Boolean(drillRec?.mastered);
      drillTotalMistakes++;
      if (isDue) drillDueCount++;
      if (isMastered) drillMasteredCount++;

      for (const motif of mv.motifs) {
        const entry = motifBucket.get(motif) || {
          count: 0,
          totalWinProbLost: 0,
          dueCount: 0,
          masteredCount: 0,
          examples: [],
        };
        entry.count++;
        entry.totalWinProbLost += mv.winProbLoss;
        if (isDue) entry.dueCount++;
        if (isMastered) entry.masteredCount++;
        if (entry.examples.length < 4) {
          entry.examples.push({
            gameId: game.id,
            gameTitle,
            ply: mv.ply,
            san: `${mv.moveNumber}${mv.color === 'white' ? '.' : '...'} ${mv.san}`,
          });
        }
        motifBucket.set(motif, entry);
      }
    }

    if (reachedWinningEval && gameResult !== 'unknown') {
      winningGamesReached++;
      if (gameResult === 'win') winningGamesConverted++;
    }

    // Track performance by opening (color-split diagnostics)
    const opName = (review.openingName || game.headers.opening || 'Other Opening').split(':')[0].trim();
    const opEco = review.eco || game.headers.eco || '';
    const hasEarlyDev = Boolean(
      review.firstDeviation &&
        review.firstDeviation.color === userSide &&
        review.firstDeviation.evalLoss >= 8,
    );

    const bucket = resolveOpeningBucket(game, userSide);
    const diagKey = `${bucket}::${opName}`;
    const diagEntry = openingDiagMap.get(diagKey) || {
      opening: opName,
      eco: opEco,
      bucket,
      accs: [],
      wins: 0,
      draws: 0,
      losses: 0,
      earlyDeviations: 0,
      earlyCollapseLosses: 0,
    };
    diagEntry.accs.push(sideStats.accuracy);
    if (gameResult === 'win') diagEntry.wins++;
    else if (gameResult === 'draw') diagEntry.draws++;
    else if (gameResult === 'loss') {
      diagEntry.losses++;
      if (hadEarlyCollapse) diagEntry.earlyCollapseLosses++;
    }
    if (hasEarlyDev) {
      diagEntry.earlyDeviations++;
      if (review.firstDeviation) {
        diagEntry.jumpTarget = {
          gameId: game.id,
          ply: review.firstDeviation.ply,
          label: `${review.firstDeviation.moveNumber}${userSide === 'white' ? '.' : '...'} ${review.firstDeviation.playedSan}`,
        };
      }
    } else if (gameResult === 'loss' && earliestCollapsePly && !diagEntry.jumpTarget) {
      diagEntry.jumpTarget = {
        gameId: game.id,
        ply: earliestCollapsePly.ply,
        label: `${earliestCollapsePly.moveNumber}${userSide === 'white' ? '.' : '...'} ${earliestCollapsePly.san}`,
      };
    }
    openingDiagMap.set(diagKey, diagEntry);
  }

  const avg = (arr: number[]) =>
    arr.length > 0 ? Number((arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(1)) : null;

  const avgAccuracy = avg(timeline.map((t) => t.accuracy)) ?? 0;
  const avgEstimatedRating = Math.round(
    timeline.reduce((s, t) => s + t.estimatedRating, 0) / timeline.length,
  );

  // Trend delta: compare recent half vs earlier half (when >= 2 games)
  let accuracyDelta: number | null = null;
  let ratingDelta: number | null = null;
  if (timeline.length >= 2) {
    const mid = Math.floor(timeline.length / 2);
    const earlier = timeline.slice(0, mid);
    const recent = timeline.slice(mid);
    const eAcc = earlier.reduce((s, x) => s + x.accuracy, 0) / earlier.length;
    const rAcc = recent.reduce((s, x) => s + x.accuracy, 0) / recent.length;
    accuracyDelta = Number((rAcc - eAcc).toFixed(1));

    const eRat = earlier.reduce((s, x) => s + x.estimatedRating, 0) / earlier.length;
    const rRat = recent.reduce((s, x) => s + x.estimatedRating, 0) / recent.length;
    ratingDelta = Math.round(rRat - eRat);
  }

  const totalMotifHits = Array.from(motifBucket.values()).reduce((s, b) => s + b.count, 0);
  // Rank motifs by total win-probability impact first, then count
  const commonMistakes: ThemePatternStat[] = Array.from(motifBucket.entries())
    .sort((a, b) => b[1].totalWinProbLost - a[1].totalWinProbLost || b[1].count - a[1].count)
    .map(([motif, data]) => ({
      motif,
      label: MOTIF_META[motif].label,
      advice: MOTIF_META[motif].advice,
      count: data.count,
      percentage: totalMotifHits > 0 ? Math.round((data.count / totalMotifHits) * 100) : 0,
      totalWinProbLost: Math.round(data.totalWinProbLost),
      dueCount: data.dueCount,
      masteredCount: data.masteredCount,
      exampleLinks: data.examples,
    }));

  const openingDiagnostics: OpeningDiagnosticStat[] = Array.from(openingDiagMap.values())
    .map((o) => {
      const games = o.accs.length;
      const avgAcc = Number((o.accs.reduce((s, v) => s + v, 0) / games).toFixed(1));
      const winRate = Math.round((o.wins / games) * 100);
      return {
        opening: o.opening,
        eco: o.eco,
        bucket: o.bucket,
        games,
        wins: o.wins,
        draws: o.draws,
        losses: o.losses,
        winRate,
        avgAccuracy: avgAcc,
        earlyDeviations: o.earlyDeviations,
        earlyCollapseLosses: o.earlyCollapseLosses,
        jumpTarget: o.jumpTarget,
      };
    })
    .sort((a, b) => {
      // Surface openings with early-collapse losses and lower win rates / accuracy first
      if (b.earlyCollapseLosses !== a.earlyCollapseLosses) {
        return b.earlyCollapseLosses - a.earlyCollapseLosses;
      }
      if (a.winRate !== b.winRate) return a.winRate - b.winRate;
      return a.avgAccuracy - b.avgAccuracy;
    });

  // Build 6-Dimension Skill Profile
  const opAvg = avg(openingAccs);
  const midAvg = avg(middlegameAccs);
  const endAvg = avg(endgameAccs);
  const tacticsScore =
    avg(tacticalMoveAccs) !== null
      ? Math.round(avg(tacticalMoveAccs)! * 0.7 + (avg(tacticalGradeScores) ?? 75) * 0.3)
      : avg(tacticalGradeScores) !== null
        ? Math.round(avg(tacticalGradeScores)!)
        : null;
  const strategyScore =
    avg(strategyMoveAccs) !== null
      ? Math.round(avg(strategyMoveAccs)! * 0.7 + (avg(strategyGradeScores) ?? 75) * 0.3)
      : avg(strategyGradeScores) !== null
        ? Math.round(avg(strategyGradeScores)!)
        : null;
  const timeScore = hasClockData
    ? Math.max(
        25,
        Math.min(
          100,
          Math.round(
            100 -
              (timeTroubleErrors / myReviewed.length) * 20 -
              (slowThinkErrors / myReviewed.length) * 6,
          ),
        ),
      )
    : null;
  const conversionScore =
    winningGamesReached > 0
      ? Math.round((winningGamesConverted / winningGamesReached) * 100)
      : null;

  const rawSkills: SkillDimensionStat[] = [
    {
      id: 'opening',
      label: 'Opening',
      score: opAvg !== null ? Math.round(opAvg) : null,
      detail: opAvg !== null ? `${opAvg.toFixed(1)}% phase accuracy` : 'No opening phase data',
      isWeakness: false,
    },
    {
      id: 'tactics',
      label: 'Tactics',
      score: tacticsScore,
      detail:
        totalBlunders > 0
          ? `${totalBlunders} blunder${totalBlunders === 1 ? '' : 's'} across ${myReviewed.length} game${myReviewed.length === 1 ? '' : 's'}`
          : 'Clean tactical vision so far',
      isWeakness: false,
    },
    {
      id: 'strategy',
      label: 'Strategy',
      score: strategyScore,
      detail:
        midAvg !== null ? `${midAvg.toFixed(1)}% middlegame accuracy` : 'Quiet middlegame positioning',
      isWeakness: false,
    },
    {
      id: 'endgame',
      label: 'Endgame',
      score: endAvg !== null ? Math.round(endAvg) : null,
      detail: endAvg !== null ? `${endAvg.toFixed(1)}% phase accuracy` : 'No endgames reached yet',
      isWeakness: false,
    },
    {
      id: 'time-mgmt',
      label: 'Time Mgmt',
      score: timeScore,
      detail: !hasClockData
        ? 'Needs PGN [%clk] tags'
        : timeTroubleErrors > 0
          ? `${timeTroubleErrors} low-clock error${timeTroubleErrors === 1 ? '' : 's'}`
          : slowThinkErrors > 0
            ? `${slowThinkErrors} slow-think slip${slowThinkErrors === 1 ? '' : 's'}`
            : 'Steady clock discipline',
      isWeakness: false,
    },
    {
      id: 'conversion',
      label: 'Conversion',
      score: conversionScore,
      detail:
        winningGamesReached === 0
          ? 'No +2.5 positions yet'
          : winningGamesConverted === winningGamesReached
            ? `Converted ${winningGamesConverted}/${winningGamesReached} won games`
            : `Converted ${winningGamesConverted}/${winningGamesReached} won games`,
      isWeakness: false,
    },
  ];

  // Flag the single lowest scored skill (when at least 2 dimensions exist and lowest < 85)
  const scoredSkills = rawSkills.filter((s) => s.score !== null);
  if (scoredSkills.length >= 2) {
    let lowest = scoredSkills[0];
    for (const s of scoredSkills) {
      if ((s.score ?? 100) < (lowest.score ?? 100)) lowest = s;
    }
    if ((lowest.score ?? 100) < 85) {
      lowest.isWeakness = true;
    }
  }
  const skillProfile = rawSkills;

  // Build concrete, prioritized Action Plan from actual patterns
  const actionPlan: string[] = [];
  if (commonMistakes.length > 0) {
    const top = commonMistakes[0];
    actionPlan.push(
      `Primary leak: ${top.label} (${top.count} occurrence${top.count > 1 ? 's' : ''}). ${top.advice}`,
    );
  }
  if (commonMistakes.length > 1) {
    const second = commonMistakes[1];
    actionPlan.push(`Secondary focus: ${second.label} (${second.count}×). ${second.advice}`);
  }
  if (winningGamesReached >= 2 && conversionScore !== null && conversionScore < 75) {
    const dropped = winningGamesReached - winningGamesConverted;
    actionPlan.push(
      `Conversion leak: You reached a winning position (+2.5 or better) in ${winningGamesReached} games but dropped ${dropped}. Slow down once ahead and trade into a simple endgame.`,
    );
  }
  const earlyLeakOpening = openingDiagnostics.find((o) => o.earlyCollapseLosses > 0);
  if (earlyLeakOpening) {
    const bucketLabel =
      earlyLeakOpening.bucket === 'white'
        ? 'as White'
        : earlyLeakOpening.bucket === 'black-e4'
          ? 'as Black vs 1.e4'
          : earlyLeakOpening.bucket === 'black-d4'
            ? 'as Black vs 1.d4'
            : 'as Black';
    actionPlan.push(
      `Early opening leak (${bucketLabel} · ${earlyLeakOpening.opening}): ${earlyLeakOpening.earlyCollapseLosses} of ${earlyLeakOpening.losses} loss${earlyLeakOpening.losses === 1 ? '' : 'es'} broke down before move 15. Review your first deviation before studying deeper middlegame theory.`,
    );
  } else {
    const weakestDiag = [...openingDiagnostics].sort((a, b) => a.avgAccuracy - b.avgAccuracy)[0];
    if (weakestDiag && weakestDiag.avgAccuracy < 78) {
      actionPlan.push(
        `Opening prep target: ${weakestDiag.opening} (${weakestDiag.avgAccuracy}% avg across ${weakestDiag.games} game${weakestDiag.games > 1 ? 's' : ''}). Open your games in this line and study the first deviation in the Openings tab.`,
      );
    }
  }
  if (actionPlan.length === 0) {
    actionPlan.push(
      'Strong overall accuracy! Keep uploading games and drill your turning points in Retry Mistakes to lock in sharp tactical patterns.',
    );
  }

  return {
    totalReviewedGames: myReviewed.length,
    avgAccuracy,
    accuracyDelta,
    avgEstimatedRating,
    ratingDelta,
    blundersPerGame: Number((totalBlunders / myReviewed.length).toFixed(2)),
    mistakesPerGame: Number((totalMistakes / myReviewed.length).toFixed(2)),
    drillStats: {
      totalMistakes: drillTotalMistakes,
      dueCount: drillDueCount,
      masteredCount: drillMasteredCount,
    },
    phaseAverages: {
      opening: opAvg,
      middlegame: midAvg,
      endgame: endAvg,
    },
    skillProfile,
    openingDiagnostics,
    timeline,
    commonMistakes,
    actionPlan,
  };
}
