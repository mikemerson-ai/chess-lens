export type GameCollection = 'my-games' | 'study-pgns';

export type SideColor = 'white' | 'black';

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'book'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export type PhaseGrade = 'excellent' | 'good' | 'okay' | 'needs-work';

export interface EngineLine {
  multipv: number;
  depth: number;
  cp?: number; // centipawns from White's perspective
  mate?: number; // mate in N moves from White's perspective (+ White mates, - Black mates)
  pvUci: string[]; // UCI moves e.g. ["e2e4", "e7e5"]
  pvSan: string[]; // SAN moves e.g. ["e4", "e5"]
}

export interface BookMoveOption {
  uci: string;
  san: string;
  white?: number;
  draws?: number;
  black?: number;
  total?: number;
  openingName?: string;
  source: 'eco' | 'lichess-masters' | 'lichess-db';
}

export interface PgnVariationBranch {
  /** SAN moves for a side variation attached to this ply in the uploaded PGN */
  moves: string[];
  uciMoves: string[];
  comment?: string;
}

export interface ParsedPly {
  ply: number; // 1-indexed (1 = White move 1, 2 = Black move 1, etc.)
  moveNumber: number; // 1, 1, 2, 2...
  color: SideColor;
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  fenBefore: string;
  fenAfter: string;
  clockSec?: number; // Remaining clock in seconds parsed from [%clk ...]
  timeSpentSec?: number; // Time spent on this move in seconds
  pgnComment?: string;
  pgnVariations?: PgnVariationBranch[];
  isCapture: boolean;
  isCheck: boolean;
  isCheckmate: boolean;
  capturedPiece?: 'p' | 'n' | 'b' | 'r' | 'q';
  movedPiece: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
  phase: GamePhase;
}

export type MistakeMotif =
  | 'hanging-piece'
  | 'missed-mate'
  | 'allowed-mate'
  | 'missed-tactic'
  | 'opening-deviation'
  | 'endgame-slip'
  | 'time-trouble'
  | 'king-safety'
  | 'positional-drift';

export interface AnalyzedMove extends ParsedPly {
  classification: MoveClassification;
  evalBeforeCp: number; // White perspective, clamped or mate-encoded
  evalBeforeMate?: number;
  evalAfterCp: number; // White perspective
  evalAfterMate?: number;
  winProbBefore: number; // 0..100 for mover
  winProbAfter: number; // 0..100 for mover
  winProbLoss: number; // >= 0 expected points lost
  accuracy: number; // 0..100 move accuracy
  bestMoveUci: string;
  bestMoveSan: string;
  topLines: EngineLine[]; // MultiPV lines from fenBefore
  playedLine?: EngineLine; // Best continuation after the move actually played (from fenAfter)
  isBook: boolean;
  openingName?: string;
  eco?: string;
  bookAlternatives?: BookMoveOption[];
  commentary: string;
  coachHeadline: string;
  motifs: MistakeMotif[];
  isTurningPoint: boolean;
  turningPointKind?: 'positive' | 'negative' | 'variation';
  turningPointReason?: string;
}

export interface SideReviewStats {
  accuracy: number;
  estimatedRating: number;
  counts: Record<MoveClassification, number>;
  phaseGrades: {
    opening: PhaseGrade;
    tactics: PhaseGrade;
    strategy: PhaseGrade;
    endgame: PhaseGrade;
  };
  phaseAccuracy: {
    opening: number | null;
    middlegame: number | null;
    endgame: number | null;
  };
}

export interface OpeningDeviationInfo {
  ply: number;
  moveNumber: number;
  color: SideColor;
  playedSan: string;
  bookMoves: BookMoveOption[];
  openingName: string;
  eco: string;
  evalLoss: number;
}

export interface GameReviewResult {
  analyzedAt: number;
  engineLabel: string;
  depthPreset: AnalysisDepthPreset;
  moves: AnalyzedMove[];
  white: SideReviewStats;
  black: SideReviewStats;
  openingName: string;
  eco: string;
  firstDeviation?: OpeningDeviationInfo;
  turningPointPlies: number[];
}

export type AnalysisDepthPreset = 'fast' | 'balanced' | 'deep';

export interface GameHeaders {
  event?: string;
  site?: string;
  date?: string;
  round?: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: string;
  timeControl?: string;
  eco?: string;
  opening?: string;
  termination?: string;
}

