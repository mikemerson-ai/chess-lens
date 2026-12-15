import type {
  ChessGameRecord,
  ImprovementSummary,
  MistakeMotif,
  SideColor,
  ThemePatternStat,
} from '../types/chess';

const MOTIF_META: Record<MistakeMotif, { label: string; advice: string }> = {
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

export function computeImprovementSummary(allGames: ChessGameRecord[]): ImprovementSummary {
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
      phaseAverages: { opening: null, middlegame: null, endgame: null },
      timeline: [],
      commonMistakes: [],
      weakestOpenings: [],
      actionPlan: [
        'Upload your PGN games under "My Games" and run Game Review to start tracking your accuracy, common mistakes, and improvement over time.',
      ],
    };
  }

  const timeline: ImprovementSummary['timeline'] = [];
  const openingAccs: number[] = [];
  const middlegameAccs: number[] = [];
  const endgameAccs: number[] = [];

  const motifBucket = new Map<
    MistakeMotif,
    { count: number; examples: { gameId: string; gameTitle: string; ply: number; san: string }[] }
  >();
  const openingMap = new Map<
    string,
    { opening: string; eco: string; accs: number[]; earlyDeviations: number }
  >();

  let totalBlunders = 0;
  let totalMistakes = 0;

  for (const game of myReviewed) {
    const review = game.review!;
    const userSide: SideColor = game.userSide === 'black' ? 'black' : 'white';
    const sideStats = userSide === 'white' ? review.white : review.black;
    const oppName = userSide === 'white' ? game.headers.black : game.headers.white;
    const gameTitle = `vs ${oppName}`;

    if (sideStats.phaseAccuracy.opening !== null) openingAccs.push(sideStats.phaseAccuracy.opening);
    if (sideStats.phaseAccuracy.middlegame !== null)
      middlegameAccs.push(sideStats.phaseAccuracy.middlegame);
    if (sideStats.phaseAccuracy.endgame !== null) endgameAccs.push(sideStats.phaseAccuracy.endgame);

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
      result: resolveResultForSide(game.headers.result, userSide),
      opening: review.openingName || game.headers.opening || 'Unknown Opening',
      userSide,
    });

    // Aggregate recurring mistake motifs on the user's moves only
    for (const mv of review.moves) {
      if (mv.color !== userSide) continue;
      if (
        mv.classification !== 'blunder' &&
        mv.classification !== 'mistake' &&
        mv.classification !== 'miss'
      ) {
        continue;
      }
      for (const motif of mv.motifs) {
        const entry = motifBucket.get(motif) || { count: 0, examples: [] };
        entry.count++;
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

    // Track performance by opening
    const opName = (review.openingName || game.headers.opening || 'Other Opening').split(':')[0].trim();
    const opEntry = openingMap.get(opName) || {
      opening: opName,
      eco: review.eco || game.headers.eco || '',
      accs: [],
      earlyDeviations: 0,
    };
    opEntry.accs.push(sideStats.accuracy);
    if (
      review.firstDeviation &&
      review.firstDeviation.color === userSide &&
      review.firstDeviation.evalLoss >= 8
    ) {
      opEntry.earlyDeviations++;
    }
    openingMap.set(opName, opEntry);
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
  const commonMistakes: ThemePatternStat[] = Array.from(motifBucket.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .map(([motif, data]) => ({
      motif,
      label: MOTIF_META[motif].label,
      advice: MOTIF_META[motif].advice,
      count: data.count,
      percentage: totalMotifHits > 0 ? Math.round((data.count / totalMotifHits) * 100) : 0,
      exampleLinks: data.examples,
    }));

  const weakestOpenings = Array.from(openingMap.values())
    .map((o) => ({
      opening: o.opening,
      eco: o.eco,
      games: o.accs.length,
      avgAccuracy: Number((o.accs.reduce((s, v) => s + v, 0) / o.accs.length).toFixed(1)),
      earlyDeviations: o.earlyDeviations,
    }))
    .sort((a, b) => a.avgAccuracy - b.avgAccuracy)
    .slice(0, 6);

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
  const opAvg = avg(openingAccs);
  const midAvg = avg(middlegameAccs);
  const endAvg = avg(endgameAccs);
  const phasePairs = [
    { name: 'Opening', val: opAvg },
    { name: 'Middlegame', val: midAvg },
    { name: 'Endgame', val: endAvg },
  ].filter((p): p is { name: string; val: number } => p.val !== null);

  if (phasePairs.length >= 2) {
    phasePairs.sort((a, b) => a.val - b.val);
    const weakest = phasePairs[0];
    const strongest = phasePairs[phasePairs.length - 1];
    if (strongest.val - weakest.val >= 6) {
      actionPlan.push(
        `Biggest phase gap: Your ${weakest.name} averages ${weakest.val}% accuracy vs. ${strongest.val}% in the ${strongest.name}. Spend 70% of your study time reviewing ${weakest.name.toLowerCase()} turning points.`,
      );
    }
  }
  if (weakestOpenings.length > 0 && weakestOpenings[0].avgAccuracy < 78) {
    const w = weakestOpenings[0];
    actionPlan.push(
      `Opening prep target: ${w.opening} (${w.avgAccuracy}% avg across ${w.games} game${w.games > 1 ? 's' : ''}). Open your games in this line and study the first deviation in the Openings tab.`,
    );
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
    phaseAverages: {
      opening: opAvg,
      middlegame: midAvg,
      endgame: endAvg,
    },
    timeline,
    commonMistakes,
    weakestOpenings,
    actionPlan,
  };
}