export interface ChessGameRecord {
  id: string;
  collection: GameCollection;
  createdAt: number;
  pgn: string;
  headers: GameHeaders;
  startingFen: string;
  plies: ParsedPly[];
  userSide?: SideColor | 'both'; // override or detected side
  review?: GameReviewResult;
  notes?: string;
}

export interface AiCoachConfig {
  apiKey: string;
  model: string;
}

export interface AiCacheEntry {
  key: string;
  gameId: string;
  text: string;
  model: string;
  createdAt: number;
}

export interface UserProfile {
  usernames: string[]; // Case-insensitive aliases e.g. ["mikemerson"]
  defaultDepth: AnalysisDepthPreset;
  enableLichessExplorer: boolean;
  soundEnabled: boolean;
  boardTheme: 'classic-green' | 'sage-paper' | 'walnut' | 'slate';
  showStartupGreeting?: boolean;
  aiCoach?: AiCoachConfig;
}

export interface DrillSequenceStep {
  plyOffset: number; // 0 = user's 1st move, 1 = opponent reply, 2 = user's 2nd move, ...
  uci: string;
  san: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  isUserMove: boolean;
}

export interface StartupBlunderBrief {
  topItems: CrossGameDrillItem[];
  dueCount: number;
  recurringMotif?: {
    motif: MistakeMotif;
    label: string;
    count: number;
    advice: string;
  };
}

export interface MistakeDrillRecord {
  /** Composite key: `${gameId}:${ply}` */
  id: string;
  gameId: string;
  ply: number;
  attempts: number;
  solvedStreak: number;
  lastReviewedAt: number;
  nextDueAt: number;
  mastered: boolean;
}

export interface CrossGameDrillItem {
  id: string;
  gameId: string;
  gameTitle: string;
  whiteName: string;
  blackName: string;
  whiteElo?: number;
  blackElo?: number;
  date: string;
  opening: string;
  userSide: SideColor;
  move: AnalyzedMove;
  prevMove?: { from: string; to: string };
  motifLabels: string[];
  drillRecord?: MistakeDrillRecord;
}

export interface CrossGameDrillSession {
  title: string;
  subtitle: string;
  motifFilter?: MistakeMotif;
  items: CrossGameDrillItem[];
}

export interface ThemePatternStat {
  motif: MistakeMotif;
  label: string;
  count: number;
  percentage: number;
  totalWinProbLost: number;
  dueCount: number;
  masteredCount: number;
  advice: string;
  exampleLinks: { gameId: string; gameTitle: string; ply: number; san: string }[];
}

export type SkillDimensionId =
  | 'opening'
  | 'tactics'
  | 'strategy'
  | 'endgame'
  | 'time-mgmt'
  | 'conversion';

export interface SkillDimensionStat {
  id: SkillDimensionId;
  label: string;
  score: number | null; // 0..100 or null when insufficient data
  detail: string;
  isWeakness: boolean;
}

export type OpeningColorBucket = 'white' | 'black-e4' | 'black-d4' | 'black-other';

export interface OpeningDiagnosticStat {
  opening: string;
  eco: string;
  bucket: OpeningColorBucket;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number; // 0..100 (wins / games * 100)
  avgAccuracy: number;
  earlyDeviations: number;
  earlyCollapseLosses: number;
  jumpTarget?: {
    gameId: string;
    ply: number;
    label: string;
  };
}

export interface ImprovementSummary {
  totalReviewedGames: number;
  avgAccuracy: number;
  accuracyDelta: number | null; // Recent half vs earlier half
  avgEstimatedRating: number;
  ratingDelta: number | null;
  blundersPerGame: number;
  mistakesPerGame: number;
  drillStats: {
    totalMistakes: number;
    dueCount: number;
    masteredCount: number;
  };
  phaseAverages: {
    opening: number | null;
    middlegame: number | null;
    endgame: number | null;
  };
  skillProfile: SkillDimensionStat[];
  openingDiagnostics: OpeningDiagnosticStat[];
  timeline: {
    gameId: string;
    label: string;
    date: string;
    accuracy: number;
    estimatedRating: number;
    blunders: number;
    mistakes: number;
    result: 'win' | 'loss' | 'draw' | 'unknown';
    opening: string;
    userSide: SideColor;
  }[];
  commonMistakes: ThemePatternStat[];
  actionPlan: string[];
}
