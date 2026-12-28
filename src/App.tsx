import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Download,
  Gamepad2,
  Lightbulb,
  List,
  Loader2,
  MessageCircleQuestion,
  Pause,
  Play,
  PlusSquare,
  RotateCcw,
  Settings,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Trophy,
  User,
  X,
} from 'lucide-react';
import type {
  AnalyzedMove,
  ChessGameRecord,
  CrossGameDrillSession,
  GameCollection,
  MistakeDrillRecord,
  MistakeMotif,
  MoveClassification,
  SideColor,
  StartupBlunderBrief,
  UserProfile,
} from './types/chess';
import {
  applyUciMove,
  detectUserSideFromHeaders,
  formatClock,
  formatSpentTime,
  parsePgnDocuments,
  parseTimeControl,
} from './engine/pgnParser';
import { analyzeFullGame, formatEvalLabel } from './engine/analyzer';
import { runLiveAnalysis, stopLiveAnalysis, type EvalTaskResult } from './engine/stockfishPool';
import { lookupOfflineBook } from './engine/openingBook';
import {
  DEFAULT_PROFILE,
  deleteGame,
  getCachedAiText,
  loadAllDrillProgress,
  loadAllGames,
  loadProfile,
  saveDrillRecord,
  saveGame,
  saveGamesBatch,
  saveProfile,
} from './storage/db';
import {
  askCoachQuestion,
  explainMoveWithCoach,
  getMoveAiCacheKey,
  isAiCoachReady,
  type CoachChatMessage,
} from './services/aiCoach';
import {
  syncRecentGamesFromPlatform,
  type SyncGamesResult,
  type SyncPlatform,
} from './services/gameSync';
import {
  MOTIF_META,
  buildCrossGameDrillQueue,
  buildDrillSequence,
  computeNextDrillRecord,
  getDrillItemId,
  getStartupBlunderBrief,
} from './analytics/improvement';
import { SAMPLE_MY_GAME_PGN, SAMPLE_STUDY_PGN } from './data/sampleGames';
import { MASTER_EXAMPLES_BY_MOTIF } from './data/masterExamples';
import { playChessSound } from './utils/sounds';
import { CLASSIFICATION_MAP } from './utils/classificationMeta';
import { ChessBoard, type BoardArrow } from './components/ChessBoard';
import { EvalBar } from './components/EvalBar';
import { ClassificationBadge } from './components/ClassificationBadge';
import { FigurineSan } from './components/ChessPieces';
import { TurningPointCard } from './components/TurningPointCard';
import { RetryMistakesPanel, type DrillFeedback } from './components/RetryMistakesPanel';
import { OpeningsPanel } from './components/OpeningsPanel';
import { AskCoachChat } from './components/AskCoachChat';
import {
  FreePlayPanel,
  buildFreePlayPgn,
  createInitialFreePlayState,
  getFreePlayActiveFen,
  getFreePlayLastMove,
  type FreePlayState,
} from './components/FreePlayPanel';
import { LibraryView } from './components/LibraryView';
import { useOpeningDrill } from './hooks/useOpeningDrill';

// Lazy-load heavier secondary views & modal dialogs to keep initial mobile bundle lean
const GameScorecard = lazy(() =>
  import('./components/GameScorecard').then((m) => ({ default: m.GameScorecard })),
);
const ImprovementView = lazy(() =>
  import('./components/ImprovementView').then((m) => ({ default: m.ImprovementView })),
);
const UploadPgnDialog = lazy(() =>
  import('./components/UploadPgnDialog').then((m) => ({ default: m.UploadPgnDialog })),
);
const SettingsDialog = lazy(() =>
  import('./components/SettingsDialog').then((m) => ({ default: m.SettingsDialog })),
);
const StartupBlunderDialog = lazy(() =>
  import('./components/StartupBlunderDialog').then((m) => ({ default: m.StartupBlunderDialog })),
);

type TopNavTab = 'analysis' | 'free-play' | 'my-games' | 'study-pgns' | 'improvement';
type WorkspaceSubTab = 'moves' | 'turning-points' | 'retry' | 'openings' | 'info';
type TurningPointFilter = 'all' | 'positive' | 'negative' | 'variation';

interface ExploreState {
  basePly: number;
  fens: string[];
  sans: string[];
  ucis: string[];
  index: number; // 0 = base position, 1..N = explored moves
}

export function App() {
  const [games, setGames] = useState<ChessGameRecord[]>([]);
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [activeGameId, setActiveGameId] = useState<string | null>(null);
  const [topTab, setTopTab] = useState<TopNavTab>('analysis');
  const [sidebarMode, setSidebarMode] = useState<'workspace' | 'scorecard'>('workspace');
  const [subTab, setSubTab] = useState<WorkspaceSubTab>('moves');

  const [currentPly, setCurrentPly] = useState(0);
  const [boardOrientation, setBoardOrientation] = useState<SideColor>('white');
  const [isPlaying, setIsPlaying] = useState(false);

  // Free variation exploration on main board
  const [explore, setExplore] = useState<ExploreState | null>(null);

  // Dedicated Free Play board state (with optional move recording)
  const [freePlay, setFreePlay] = useState<FreePlayState>(() => createInitialFreePlayState());
  const isFreePlayMode = topTab === 'free-play';

  // Live Stockfish Analysis toggle
  const [liveAnalysisOn, setLiveAnalysisOn] = useState(false);
  const [liveEval, setLiveEval] = useState<EvalTaskResult | null>(null);
  const [liveAnalyzing, setLiveAnalyzing] = useState(false);

  // Full Game Review progress
  const [reviewing, setReviewing] = useState(false);
  const [reviewProgress, setReviewProgress] = useState({ stage: '', percent: 0 });
  const reviewAbortRef = useRef<AbortController | null>(null);

  // Turning Points filter
  const [tpFilter, setTpFilter] = useState<TurningPointFilter>('all');
  const [tpSideOnly, setTpSideOnly] = useState(false);

  // Retry Mistakes & Cross-Game Mistake Trainer state
  const [drillProgress, setDrillProgress] = useState<Record<string, MistakeDrillRecord>>({});
  const [crossGameDrill, setCrossGameDrill] = useState<CrossGameDrillSession | null>(null);
  const [crossGameReturnTab, setCrossGameReturnTab] = useState<'improvement' | 'analysis'>('improvement');
  const [drillIdx, setDrillIdx] = useState(0);
  const [drillSolved, setDrillSolved] = useState<Set<string>>(new Set());
  const [drillFeedback, setDrillFeedback] = useState<DrillFeedback>({ status: 'idle', message: '' });
  const [drillHint, setDrillHint] = useState(false);
  const [drillHadMiss, setDrillHadMiss] = useState(false);
  const [drillPreviewFen, setDrillPreviewFen] = useState<string | null>(null);
  const [drillLastMove, setDrillLastMove] = useState<{ from: string; to: string } | null>(null);
  const [drillStepIdx, setDrillStepIdx] = useState(0);
  const [drillPlayedSans, setDrillPlayedSans] = useState<string[]>([]);

  // Startup Blunder Warmup Greeting
  const [startupGreetingOpen, setStartupGreetingOpen] = useState(false);
  const [startupBrief, setStartupBrief] = useState<StartupBlunderBrief | null>(null);
  const startupGreetingCheckedRef = useRef(false);

  // Optional BYOK AI Move Explanation state (auto-enabled when Google AI key is saved)
  const [moveAiText, setMoveAiText] = useState<string | null>(null);
  const [moveAiLoading, setMoveAiLoading] = useState(false);
  const [moveAiError, setMoveAiError] = useState<string | null>(null);

  // Interactive "Ask Coach Why" multi-turn chat (grounded in FEN + Stockfish)
  const [coachChatOpen, setCoachChatOpen] = useState(false);
  const [coachChatMessages, setCoachChatMessages] = useState<CoachChatMessage[]>([]);
  const [coachChatLoading, setCoachChatLoading] = useState(false);
  const [coachChatError, setCoachChatError] = useState<string | null>(null);

  // Dialogs & Mobile Sheet
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadDefaultCollection, setUploadDefaultCollection] = useState<GameCollection>('my-games');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const activeMoveRowRef = useRef<HTMLDivElement | null>(null);

  // Hydrate IndexedDB (and seed starter samples only if completely empty)
  const reloadFromDb = useCallback(async () => {
    const [loadedProfile, loadedGames, loadedDrill] = await Promise.all([
      loadProfile(),
      loadAllGames(),
      loadAllDrillProgress(),
    ]);
    setProfile(loadedProfile);
    setDrillProgress(loadedDrill);

    if (loadedGames.length === 0) {
      const sampleMine = parsePgnDocuments(SAMPLE_MY_GAME_PGN, 'my-games', ['mikemerson']);
      if (sampleMine[0]) sampleMine[0].userSide = 'black';
      const sampleStudy = parsePgnDocuments(SAMPLE_STUDY_PGN, 'study-pgns', []);
      const seeded = [...sampleMine, ...sampleStudy];
      await saveGamesBatch(seeded);
      setGames(seeded);
      if (seeded[0]) {
        setActiveGameId(seeded[0].id);
        setBoardOrientation(seeded[0].userSide === 'black' ? 'black' : 'white');
      }
      return;
    }

    setGames(loadedGames);
    setActiveGameId((prev) => {
      if (prev && loadedGames.some((g) => g.id === prev)) return prev;
      const first = loadedGames[0];
      if (first) {
        setBoardOrientation(first.userSide === 'black' ? 'black' : 'white');
        return first.id;
      }
      return null;
    });

    if (!startupGreetingCheckedRef.current) {
      startupGreetingCheckedRef.current = true;
      if (loadedProfile.showStartupGreeting !== false) {
        const brief = getStartupBlunderBrief(loadedGames, loadedDrill);
        if (brief) {
          setStartupBrief(brief);
          setStartupGreetingOpen(true);
        }
      }
    }
  }, []);

  useEffect(() => {
    reloadFromDb();
  }, [reloadFromDb]);

  const activeGame = useMemo(
    () => games.find((g) => g.id === activeGameId) || null,
    [games, activeGameId],
  );

  // Opening Line Memory Drill (Study PGNs & First Book Deviations)
  const {
    openingDrill,
    openingDrillHintSquare,
    startLineDrill,
    startDeviationDrill,
    stopOpeningDrill,
    requestOpeningDrillHint,
    revealOpeningDrillMove,
    handleOpeningDrillMove,
  } = useOpeningDrill({
    activeGame,
    soundEnabled: profile.soundEnabled,
    onOrientBoard: setBoardOrientation,
  });

  const isOpeningDrillMode =
    topTab === 'analysis' && sidebarMode === 'workspace' && Boolean(openingDrill);

  // Sync board ply to the last reached study move when exiting Interactive Study
  const handleExitOpeningDrill = useCallback(() => {
    if (openingDrill && openingDrill.mode === 'line' && activeGame) {
      const reachedPly = Math.max(0, Math.min(activeGame.plies.length, openingDrill.stepIndex));
      setCurrentPly(reachedPly);
    }
    stopOpeningDrill();
  }, [openingDrill, activeGame, stopOpeningDrill]);

  // Sync drill mistakes list for active game
  const drillMistakes = useMemo<AnalyzedMove[]>(() => {
    if (!activeGame?.review) return [];
    const targetSide =
      activeGame.collection === 'my-games' &&
      (activeGame.userSide === 'white' || activeGame.userSide === 'black')
        ? activeGame.userSide
        : null;
    return activeGame.review.moves.filter(
      (m) =>
        (!targetSide || m.color === targetSide) &&
        (m.classification === 'blunder' ||
          m.classification === 'mistake' ||
          m.classification === 'miss'),
    );
  }, [activeGame]);

  const isCrossGameDrill = Boolean(crossGameDrill && crossGameDrill.items.length > 0);
  const drillTotalCount = isCrossGameDrill ? crossGameDrill!.items.length : drillMistakes.length;

  const isDrillMode =
    topTab === 'analysis' &&
    sidebarMode === 'workspace' &&
    subTab === 'retry' &&
    drillTotalCount > 0;

  const currentCrossGameItem =
    isDrillMode && isCrossGameDrill
      ? crossGameDrill!.items[Math.min(drillIdx, crossGameDrill!.items.length - 1)] || null
      : null;

  const currentDrillMove = isDrillMode
    ? currentCrossGameItem
      ? currentCrossGameItem.move
      : drillMistakes[Math.min(drillIdx, drillMistakes.length - 1)] || null
    : null;

  const currentDrillGameId = currentCrossGameItem ? currentCrossGameItem.gameId : activeGame?.id || null;

  // Multi-move redo sequence for the active drill puzzle
  const currentDrillSequence = useMemo(
    () => (currentDrillMove ? buildDrillSequence(currentDrillMove) : { steps: [], totalUserMoves: 0 }),
    [currentDrillMove],
  );

  const currentExpectedDrillStep =
    currentDrillSequence.steps[drillStepIdx] || currentDrillSequence.steps[0] || null;

  // Auto-play opponent's best reply during multi-move Redo
  useEffect(() => {
    if (!isDrillMode || drillFeedback.status !== 'waiting-opponent') return;
    const oppStep = currentDrillSequence.steps[drillStepIdx];
    if (!oppStep || oppStep.isUserMove) return;

    const timer = setTimeout(() => {
      if (profile.soundEnabled) {
        playChessSound(
          oppStep.san.includes('+') || oppStep.san.includes('#')
            ? 'check'
            : oppStep.san.includes('x')
              ? 'capture'
              : 'move',
        );
      }
      setDrillPreviewFen(oppStep.fenAfter);
      setDrillLastMove({ from: oppStep.from, to: oppStep.to });
      setDrillStepIdx((prev) => prev + 1);
      setDrillPlayedSans((prev) => [...prev, oppStep.san]);
      setDrillHint(false);
      setDrillFeedback({ status: 'idle', message: '' });
    }, 450);

    return () => clearTimeout(timer);
  }, [isDrillMode, drillFeedback.status, drillStepIdx, currentDrillSequence, profile.soundEnabled]);

  // Determine active FEN displayed on the main board
  const activePlyData = useMemo(() => {
    if (!activeGame || currentPly <= 0) return null;
    return activeGame.plies[currentPly - 1] || null;
  }, [activeGame, currentPly]);

  const activeAnalyzedMove = useMemo(() => {
    if (!activeGame?.review || currentPly <= 0) return null;
    return activeGame.review.moves[currentPly - 1] || null;
  }, [activeGame, currentPly]);

  const aiCoachReady = isAiCoachReady(profile);

  // Hydrate cached AI explanation for the current move without making network calls
  useEffect(() => {
    let cancelled = false;
    setMoveAiText(null);
    setMoveAiLoading(false);
    setMoveAiError(null);
    if (!aiCoachReady || !activeGame || !activeAnalyzedMove) return;

    getCachedAiText(getMoveAiCacheKey(activeGame.id, activeAnalyzedMove.ply))
      .then((entry) => {
        if (!cancelled && entry?.text) setMoveAiText(entry.text);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [aiCoachReady, activeGame?.id, activeAnalyzedMove?.ply]);

  const handleExplainActiveMove = useCallback(async () => {
    if (!activeGame || !activeAnalyzedMove || !aiCoachReady) return;
    const targetGameId = activeGame.id;
    const targetPly = activeAnalyzedMove.ply;
    setMoveAiLoading(true);
    setMoveAiError(null);
    setCoachChatLoading(true);
    setCoachChatError(null);
    try {
      const text = await explainMoveWithCoach(activeGame, activeAnalyzedMove, profile.aiCoach);
      if (activeGameId === targetGameId && currentPly === targetPly) {
        setMoveAiText(text);
        setCoachChatMessages((prev) => [
          ...prev,
          {
            id: `u-exp-${Date.now()}`,
            role: 'user',
            text: `Explain ${activeAnalyzedMove.moveNumber}${activeAnalyzedMove.color === 'white' ? '.' : '...'} ${activeAnalyzedMove.san}`,
          },
          {
            id: `m-exp-${Date.now()}`,
            role: 'model',
            text,
          },
        ]);
      }
    } catch (err: any) {
      if (activeGameId === targetGameId && currentPly === targetPly) {
        const msg = err?.message || 'AI Coach explanation failed.';
        setMoveAiError(msg);
        setCoachChatError(msg);
      }
    } finally {
      setMoveAiLoading(false);
      setCoachChatLoading(false);
    }
  }, [activeGame, activeAnalyzedMove, profile.aiCoach, activeGameId, currentPly]);

  // Reset Ask Coach chat when switching games or stepping to a new game ply
  // (intentionally preserves chat while exploring candidate moves from the same ply)
  useEffect(() => {
    setCoachChatMessages([]);
    setCoachChatError(null);
    setCoachChatLoading(false);
  }, [activeGame?.id, currentPly]);

  const handleAskCoach = useCallback(
    async (question: string) => {
      if (!activeGame) return;
      const trimmed = question.trim();
      if (!trimmed) return;

      const userMsg: CoachChatMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: trimmed,
      };
      const priorHistory = coachChatMessages;
      setCoachChatMessages((prev) => [...prev, userMsg]);
      setCoachChatLoading(true);
      setCoachChatError(null);

      try {
        const baseFen = openingDrill
          ? openingDrill.fen
          : activePlyData?.fenAfter || activeGame.startingFen;
        const exploreSans =
          explore && explore.index > 0 ? explore.sans.slice(0, explore.index) : undefined;
        const exploreFen =
          explore && explore.index > 0 ? explore.fens[explore.index] : undefined;

        const { text, engineNote } = await askCoachQuestion({
          game: activeGame,
          activeMove: openingDrill ? null : activeAnalyzedMove,
          baseFen,
          exploreSans,
          exploreFen,
          liveEval,
          history: priorHistory,
          question: trimmed,
          config: profile.aiCoach,
        });

        const modelMsg: CoachChatMessage = {
          id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'model',
          text,
          engineNote,
        };
        setCoachChatMessages((prev) => [...prev, modelMsg]);
      } catch (err: any) {
        setCoachChatError(err?.message || 'AI Coach could not answer right now.');
      } finally {
        setCoachChatLoading(false);
      }
    },
    [activeGame, activePlyData, activeAnalyzedMove, openingDrill, explore, liveEval, coachChatMessages, profile.aiCoach],
  );

  const displayedFen = useMemo(() => {
    if (isFreePlayMode) {
      return getFreePlayActiveFen(freePlay);
    }
    if (isOpeningDrillMode && openingDrill) {
      return openingDrill.fen;
    }
    if (isDrillMode && currentDrillMove) {
      return drillPreviewFen || currentDrillMove.fenBefore;
    }
    if (!activeGame) return 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    if (explore) {
      return explore.fens[explore.index];
    }
    if (currentPly <= 0) return activeGame.startingFen;
    return activeGame.plies[currentPly - 1]?.fenAfter || activeGame.startingFen;
  }, [isFreePlayMode, freePlay, activeGame, isOpeningDrillMode, openingDrill, isDrillMode, currentDrillMove, drillPreviewFen, explore, currentPly]);

  // Trigger live Stockfish analysis when toggled ON (never during Drill quiz before answer!)
  useEffect(() => {
    if (!liveAnalysisOn || (!activeGame && !isFreePlayMode) || isDrillMode || isOpeningDrillMode) {
      stopLiveAnalysis();
      setLiveAnalyzing(false);
      return;
    }
    let cancelled = false;
    setLiveAnalyzing(true);
    runLiveAnalysis(displayedFen, 16, 3, (res) => {
      if (!cancelled) setLiveEval(res);
    })
      .then(() => {
        if (!cancelled) setLiveAnalyzing(false);
      })
      .catch(() => {
        if (!cancelled) setLiveAnalyzing(false);
      });

    return () => {
      cancelled = true;
      stopLiveAnalysis();
    };
  }, [liveAnalysisOn, displayedFen, activeGame, isDrillMode, isOpeningDrillMode]);

  // Auto-play timer
  useEffect(() => {
    if (!isPlaying || !activeGame) return;
    if (currentPly >= activeGame.plies.length) {
      setIsPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      setExplore(null);
      setCurrentPly((p) => {
        const next = Math.min(activeGame.plies.length, p + 1);
        const plyObj = activeGame.plies[next - 1];
        if (profile.soundEnabled && plyObj) {
          playChessSound(plyObj.isCheck ? 'check' : plyObj.isCapture ? 'capture' : 'move');
        }
        return next;
      });
    }, 850);
    return () => clearTimeout(timer);
  }, [isPlaying, currentPly, activeGame, profile.soundEnabled]);

  // Scroll active move into view inside the move list
  useEffect(() => {
    activeMoveRowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [currentPly]);

  // Navigation helper
  const goToPly = useCallback(
    (ply: number, silent = false) => {
      if (!activeGame) return;
      const clamped = Math.max(0, Math.min(activeGame.plies.length, ply));
      setExplore(null);
      setIsPlaying(false);
      setCurrentPly(clamped);
      if (!silent && profile.soundEnabled && clamped > 0) {
        const mv = activeGame.plies[clamped - 1];
        if (mv) playChessSound(mv.isCheck ? 'check' : mv.isCapture ? 'capture' : 'move');
      }
    },
    [activeGame, profile.soundEnabled],
  );

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape' && mobileSheetOpen) {
        setMobileSheetOpen(false);
        return;
      }
      if (uploadOpen || settingsOpen || topTab !== 'analysis') return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (explore) {
          if (explore.index > 0) {
            setExplore({ ...explore, index: explore.index - 1 });
          } else {
            setExplore(null);
          }
        } else {
          goToPly(currentPly - 1);
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (explore && explore.index < explore.fens.length - 1) {
          setExplore({ ...explore, index: explore.index + 1 });
        } else if (!explore) {
          goToPly(currentPly + 1);
        }
      } else if (e.key === 'Home') {
        e.preventDefault();
        goToPly(0, true);
      } else if (e.key === 'End' && activeGame) {
        e.preventDefault();
        goToPly(activeGame.plies.length, true);
      } else if (e.key === 'f' || e.key === 'F') {
        setBoardOrientation((o) => (o === 'white' ? 'black' : 'white'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentPly, explore, activeGame, goToPly, uploadOpen, settingsOpen, mobileSheetOpen, topTab]);

  // Select a game from Library or Improvement view
  const handleSelectGame = useCallback(
    (game: ChessGameRecord, startPly = 0) => {
      reviewAbortRef.current?.abort();
      setReviewing(false);
      setActiveGameId(game.id);
      setTopTab('analysis');
      setSidebarMode('workspace');
      setSubTab('moves');
      setMobileSheetOpen(false);
      setExplore(null);
      setIsPlaying(false);
      setCurrentPly(startPly);
      setLiveEval(null);
      setCrossGameDrill(null);
      setDrillIdx(0);
      setDrillSolved(new Set());
      setDrillFeedback({ status: 'idle', message: '' });
      setDrillHint(false);
      setDrillHadMiss(false);
      setDrillPreviewFen(null);
      setDrillLastMove(null);
      setDrillStepIdx(0);
      setDrillPlayedSans([]);
      setBoardOrientation(game.userSide === 'black' ? 'black' : 'white');
    },
    [],
  );

  // Persist spaced-repetition drill mastery for personal games
  const persistDrillOutcome = useCallback(
    (gameId: string, ply: number, outcome: 'clean-solve' | 'assisted-solve' | 'revealed') => {
      const sourceGame = games.find((g) => g.id === gameId);
      if (sourceGame && sourceGame.collection !== 'my-games') return;
      const key = getDrillItemId(gameId, ply);
      setDrillProgress((prev) => {
        const nextRec = computeNextDrillRecord(gameId, ply, prev[key], outcome);
        saveDrillRecord(nextRec).catch((err) => console.error('Failed to save drill record:', err));
        return { ...prev, [key]: nextRec };
      });
    },
    [games],
  );

  const selectDrillIndex = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(Math.max(0, drillTotalCount - 1), idx));
      setDrillIdx(clamped);
      setDrillFeedback({ status: 'idle', message: '' });
      setDrillHint(false);
      setDrillHadMiss(false);
      setDrillPreviewFen(null);
      setDrillLastMove(null);
      setDrillStepIdx(0);
      setDrillPlayedSans([]);
      setMobileSheetOpen(false);
      if (crossGameDrill && crossGameDrill.items[clamped]) {
        setBoardOrientation(crossGameDrill.items[clamped].move.color);
      }
    },
    [drillTotalCount, crossGameDrill],
  );

  const revealCurrentDrillAnswer = useCallback(() => {
    if (!currentDrillMove || !currentDrillGameId) return;
    const step = currentExpectedDrillStep;
    if (step) {
      setDrillPreviewFen(step.fenAfter);
      setDrillLastMove({ from: step.from, to: step.to });
    } else {
      const applied = applyUciMove(currentDrillMove.fenBefore, currentDrillMove.bestMoveUci);
      if (applied) {
        setDrillPreviewFen(applied.fen);
        setDrillLastMove({ from: applied.from, to: applied.to });
      }
    }
    setDrillHint(false);
    const revealedSan = step?.san || currentDrillMove.bestMoveSan;
    setDrillFeedback({
      status: 'revealed',
      message:
        drillStepIdx > 0
          ? `${revealedSan} was Stockfish's best follow-up. ${currentDrillMove.commentary}`
          : `${revealedSan} was Stockfish's best move. ${currentDrillMove.commentary}`,
    });
    persistDrillOutcome(currentDrillGameId, currentDrillMove.ply, 'revealed');
  }, [currentDrillMove, currentDrillGameId, currentExpectedDrillStep, drillStepIdx, persistDrillOutcome]);

  const launchCrossGameSession = useCallback(
    (session: CrossGameDrillSession, returnTab: 'improvement' | 'analysis' = 'improvement') => {
      if (session.items.length === 0) return;
      setCrossGameReturnTab(returnTab);
      setCrossGameDrill(session);
    setTopTab('analysis');
    setSidebarMode('workspace');
    setSubTab('retry');
    setMobileSheetOpen(false);
    setExplore(null);
    setIsPlaying(false);
    setDrillIdx(0);
    setDrillSolved(new Set());
    setDrillFeedback({ status: 'idle', message: '' });
    setDrillHint(false);
    setDrillHadMiss(false);
    setDrillPreviewFen(null);
    setDrillLastMove(null);
    setDrillStepIdx(0);
    setDrillPlayedSans([]);
    setBoardOrientation(session.items[0].move.color);
  }, []);

  const handleStartDailyFix = useCallback(() => {
    const items = buildCrossGameDrillQueue(games, drillProgress, { limit: 5 });
    if (items.length === 0) return;
    launchCrossGameSession({
      title: '5-Min Daily Fix',
      subtitle: `${items.length} highest-impact mistake${items.length === 1 ? '' : 's'} from My Games`,
      items,
    });
  }, [games, drillProgress, launchCrossGameSession]);

  const handleDrillMotif = useCallback(
    (motif: MistakeMotif) => {
      const items = buildCrossGameDrillQueue(games, drillProgress, { motif, limit: 8 });
      if (items.length === 0) return;
      launchCrossGameSession({
        title: `Drill: ${MOTIF_META[motif].label}`,
        subtitle: `${items.length} position${items.length === 1 ? '' : 's'} across your reviewed games`,
        motifFilter: motif,
        items,
      });
    },
    [games, drillProgress, launchCrossGameSession],
  );

  const handleExitCrossGameDrill = useCallback(() => {
    setCrossGameDrill(null);
    setSubTab('moves');
    setTopTab(crossGameReturnTab);
    setMobileSheetOpen(false);
  }, [crossGameReturnTab]);

  // Import newly uploaded PGN games
  const handleImportGames = async (imported: ChessGameRecord[]) => {
    await saveGamesBatch(imported);
    setGames((prev) => [...imported, ...prev]);
    if (imported[0]) {
      handleSelectGame(imported[0], 0);
    }
  };

  // Sync recent games from Chess.com or Lichess (auto-deduped & remembers username)
  const handleSyncPlatformGames = useCallback(
    async (
      platform: SyncPlatform,
      username: string,
      limit: number,
    ): Promise<SyncGamesResult> => {
      const res = await syncRecentGamesFromPlatform(
        platform,
        username,
        games,
        profile.usernames,
        limit,
      );

      // Remember synced username in profile if not already listed
      const cleanUser = username.trim();
      if (
        cleanUser &&
        !profile.usernames.some((u) => u.toLowerCase() === cleanUser.toLowerCase())
      ) {
        const updatedProfile: UserProfile = {
          ...profile,
          usernames: [cleanUser, ...profile.usernames],
        };
        setProfile(updatedProfile);
        saveProfile(updatedProfile).catch((err) =>
          console.error('Failed to save synced username:', err),
        );
      }

      if (res.newGames.length > 0) {
        await saveGamesBatch(res.newGames);
        setGames((prev) => [...res.newGames, ...prev]);
      }
      return res;
    },
    [games, profile],
  );

  // Load a Master Game PGN into Study PGNs (deduped) and jump to the focus ply
  const handleOpenMasterGamePgn = useCallback(
    async (pgn: string, focusPly = 0, preferredSide?: SideColor) => {
      const parsed = parsePgnDocuments(pgn, 'study-pgns', []);
      const game = parsed[0];
      if (!game) return;

      const existing = games.find(
        (g) =>
          g.collection === 'study-pgns' &&
          g.headers.white === game.headers.white &&
          g.headers.black === game.headers.black &&
          g.headers.date === game.headers.date,
      );

      let target = existing;
      if (!target) {
        if (preferredSide) game.userSide = preferredSide;
        await saveGame(game);
        setGames((prev) => [game, ...prev]);
        target = game;
      }

      const clampedPly = Math.max(0, Math.min(target.plies.length, focusPly));
      handleSelectGame(target, clampedPly);
      if (preferredSide) {
        setBoardOrientation(preferredSide);
      }
    },
    [games, handleSelectGame],
  );

  const handleStudyMasterMotif = useCallback(
    (motif: MistakeMotif) => {
      const example = MASTER_EXAMPLES_BY_MOTIF[motif];
      if (!example) return;
      handleOpenMasterGamePgn(example.pgn, example.focusPly, example.sideToStudy);
    },
    [handleOpenMasterGamePgn],
  );

  // Delete game
  const handleDeleteGame = async (id: string) => {
    await deleteGame(id);
    setDrillProgress((prev) => {
      const next: Record<string, MistakeDrillRecord> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (v.gameId !== id) next[k] = v;
      }
      return next;
    });
    setGames((prev) => {
      const remaining = prev.filter((g) => g.id !== id);
      if (activeGameId === id) {
        setActiveGameId(remaining[0]?.id || null);
        setCurrentPly(0);
      }
      return remaining;
    });
  };

  // Save profile
  const handleSaveProfile = async (next: UserProfile) => {
    await saveProfile(next);
    setProfile(next);
    // Re-detect user side on my-games if usernames updated
    if (activeGame && activeGame.collection === 'my-games') {
      const detected = detectUserSideFromHeaders(activeGame.headers, next.usernames);
      if (detected && detected !== activeGame.userSide) {
        const updated = { ...activeGame, userSide: detected };
        await saveGame(updated);
        setGames((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
        setBoardOrientation(detected);
      }
    }
  };

  // Run full Stockfish 19 Lite Game Review!
  const handleRunGameReview = async (forceRerun = false) => {
    if (!activeGame) return;
    if (activeGame.review && !forceRerun) {
      setSidebarMode('scorecard');
      setMobileSheetOpen(false);
      return;
    }

    reviewAbortRef.current?.abort();
    const controller = new AbortController();
    reviewAbortRef.current = controller;
    setReviewing(true);
    setReviewProgress({ stage: 'Starting Stockfish 19 Lite workers...', percent: 2 });

    try {
      const result = await analyzeFullGame(activeGame, profile.defaultDepth, {
        signal: controller.signal,
        onProgress: (p) => setReviewProgress(p),
      });
      const updatedGame: ChessGameRecord = { ...activeGame, review: result };
      await saveGame(updatedGame);
      setGames((prev) => prev.map((g) => (g.id === updatedGame.id ? updatedGame : g)));
      setSidebarMode('scorecard');
      setMobileSheetOpen(false);
      setCrossGameDrill(null);
      setDrillIdx(0);
      setDrillSolved(new Set());
      setDrillFeedback({ status: 'idle', message: '' });
      setDrillHint(false);
      setDrillHadMiss(false);
      setDrillPreviewFen(null);
      setDrillLastMove(null);
      setDrillStepIdx(0);
      setDrillPlayedSans([]);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Review failed:', err);
      }
    } finally {
      setReviewing(false);
    }
  };

  // Free Play helpers
  const handleFreePlayToggleRecord = useCallback((record: boolean) => {
    setFreePlay((prev) => {
      const currentFen = getFreePlayActiveFen(prev);
      const currentLast = getFreePlayLastMove(prev);
      if (record) {
        return {
          ...prev,
          recordMoves: true,
          startingFen: currentFen,
          fens: [currentFen],
          sans: [],
          ucis: [],
          index: 0,
        };
      }
      return {
        ...prev,
        recordMoves: false,
        scratchStack: [{ fen: currentFen, lastMove: currentLast }],
      };
    });
  }, []);

  const handleFreePlayUndo = useCallback(() => {
    setFreePlay((prev) => {
      if (prev.recordMoves) {
        if (prev.index <= 0) return prev;
        return { ...prev, index: prev.index - 1 };
      }
      if (prev.scratchStack.length <= 1) return prev;
      return { ...prev, scratchStack: prev.scratchStack.slice(0, -1) };
    });
  }, []);

  const handleFreePlayReset = useCallback(() => {
    setFreePlay((prev) => createInitialFreePlayState(undefined, prev.recordMoves));
  }, []);

  const handleFreePlayLoadFromGame = useCallback(() => {
    if (!activeGame) return;
    const baseFen =
      explore && explore.index > 0
        ? explore.fens[explore.index]
        : currentPly > 0
          ? activeGame.plies[currentPly - 1]?.fenAfter || activeGame.startingFen
          : activeGame.startingFen;
    setFreePlay((prev) => createInitialFreePlayState(baseFen, prev.recordMoves));
  }, [activeGame, explore, currentPly]);

  const handleFreePlaySaveGame = useCallback(
    async (collection: GameCollection) => {
      if (!freePlay.recordMoves || freePlay.sans.length === 0) return;
      const pgn = buildFreePlayPgn(freePlay);
      const parsed = parsePgnDocuments(pgn, collection, profile.usernames);
      const game = parsed[0];
      if (!game) return;
      await saveGame(game);
      setGames((prev) => [game, ...prev]);
    },
    [freePlay, profile.usernames],
  );

  // Handle interactive moves played on the main board (Free Play, Opening Drill, Mistake Drill, OR Free Exploration)
  const handleBoardMove = (uci: string) => {
    // -1. Dedicated Free Play Board (with optional move recording)
    if (isFreePlayMode) {
      const currentFen = getFreePlayActiveFen(freePlay);
      const applied = applyUciMove(currentFen, uci);
      if (!applied) return;
      if (profile.soundEnabled) {
        playChessSound(
          applied.san.includes('+') || applied.san.includes('#')
            ? 'check'
            : applied.san.includes('x')
              ? 'capture'
              : 'move',
        );
      }
      setFreePlay((prev) => {
        if (prev.recordMoves) {
          const nextFens = [...prev.fens.slice(0, prev.index + 1), applied.fen];
          const nextSans = [...prev.sans.slice(0, prev.index), applied.san];
          const nextUcis = [...prev.ucis.slice(0, prev.index), uci];
          return {
            ...prev,
            fens: nextFens,
            sans: nextSans,
            ucis: nextUcis,
            index: nextFens.length - 1,
          };
        }
        return {
          ...prev,
          scratchStack: [
            ...prev.scratchStack,
            { fen: applied.fen, lastMove: { from: applied.from, to: applied.to } },
          ],
        };
      });
      return;
    }

    // 0. Opening Line / Book Deviation Memory Drill
    if (isOpeningDrillMode) {
      handleOpeningDrillMove(uci);
      return;
    }

    // 1. Retry Mistakes / Cross-Game Mistake Trainer Mode (Multi-Move Redo)
    if (isDrillMode && currentDrillMove && currentDrillGameId) {
      if (
        drillFeedback.status === 'solved' ||
        drillFeedback.status === 'revealed' ||
        drillFeedback.status === 'waiting-opponent'
      ) {
        return;
      }

      const activeFen = drillPreviewFen || currentDrillMove.fenBefore;
      const applied = applyUciMove(activeFen, uci);
      if (!applied) return;

      const bestLine = currentDrillMove.topLines[0];
      const secondLine = currentDrillMove.topLines[1];
      const expectedStep = currentDrillSequence.steps[drillStepIdx];
      const expectedUci = expectedStep?.uci || currentDrillMove.bestMoveUci;
      const isExpected = uci === expectedUci;
      const isMateNow = applied.san.endsWith('#');

      // On move 1, also accept a near-equal second-best move (within ~50cp of best)
      const isGoodAlt =
        drillStepIdx === 0 &&
        !isExpected &&
        Boolean(
          secondLine &&
            secondLine.pvUci[0] === uci &&
            bestLine &&
            Math.abs((bestLine.cp ?? 0) - (secondLine.cp ?? 0)) <= 50,
        );

      const completePuzzle = (message: string) => {
        if (profile.soundEnabled) playChessSound('success');
        const outcome = drillHadMiss || drillHint ? 'assisted-solve' : 'clean-solve';
        const key = getDrillItemId(currentDrillGameId, currentDrillMove.ply);
        setDrillPreviewFen(applied.fen);
        setDrillLastMove({ from: applied.from, to: applied.to });
        setDrillPlayedSans((prev) => [...prev, applied.san]);
        setDrillHint(false);
        setDrillSolved((prev) => new Set(prev).add(key));
        persistDrillOutcome(currentDrillGameId, currentDrillMove.ply, outcome);
        setDrillFeedback({
          status: 'solved',
          attemptedSan: applied.san,
          message,
        });
      };

      if (isGoodAlt) {
        completePuzzle(
          `${applied.san} is a strong alternative (Stockfish also liked ${currentDrillMove.bestMoveSan}).`,
        );
        return;
      }

      if (isExpected || isMateNow) {
        const hasMoreUserMoves =
          !isMateNow && drillStepIdx + 2 < currentDrillSequence.steps.length;

        if (hasMoreUserMoves) {
          if (profile.soundEnabled) {
            playChessSound(
              applied.san.includes('+') ? 'check' : applied.san.includes('x') ? 'capture' : 'move',
            );
          }
          setDrillPreviewFen(applied.fen);
          setDrillLastMove({ from: applied.from, to: applied.to });
          setDrillPlayedSans((prev) => [...prev, applied.san]);
          setDrillStepIdx(drillStepIdx + 1);
          setDrillHint(false);
          setDrillFeedback({
            status: 'waiting-opponent',
            attemptedSan: applied.san,
            message: `${applied.san} is spot on! Watch the reply and find the follow-up.`,
          });
        } else {
          const multiLabel =
            currentDrillSequence.totalUserMoves > 1
              ? `You nailed the full ${currentDrillSequence.totalUserMoves}-move sequence! `
              : `${applied.san} is Stockfish's #1 move! `;
          completePuzzle(`${multiLabel}${currentDrillMove.commentary}`);
        }
      } else {
        if (profile.soundEnabled) playChessSound('error');
        setDrillHadMiss(true);
        setDrillFeedback({
          status: 'try-again',
          attemptedSan: applied.san,
          message:
            drillStepIdx === 0 && uci === currentDrillMove.uci
              ? `That's the move you played in the game! Look for something stronger.`
              : drillStepIdx > 0
                ? `${applied.san} lets the advantage slip. Find the best follow-up or use a Hint.`
                : `${applied.san} doesn't solve the position's main problem. Try again or use a Hint.`,
        });
      }
      return;
    }

    if (!activeGame) return;

    // 2. Normal / Review mode -> Explore custom variation on the board
    const applied = applyUciMove(displayedFen, uci);
    if (!applied) return;
    if (profile.soundEnabled) {
      playChessSound(applied.san.includes('+') ? 'check' : applied.san.includes('x') ? 'capture' : 'move');
    }

    if (!explore) {
      setExplore({
        basePly: currentPly,
        fens: [displayedFen, applied.fen],
        sans: [applied.san],
        ucis: [uci],
        index: 1,
      });
    } else {
      const nextFens = [...explore.fens.slice(0, explore.index + 1), applied.fen];
      const nextSans = [...explore.sans.slice(0, explore.index), applied.san];
      const nextUcis = [...explore.ucis.slice(0, explore.index), uci];
      setExplore({
        ...explore,
        fens: nextFens,
        sans: nextSans,
        ucis: nextUcis,
        index: nextFens.length - 1,
      });
    }
  };

  // Preview a variation sequence (UCI moves) from a specific ply's starting position (fenBefore or fenAfter)
  const previewVariationFromFen = (basePly: number, startFen: string, uciMoves: string[]) => {
    const fens = [startFen];
    const sans: string[] = [];
    const ucis: string[] = [];
    let cur = startFen;
    for (const uci of uciMoves.slice(0, 8)) {
      const res = applyUciMove(cur, uci);
      if (!res) break;
      cur = res.fen;
      fens.push(res.fen);
      sans.push(res.san);
      ucis.push(uci);
    }
    if (sans.length === 0) return;
    setCurrentPly(basePly);
    setExplore({
      basePly,
      fens,
      sans,
      ucis,
      index: 1,
    });
    if (profile.soundEnabled) playChessSound('move');
  };

  // Compute arrows, badge, and lastMove for Main Board
  const { boardArrows, boardBadge, boardLastMove, boardHintSquare } = useMemo(() => {
    const arrows: BoardArrow[] = [];
    let badge: { square: string; classification: MoveClassification } | null = null;
    let lastMove: { from: string; to: string } | null = null;
    let hintSquare: string | null = null;

    if (isFreePlayMode) {
      lastMove = getFreePlayLastMove(freePlay);
      if (liveAnalysisOn && liveEval?.bestMoveUci && liveEval.bestMoveUci.length >= 4) {
        arrows.push({
          from: liveEval.bestMoveUci.slice(0, 2),
          to: liveEval.bestMoveUci.slice(2, 4),
          color: '#81b64c',
          opacity: 0.85,
        });
      }
      return { boardArrows: arrows, boardBadge: badge, boardLastMove: lastMove, boardHintSquare: hintSquare };
    }

    if (isOpeningDrillMode && openingDrill) {
      if (openingDrill.lastMove) {
        lastMove = openingDrill.lastMove;
      }
      if (openingDrillHintSquare) {
        hintSquare = openingDrillHintSquare;
      }
      if (openingDrill.revealArrow) {
        arrows.push({
          from: openingDrill.revealArrow.from,
          to: openingDrill.revealArrow.to,
          color: '#81b64c',
          opacity: 0.9,
        });
      }
      return { boardArrows: arrows, boardBadge: badge, boardLastMove: lastMove, boardHintSquare: hintSquare };
    }

    if (isDrillMode && currentDrillMove) {
      if (drillLastMove) {
        lastMove = drillLastMove;
      } else if (currentCrossGameItem?.prevMove) {
        lastMove = currentCrossGameItem.prevMove;
      } else if (!isCrossGameDrill && currentDrillMove.ply > 1 && activeGame) {
        const prev = activeGame.plies[currentDrillMove.ply - 2];
        if (prev) lastMove = { from: prev.from, to: prev.to };
      }
      const activeExpectedUci = currentExpectedDrillStep?.uci || currentDrillMove.bestMoveUci;
      if (drillHint && activeExpectedUci.length >= 2) {
        hintSquare = activeExpectedUci.slice(0, 2);
      }
      if (drillFeedback.status === 'solved' || drillFeedback.status === 'revealed') {
        if (activeExpectedUci.length >= 4) {
          arrows.push({
            from: activeExpectedUci.slice(0, 2),
            to: activeExpectedUci.slice(2, 4),
            color: '#81b64c',
            opacity: 0.9,
          });
        }
      }
      return { boardArrows: arrows, boardBadge: badge, boardLastMove: lastMove, boardHintSquare: hintSquare };
    }

    if (explore) {
      if (explore.index > 0) {
        const uci = explore.ucis[explore.index - 1];
        if (uci && uci.length >= 4) {
          lastMove = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
        }
      }
      if (liveAnalysisOn && liveEval?.bestMoveUci && liveEval.bestMoveUci.length >= 4) {
        arrows.push({
          from: liveEval.bestMoveUci.slice(0, 2),
          to: liveEval.bestMoveUci.slice(2, 4),
          color: '#81b64c',
          opacity: 0.85,
        });
      }
      return { boardArrows: arrows, boardBadge: badge, boardLastMove: lastMove, boardHintSquare: hintSquare };
    }

    if (activePlyData) {
      lastMove = { from: activePlyData.from, to: activePlyData.to };
    }

    if (activeAnalyzedMove) {
      badge = { square: activeAnalyzedMove.to, classification: activeAnalyzedMove.classification };
      // Show best move arrow on inaccuracies/mistakes/misses/blunders (comparing played vs best)
      if (
        (activeAnalyzedMove.classification === 'blunder' ||
          activeAnalyzedMove.classification === 'mistake' ||
          activeAnalyzedMove.classification === 'miss' ||
          activeAnalyzedMove.classification === 'inaccuracy') &&
        activeAnalyzedMove.bestMoveUci.length >= 4 &&
        activeAnalyzedMove.bestMoveUci !== activeAnalyzedMove.uci
      ) {
        arrows.push({
          from: activeAnalyzedMove.bestMoveUci.slice(0, 2),
          to: activeAnalyzedMove.bestMoveUci.slice(2, 4),
          color: '#81b64c',
          opacity: 0.85,
        });
      }
    }

    if (liveAnalysisOn && liveEval?.bestMoveUci && liveEval.bestMoveUci.length >= 4) {
      const from = liveEval.bestMoveUci.slice(0, 2);
      const to = liveEval.bestMoveUci.slice(2, 4);
      if (!arrows.some((a) => a.from === from && a.to === to)) {
        arrows.push({ from, to, color: '#5c8bb0', opacity: 0.8 });
      }
    }

    return { boardArrows: arrows, boardBadge: badge, boardLastMove: lastMove, boardHintSquare: hintSquare };
  }, [
    isFreePlayMode,
    freePlay,
    isOpeningDrillMode,
    openingDrill,
    openingDrillHintSquare,
    isDrillMode,
    isCrossGameDrill,
    currentCrossGameItem,
    currentDrillMove,
    currentExpectedDrillStep,
    drillLastMove,
    drillHint,
    drillFeedback.status,
    activeGame,
    explore,
    liveAnalysisOn,
    liveEval,
    activePlyData,
    activeAnalyzedMove,
  ]);

  // Compute live clocks at current ply for White & Black player bars
  const { whiteClockText, blackClockText } = useMemo(() => {
    if (!activeGame) return { whiteClockText: '--:--', blackClockText: '--:--' };
    const tc = parseTimeControl(activeGame.headers.timeControl);
    let wSec = tc.baseSec;
    let bSec = tc.baseSec;
    const limit = Math.min(currentPly, activeGame.plies.length);
    for (let i = 0; i < limit; i++) {
      const p = activeGame.plies[i];
      if (p.clockSec !== undefined) {
        if (p.color === 'white') wSec = p.clockSec;
        else bSec = p.clockSec;
      }
    }
    return {
      whiteClockText: formatClock(wSec),
      blackClockText: formatClock(bSec),
    };
  }, [activeGame, currentPly]);

  // Eval bar score
  const evalBarScore = useMemo(() => {
    if (liveAnalysisOn && liveEval?.lines[0]) {
      return { cp: liveEval.lines[0].cp, mate: liveEval.lines[0].mate };
    }
    if (activeAnalyzedMove) {
      return { cp: activeAnalyzedMove.evalAfterCp, mate: activeAnalyzedMove.evalAfterMate };
    }
    if (activeGame?.review && currentPly === 0) {
      return { cp: 20, mate: undefined };
    }
    return { cp: 0, mate: undefined };
  }, [liveAnalysisOn, liveEval, activeAnalyzedMove, activeGame, currentPly]);

  const showEvalBar = Boolean(liveAnalysisOn || activeGame?.review) && !isDrillMode && !isOpeningDrillMode;

  // Group plies into full-move pairs for 2-column Chess.com move list
  const moveRows = useMemo(() => {
    if (!activeGame) return [];
    const rows: {
      moveNumber: number;
      white?: ChessGameRecord['plies'][number];
      black?: ChessGameRecord['plies'][number];
      whiteAnalyzed?: AnalyzedMove;
      blackAnalyzed?: AnalyzedMove;
    }[] = [];

    for (let i = 0; i < activeGame.plies.length; i++) {
      const p = activeGame.plies[i];
      const analyzed = activeGame.review?.moves[i];
      let row = rows[rows.length - 1];
      if (!row || row.moveNumber !== p.moveNumber) {
        row = { moveNumber: p.moveNumber };
        rows.push(row);
      }
      if (p.color === 'white') {
        row.white = p;
        row.whiteAnalyzed = analyzed;
      } else {
        row.black = p;
        row.blackAnalyzed = analyzed;
      }
    }
    return rows;
  }, [activeGame]);

  // Max time spent across game for scaling the mini time bars in the move list
  const maxTimeSpent = useMemo(() => {
    if (!activeGame) return 10;
    let m = 5;
    for (const p of activeGame.plies) {
      if (p.timeSpentSec && p.timeSpentSec > m) m = p.timeSpentSec;
    }
    return m;
  }, [activeGame]);

  // Quick highlight summary strip right above the big green CTA (matching Screenshot 1!)
  const quickHighlights = useMemo(() => {
    if (!activeGame?.review) return [];
    const side = activeGame.userSide === 'black' ? 'black' : 'white';
    const counts = side === 'white' ? activeGame.review.white.counts : activeGame.review.black.counts;
    const order: MoveClassification[] = ['brilliant', 'great', 'best', 'excellent', 'blunder', 'mistake'];
    return order
      .filter((k) => counts[k] > 0)
      .slice(0, 3)
      .map((k) => ({ key: k, count: counts[k], label: CLASSIFICATION_MAP[k].label }));
  }, [activeGame]);

  // Filtered Turning Points
  const turningPoints = useMemo(() => {
    if (!activeGame?.review) return [];
    const userSide = activeGame.userSide === 'black' ? 'black' : activeGame.userSide === 'white' ? 'white' : null;
    return activeGame.review.moves.filter((m) => {
      if (!m.isTurningPoint) return false;
      if (tpSideOnly && userSide && m.color !== userSide) return false;
      if (tpFilter !== 'all' && m.turningPointKind !== tpFilter) return false;
      return true;
    });
  }, [activeGame, tpFilter, tpSideOnly]);

  // Current Opening label for header inside Moves tab
  const currentOpeningHeader = useMemo(() => {
    if (currentPly === 0 && !explore) return 'Starting Position';
    if (activeAnalyzedMove?.openingName) return activeAnalyzedMove.openingName;
    const book = lookupOfflineBook(displayedFen);
    if (book.openingName) return book.openingName;
    return activeGame?.review?.openingName || activeGame?.headers.opening || 'Game Analysis';
  }, [currentPly, explore, activeAnalyzedMove, displayedFen, activeGame]);

  // Update game userSide or collection
  const updateActiveGameMeta = async (patch: Partial<ChessGameRecord>) => {
    if (!activeGame) return;
    const updated = { ...activeGame, ...patch };
    await saveGame(updated);
    setGames((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
    if (patch.userSide === 'white' || patch.userSide === 'black') {
      setBoardOrientation(patch.userSide);
    }
  };

  // Player bar metadata based on orientation (reflects source game during cross-game drills)
  const displayWhiteName = currentCrossGameItem?.whiteName || activeGame?.headers.white || 'White';
  const displayBlackName = currentCrossGameItem?.blackName || activeGame?.headers.black || 'Black';
  const displayWhiteElo = currentCrossGameItem ? currentCrossGameItem.whiteElo : activeGame?.headers.whiteElo;
  const displayBlackElo = currentCrossGameItem ? currentCrossGameItem.blackElo : activeGame?.headers.blackElo;
  const displayWhiteIsUser = currentCrossGameItem
    ? currentCrossGameItem.userSide === 'white'
    : activeGame?.collection === 'my-games' && activeGame?.userSide === 'white';
  const displayBlackIsUser = currentCrossGameItem
    ? currentCrossGameItem.userSide === 'black'
    : activeGame?.collection === 'my-games' && activeGame?.userSide === 'black';

  const topPlayer =
    boardOrientation === 'white'
      ? {
          name: displayBlackName,
          elo: displayBlackElo,
          clock: currentCrossGameItem ? '--:--' : blackClockText,
          isWhite: false,
          isUser: displayBlackIsUser,
        }
      : {
          name: displayWhiteName,
          elo: displayWhiteElo,
          clock: currentCrossGameItem ? '--:--' : whiteClockText,
          isWhite: true,
          isUser: displayWhiteIsUser,
        };

  const bottomPlayer =
    boardOrientation === 'white'
      ? {
          name: displayWhiteName,
          elo: displayWhiteElo,
          clock: currentCrossGameItem ? '--:--' : whiteClockText,
          isWhite: true,
          isUser: displayWhiteIsUser,
        }
      : {
          name: displayBlackName,
          elo: displayBlackElo,
          clock: currentCrossGameItem ? '--:--' : blackClockText,
          isWhite: false,
          isUser: displayBlackIsUser,
        };

  const isMobileFullScorecard =
    topTab === 'analysis' && sidebarMode === 'scorecard' && Boolean(activeGame?.review);
  const isMobileWorkspace =
    isFreePlayMode ||
    (topTab === 'analysis' && sidebarMode === 'workspace' && Boolean(activeGame || isCrossGameDrill));
  const showDesktopCoachStrip =
    topTab === 'analysis' &&
    sidebarMode === 'workspace' &&
    Boolean(activeGame?.review) &&
    !isDrillMode &&
    !isOpeningDrillMode;

  const stepPrevMove = () => {
    if (isFreePlayMode) {
      handleFreePlayUndo();
      return;
    }
    if (explore) {
      if (explore.index > 0) setExplore({ ...explore, index: explore.index - 1 });
      else setExplore(null);
    } else {
      goToPly(currentPly - 1);
    }
  };

  const stepNextMove = () => {
    if (isFreePlayMode) {
      if (freePlay.recordMoves && freePlay.index < freePlay.fens.length - 1) {
        setFreePlay((prev) => ({ ...prev, index: prev.index + 1 }));
      }
      return;
    }
    if (explore && explore.index < explore.fens.length - 1) {
      setExplore({ ...explore, index: explore.index + 1 });
    } else {
      goToPly(currentPly + 1);
    }
  };

  const toggleAutoPlay = () => {
    if (!activeGame) return;
    if (currentPly >= activeGame.plies.length) {
      goToPly(0, true);
      setIsPlaying(true);
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const renderMobileBottomNav = () => (
    <nav
      aria-label="Primary navigation"
      className="min-[900px]:hidden shrink-0 grid grid-cols-5 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] safe-bottom"
    >
      <button
        type="button"
        onClick={() => setTopTab('analysis')}
        className={`flex flex-col items-center justify-center py-2 min-h-[54px] gap-0.5 text-[10px] font-bold transition ${
          topTab === 'analysis' ? 'text-[#81b64c]' : 'text-[var(--text-muted)]'
        }`}
      >
        <Activity size={19} />
        <span>Analysis</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setTopTab('free-play');
          setMobileSheetOpen(false);
        }}
        className={`flex flex-col items-center justify-center py-2 min-h-[54px] gap-0.5 text-[10px] font-bold transition ${
          topTab === 'free-play' ? 'text-[#81b64c]' : 'text-[var(--text-muted)]'
        }`}
      >
        <Gamepad2 size={19} />
        <span>Free Play</span>
      </button>

      <button
        type="button"
        onClick={() => setTopTab('my-games')}
        className={`flex flex-col items-center justify-center py-2 min-h-[54px] gap-0.5 text-[10px] font-bold transition ${
          topTab === 'my-games' ? 'text-[#81b64c]' : 'text-[var(--text-muted)]'
        }`}
      >
        <Trophy size={19} />
        <span>My Games</span>
      </button>

      <button
        type="button"
        onClick={() => setTopTab('study-pgns')}
        className={`flex flex-col items-center justify-center py-2 min-h-[54px] gap-0.5 text-[10px] font-bold transition ${
          topTab === 'study-pgns' ? 'text-[#81b64c]' : 'text-[var(--text-muted)]'
        }`}
      >
        <BookOpen size={19} />
        <span>Study</span>
      </button>

      <button
        type="button"
        onClick={() => setTopTab('improvement')}
        className={`flex flex-col items-center justify-center py-2 min-h-[54px] gap-0.5 text-[10px] font-bold transition ${
          topTab === 'improvement' ? 'text-[#81b64c]' : 'text-[var(--text-muted)]'
        }`}
      >
        <TrendingUp size={19} />
        <span>Progress</span>
      </button>
    </nav>
  );

  return (
    <div className="h-[100dvh] w-screen overflow-hidden flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Main Content Area: Full-Width Improvement View OR Responsive Chess.com Split / Mobile Layout */}
      {topTab === 'improvement' ? (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Header Bar for Improvement view (desktop full nav, mobile compact header) */}
          <header className="flex items-center justify-between px-3.5 sm:px-5 min-[900px]:px-8 py-2.5 min-[900px]:py-3.5 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] shrink-0 safe-top">
            <div className="flex items-center gap-2.5 font-extrabold text-sm min-[900px]:text-base">
              <span className="inline-flex items-center justify-center w-6 h-6 min-[900px]:w-7 min-[900px]:h-7 rounded-md bg-[#81b64c] text-white">
                <Star size={15} fill="currentColor" />
              </span>
              <span>ChessLens</span>
            </div>
            <nav className="flex items-center gap-1.5">
              <div className="hidden min-[900px]:flex items-center gap-1.5">
                {(
                  [
                    { id: 'analysis', label: 'Analysis', icon: Activity },
                    { id: 'free-play', label: 'Free Play', icon: Gamepad2 },
                    { id: 'my-games', label: 'My Games', icon: Trophy },
                    { id: 'study-pgns', label: 'Study PGNs', icon: BookOpen },
                    { id: 'improvement', label: 'Improvement', icon: TrendingUp },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTopTab(id)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs min-[900px]:text-sm font-semibold transition cursor-pointer ${
                      topTab === id
                        ? 'bg-[#81b64c]/20 text-[#81b64c]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <Icon size={16} />
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setUploadDefaultCollection('my-games');
                  setUploadOpen(true);
                }}
                className="ml-1 inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-[900px]:px-4 py-1.5 min-[900px]:py-2 rounded-md min-[900px]:rounded-lg bg-[#81b64c] text-white text-xs min-[900px]:text-sm font-bold hover:brightness-105 cursor-pointer"
              >
                <PlusSquare size={15} />
                <span>Upload PGN</span>
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                title="Settings"
                aria-label="Settings"
              >
                <Settings size={18} />
              </button>
            </nav>
          </header>

          <div className="flex-1 min-h-0">
            <Suspense
              fallback={
                <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)] gap-2">
                  <Loader2 size={15} className="animate-spin text-[#81b64c]" />
                  Loading Improvement Dashboard...
                </div>
              }
            >
              <ImprovementView
                games={games}
                drillProgress={drillProgress}
                onJumpToGameMove={(gameId, ply) => {
                  const target = games.find((g) => g.id === gameId);
                  if (target) handleSelectGame(target, ply);
                }}
                onStartDailyFix={handleStartDailyFix}
                onDrillMotif={handleDrillMotif}
              />
            </Suspense>
          </div>
          {renderMobileBottomNav()}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col min-[900px]:flex-row relative">
          {/* LEFT / TOP STAGE: Desktop Proportional Board Stage + Mobile Decluttered Single-Focus Review */}
          <main
            data-eval={showEvalBar ? 'true' : 'false'}
            data-explore={explore ? 'true' : 'false'}
            data-coach-strip={showDesktopCoachStrip ? 'true' : 'false'}
            className={`board-stage ${
              isMobileWorkspace ? 'flex flex-1 min-h-0' : 'hidden min-[900px]:flex'
            } flex-col min-[900px]:flex-1 min-[900px]:h-full min-w-0 shrink-0 min-[900px]:min-h-0 items-center justify-between min-[900px]:justify-center px-3 pt-2 pb-2.5 sm:px-5 sm:pt-3 sm:pb-3 min-[900px]:p-3.5 gap-2 min-[900px]:gap-0 safe-top overflow-hidden`}
          >
            {/* Mobile Decluttered Top Bar (hidden on desktop >= 900px) */}
            {(activeGame || isCrossGameDrill || isFreePlayMode) && (
              <div className="min-[900px]:hidden flex items-center justify-between gap-2 w-full max-w-[520px] sm:max-w-[640px] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (isFreePlayMode) {
                      setTopTab('analysis');
                    } else if (isOpeningDrillMode) {
                      handleExitOpeningDrill();
                    } else if (isCrossGameDrill) {
                      handleExitCrossGameDrill();
                    } else if (isDrillMode) {
                      setSubTab('moves');
                    } else if (activeGame?.review) {
                      setSidebarMode('scorecard');
                    } else {
                      setTopTab('my-games');
                    }
                  }}
                  className="w-9 h-9 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-primary)] shadow-xs shrink-0"
                  aria-label={
                    isFreePlayMode
                      ? 'Back to Analysis'
                      : isOpeningDrillMode
                        ? 'Exit opening drill'
                        : isCrossGameDrill
                          ? 'Back to Progress'
                          : isDrillMode
                            ? 'Exit retry drill'
                            : activeGame?.review
                              ? 'Back to Game Review summary'
                              : 'Back to Games'
                  }
                >
                  <ArrowLeft size={16} />
                </button>

                <div className="min-w-0 flex-1 text-center px-1">
                  <div className="text-[14px] font-semibold tracking-tight truncate text-[var(--text-primary)]">
                    {isFreePlayMode
                      ? 'Free Play Board'
                      : isOpeningDrillMode && openingDrill
                        ? openingDrill.mode === 'deviation'
                          ? 'Practice book move'
                          : 'Interactive Study'
                        : isCrossGameDrill && crossGameDrill
                          ? crossGameDrill.title
                          : isDrillMode
                            ? 'Retry mistakes'
                            : currentOpeningHeader}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">
                    {isOpeningDrillMode && openingDrill
                      ? openingDrill.mode === 'deviation'
                        ? openingDrill.title
                        : `${openingDrill.userMovesCompleted}/${openingDrill.userMovesTotal} moves · ${openingDrill.userMovesClean} clean`
                      : isDrillMode && currentDrillMove
                        ? `Mistake ${Math.min(drillIdx + 1, drillTotalCount)} of ${drillTotalCount}${
                            currentCrossGameItem ? ` · ${currentCrossGameItem.gameTitle}` : ''
                          }`
                        : activeGame && currentPly > 0
                          ? `Move ${Math.ceil(currentPly / 2)} of ${Math.max(1, Math.ceil(activeGame.plies.length / 2))}`
                          : activeGame
                            ? `${activeGame.headers.white} vs ${activeGame.headers.black}`
                            : ''}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setMobileSheetOpen(true)}
                  className="inline-flex items-center gap-1 px-3 h-9 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold text-[var(--text-primary)] shadow-xs shrink-0"
                >
                  <span>{isCrossGameDrill ? 'Queue' : 'Moves'}</span>
                  <ChevronDown size={13} className="text-[var(--text-muted)]" />
                </button>
              </div>
            )}

            <div className="board-stage-inner flex flex-col items-center gap-1.5 justify-center shrink-0">
              <div
                className="grid items-center gap-x-1.5 sm:gap-x-2.5 min-[900px]:gap-x-3 gap-y-1 sm:gap-y-1.5"
                style={{
                  gridTemplateColumns: showEvalBar
                    ? 'auto var(--board-size)'
                    : 'var(--board-size)',
                }}
              >
                {/* Top Player Bar */}
                <div
                  className={`${
                    showEvalBar ? 'col-start-2' : ''
                  } flex items-center justify-between gap-2 px-0.5 min-w-0`}
                >
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                    <div
                      className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center shrink-0 ${
                        topPlayer.isWhite
                          ? 'bg-[#e6e5e0] text-[#262421]'
                          : 'bg-[#3d3b38] text-[#e6e5e0]'
                      }`}
                    >
                      <User size={13} />
                    </div>
                    <span className="text-xs sm:text-sm min-[900px]:text-[0.9375rem] font-semibold truncate">
                      {topPlayer.name}
                    </span>
                    {topPlayer.elo && (
                      <span className="text-[11px] sm:text-xs min-[900px]:text-sm text-[var(--text-muted)]">
                        ({topPlayer.elo})
                      </span>
                    )}
                    {topPlayer.isUser && (
                      <span className="px-1.5 min-[900px]:px-2 py-0.5 rounded-full bg-[#81b64c]/20 text-[#81b64c] text-[10px] min-[900px]:text-xs font-bold">
                        You
                      </span>
                    )}
                    {activeGame?.collection === 'study-pgns' && (
                      <span className="px-1.5 min-[900px]:px-2 py-0.5 rounded-full bg-[#5c8bb0]/20 text-[#7fb2db] text-[10px] min-[900px]:text-xs font-bold">
                        Study
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <div
                      className={`px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full font-mono-chess font-semibold text-xs sm:text-sm min-w-[58px] sm:min-w-[70px] text-center ${
                        topPlayer.isWhite
                          ? 'bg-[#f4f3ef] text-[#262421]'
                          : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                      }`}
                    >
                      {topPlayer.clock}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="min-[900px]:hidden p-1.5 rounded-full hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)]"
                      title="Settings"
                      aria-label="Settings"
                    >
                      <Settings size={15} />
                    </button>
                  </div>
                </div>

                {/* Exploration Banner (desktop only; mobile renders inside the Editorial Coach Card) */}
                {explore && (
                  <div
                    className={`${
                      showEvalBar ? 'col-start-2' : ''
                    } hidden min-[900px]:flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#5c8bb0]/20 border border-[#5c8bb0]/40 text-xs min-w-0`}
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <Sparkles size={13} className="text-[#7fb2db] shrink-0" />
                      <span className="font-semibold text-[#96c4e6]">Line:</span>
                      <span className="font-mono-chess truncate">
                        {explore.sans.slice(0, explore.index).join(' ')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExplore(null)}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-[var(--bg-sidebar)] hover:bg-[var(--bg-surface-hover)] text-xs font-bold shrink-0 cursor-pointer"
                    >
                      <RotateCcw size={11} />
                      Back
                    </button>
                  </div>
                )}

                {/* Vertical Eval Bar (aligned pixel-for-pixel with the board row) */}
                {showEvalBar && (
                  <div
                    className="col-start-1 self-stretch flex"
                    style={{ height: 'var(--board-size)' }}
                  >
                    <EvalBar
                      cp={evalBarScore.cp}
                      mate={evalBarScore.mate}
                      orientation={boardOrientation}
                    />
                  </div>
                )}

                {/* Main Chessboard */}
                <div
                  className={showEvalBar ? 'col-start-2' : ''}
                  style={{ width: 'var(--board-size)' }}
                >
                  <ChessBoard
                    fen={displayedFen}
                    orientation={boardOrientation}
                    theme={profile.boardTheme}
                    lastMove={boardLastMove}
                    arrows={boardArrows}
                    badge={boardBadge}
                    hintSquare={boardHintSquare}
                    interactive={Boolean(activeGame)}
                    onMove={handleBoardMove}
                  />
                </div>

                {/* Bottom Player Bar */}
                <div
                  className={`${
                    showEvalBar ? 'col-start-2' : ''
                  } flex items-center justify-between gap-2 px-0.5 min-w-0`}
                >
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                    <div
                      className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center shrink-0 ${
                        bottomPlayer.isWhite
                          ? 'bg-[#e6e5e0] text-[#262421]'
                          : 'bg-[#3d3b38] text-[#e6e5e0]'
                      }`}
                    >
                      <User size={13} />
                    </div>
                    <span className="text-xs sm:text-sm min-[900px]:text-[0.9375rem] font-semibold truncate">
                      {bottomPlayer.name}
                    </span>
                    {bottomPlayer.elo && (
                      <span className="text-[11px] sm:text-xs min-[900px]:text-sm text-[var(--text-muted)]">
                        ({bottomPlayer.elo})
                      </span>
                    )}
                    {bottomPlayer.isUser && (
                      <span className="px-1.5 min-[900px]:px-2 py-0.5 rounded-full bg-[#81b64c]/20 text-[#81b64c] text-[10px] min-[900px]:text-xs font-bold">
                        You
                      </span>
                    )}
                  </div>

                  <div
                    className={`px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full font-mono-chess font-semibold text-xs sm:text-sm min-w-[58px] sm:min-w-[70px] text-center ${
                      bottomPlayer.isWhite
                        ? 'bg-[#f4f3ef] text-[#262421]'
                        : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                    }`}
                  >
                    {bottomPlayer.clock}
                  </div>
                </div>

                {/* Tall Desktop Adaptive Horizontal Coach Strip under the board (>= 900px wide & >= 850px tall) */}
                {showDesktopCoachStrip && (
                  <div
                    className={`desktop-coach-strip ${
                      showEvalBar ? 'col-start-2' : ''
                    } mt-1.5 min-h-[104px] rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] px-4 py-3 flex-col justify-center gap-1.5 min-w-0`}
                  >
                    {explore ? (
                      <div className="flex items-center justify-between gap-3 min-w-0">
                        <div className="min-w-0 flex-1 flex items-center gap-3">
                          <span className="w-8 h-8 rounded-full bg-[#5c8bb0]/20 text-[#7fb2db] flex items-center justify-center shrink-0">
                            <Sparkles size={15} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-[#7fb2db]">
                              Exploring variation
                            </div>
                            <div className="font-mono-chess text-sm text-[var(--text-primary)] truncate">
                              {explore.sans.slice(0, explore.index).join(' ') || 'Play a move on the board'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {aiCoachReady && explore.index > 0 && (
                            <button
                              type="button"
                              disabled={coachChatLoading}
                              onClick={() => {
                                const lineStr = explore.sans.slice(0, explore.index).join(' ');
                                setSidebarMode('workspace');
                                setSubTab('moves');
                                setCoachChatOpen(true);
                                handleAskCoach(`Why not ${lineStr}?`);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#26c2a3]/18 text-[#4cd9bc] border border-[#26c2a3]/40 hover:bg-[#26c2a3]/28 text-xs font-bold cursor-pointer transition disabled:opacity-60"
                              title="Verify this move with Stockfish and ask AI Coach why"
                            >
                              <MessageCircleQuestion size={13} />
                              Ask: Why not {explore.sans[0]}?
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setExplore(null)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold shrink-0 cursor-pointer transition"
                          >
                            <RotateCcw size={13} />
                            Back to game
                          </button>
                        </div>
                      </div>
                    ) : activeAnalyzedMove ? (
                      <>
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <div className="min-w-0 flex-1 flex items-center gap-2">
                            <ClassificationBadge
                              classification={activeAnalyzedMove.classification}
                              size="sm"
                            />
                            <div className="font-editorial text-[1.125rem] leading-tight font-semibold text-[var(--text-primary)] truncate">
                              {activeAnalyzedMove.coachHeadline}
                            </div>
                          </div>

                          <div className="shrink-0 flex items-center gap-1.5">
                            <span className="font-mono-chess text-xs font-bold px-2.5 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                              {formatEvalLabel(
                                activeAnalyzedMove.evalAfterCp,
                                activeAnalyzedMove.evalAfterMate,
                              )}
                            </span>
                            {activeAnalyzedMove.bestMoveSan &&
                              activeAnalyzedMove.bestMoveUci !== activeAnalyzedMove.uci && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    previewVariationFromFen(
                                      currentPly,
                                      activeAnalyzedMove.fenBefore,
                                      activeAnalyzedMove.topLines[0]?.pvUci || [
                                        activeAnalyzedMove.bestMoveUci,
                                      ],
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#81b64c]/18 text-[#81b64c] border border-[#81b64c]/35 text-xs font-bold hover:bg-[#81b64c]/28 transition cursor-pointer"
                                >
                                  <Star size={11} fill="currentColor" />
                                  Best: {activeAnalyzedMove.bestMoveSan}
                                </button>
                              )}
                            {aiCoachReady && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSidebarMode('workspace');
                                  setSubTab('moves');
                                  setCoachChatOpen(true);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#26c2a3]/15 text-[#4cd9bc] border border-[#26c2a3]/35 text-xs font-bold hover:bg-[#26c2a3]/25 transition cursor-pointer"
                                title="Explain this move or ask Coach Why"
                              >
                                <MessageCircleQuestion size={11} />
                                <span>Ask Coach</span>
                              </button>
                            )}
                            {activeAnalyzedMove.isTurningPoint && (
                              <button
                                type="button"
                                onClick={() => setSubTab('turning-points')}
                                className="p-1.5 rounded-full bg-[#5c8bb0]/15 text-[#7fb2db] hover:bg-[#5c8bb0]/25 transition cursor-pointer"
                                title="View Turning Point Diagram"
                                aria-label="View Turning Point Diagram"
                              >
                                <Target size={14} />
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="text-sm leading-relaxed text-[var(--text-secondary)] m-0 line-clamp-3 text-prose">
                          {moveAiError ? (
                            <span className="text-[#ff7769]">{moveAiError}</span>
                          ) : (
                            <>
                              {moveAiText && (
                                <span className="inline-flex items-center gap-0.5 mr-1.5 px-1.5 py-0.5 rounded bg-[#81b64c]/18 text-[#81b64c] text-[11px] font-bold uppercase align-middle">
                                  AI Coach
                                </span>
                              )}
                              {moveAiText || activeAnalyzedMove.commentary}
                            </>
                          )}
                        </p>
                      </>
                    ) : (
                      <div className="flex items-center justify-between gap-3 min-w-0">
                        <p className="font-editorial text-base text-[var(--text-secondary)] m-0 truncate">
                          Use ← / → arrow keys or click any move to step through coaching insights.
                        </p>
                        <button
                          type="button"
                          onClick={() => setSidebarMode('scorecard')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#81b64c]/18 text-[#81b64c] border border-[#81b64c]/35 text-xs font-bold hover:bg-[#81b64c]/28 transition shrink-0 cursor-pointer"
                        >
                          <BarChart3 size={13} />
                          View Summary
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Mobile Editorial Coach Commentary Card / Free Play Card (hidden on desktop >= 900px) */}
            {(activeGame || isFreePlayMode) && (
              <div className="min-[900px]:hidden w-full max-w-[520px] sm:max-w-[640px] flex-1 min-h-[112px] max-h-[216px] rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] px-4 py-3 flex flex-col justify-between overflow-y-auto">
                {isFreePlayMode ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-[#81b64c]">
                          Free Play · {displayedFen.split(' ')[1] === 'b' ? 'Black' : 'White'} to move
                        </div>
                        <p className="font-editorial text-[15px] leading-snug text-[var(--text-primary)] m-0 mt-0.5 truncate">
                          {freePlay.recordMoves
                            ? freePlay.sans.length > 0
                              ? `Recorded ${freePlay.sans.length} half-move${freePlay.sans.length === 1 ? '' : 's'}`
                              : 'Recording moves — play on the board'
                            : 'Scratchpad mode — moves not recorded'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleFreePlayToggleRecord(!freePlay.recordMoves)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 ${
                          freePlay.recordMoves
                            ? 'border-[#ca3431]/50 bg-[#ca3431]/15 text-[#ff7769]'
                            : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {freePlay.recordMoves ? '● Rec ON' : '○ Rec OFF'}
                      </button>
                    </div>
                    <div className="pt-2 mt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-1.5 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleFreePlayUndo}
                          className="px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold"
                        >
                          Undo
                        </button>
                        <button
                          type="button"
                          onClick={handleFreePlayReset}
                          className="px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold"
                        >
                          Reset
                        </button>
                        <button
                          type="button"
                          onClick={() => setLiveAnalysisOn((v) => !v)}
                          className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                            liveAnalysisOn
                              ? 'border-[#81b64c]/50 bg-[#81b64c]/15 text-[#81b64c]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                          }`}
                        >
                          Engine
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMobileSheetOpen(true)}
                        className="px-3 py-1 rounded-full bg-[#81b64c]/20 text-[#9ad162] border border-[#81b64c]/40 text-[11px] font-bold"
                      >
                        {freePlay.recordMoves && freePlay.sans.length > 0 ? 'Moves & Save' : 'Options'}
                      </button>
                    </div>
                  </>
                ) : reviewing ? (
                  <div className="my-auto flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <Loader2 size={14} className="animate-spin text-[#81b64c]" />
                        {reviewProgress.stage}
                      </span>
                      <span className="font-mono-chess text-[#81b64c]">
                        {reviewProgress.percent}%
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[var(--bg-surface)] overflow-hidden">
                      <div
                        className="h-full bg-[#81b64c] transition-all duration-200"
                        style={{ width: `${reviewProgress.percent}%` }}
                      />
                    </div>
                  </div>
                ) : isOpeningDrillMode && openingDrill ? (
                  <>
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-[#81b64c] truncate">
                          {openingDrill.mode === 'deviation'
                            ? 'Book deviation recall'
                            : `Line drill · ${openingDrill.side === 'white' ? 'White' : 'Black'}`}
                        </span>
                        {openingDrill.mode === 'line' && (
                          <span className="text-[10px] font-mono-chess font-bold text-[var(--text-muted)] shrink-0">
                            {openingDrill.userMovesClean}/{openingDrill.userMovesTotal} clean
                          </span>
                        )}
                      </div>
                      <p className="font-editorial text-[16px] leading-[1.35] text-[var(--text-primary)] m-0">
                        {openingDrill.message}
                      </p>
                      {openingDrill.coachNote && (
                        <p className="text-[12px] leading-snug text-[var(--text-secondary)] m-0 pt-0.5">
                          {openingDrill.coachNote}
                        </p>
                      )}
                    </div>

                    <div className="pt-2 mt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        {openingDrill.status !== 'complete' && openingDrill.status !== 'waiting-opponent' ? (
                          <>
                            <button
                              type="button"
                              onClick={requestOpeningDrillHint}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)]"
                            >
                              <Lightbulb size={11} className="text-[#f0c15c]" />
                              Hint
                            </button>
                            <button
                              type="button"
                              onClick={revealOpeningDrillMove}
                              className="px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)]"
                            >
                              Show move
                            </button>
                          </>
                        ) : openingDrill.status === 'complete' ? (
                          <button
                            type="button"
                            onClick={() =>
                              openingDrill.mode === 'deviation'
                                ? startDeviationDrill()
                                : startLineDrill(openingDrill.side)
                            }
                            className="px-3 py-1 rounded-full bg-[#81b64c]/20 text-[#81b64c] border border-[#81b64c]/40 text-[11px] font-bold"
                          >
                            Practice again
                          </button>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={handleExitOpeningDrill}
                        className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        {openingDrill.status === 'complete' ? 'Done' : 'Exit drill'}
                      </button>
                    </div>
                  </>
                ) : isDrillMode && currentDrillMove ? (
                  <>
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <ClassificationBadge
                            classification={currentDrillMove.classification}
                            size="sm"
                          />
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] truncate">
                            Move {currentDrillMove.moveNumber}
                            {currentDrillMove.color === 'black' ? '...' : '.'} {currentDrillMove.san}
                            {currentCrossGameItem?.motifLabels[0]
                              ? ` · ${currentCrossGameItem.motifLabels[0]}`
                              : ''}
                          </span>
                        </div>
                      </div>
                      <p className="font-editorial text-[16px] leading-[1.35] text-[var(--text-primary)] m-0">
                        {drillFeedback.status === 'idle'
                          ? `You played ${currentDrillMove.san} here. Play a stronger move for ${currentDrillMove.color === 'white' ? 'White' : 'Black'} on the board.`
                          : drillFeedback.message}
                      </p>
                    </div>

                    <div className="pt-2 mt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        {drillFeedback.status !== 'solved' && drillFeedback.status !== 'revealed' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setDrillHint(true)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)]"
                            >
                              <Lightbulb size={11} className="text-[#f0c15c]" />
                              Hint
                            </button>
                            <button
                              type="button"
                              onClick={revealCurrentDrillAnswer}
                              className="px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)]"
                            >
                              Show best
                            </button>
                          </>
                        ) : drillIdx < drillTotalCount - 1 ? (
                          <button
                            type="button"
                            onClick={() => selectDrillIndex(drillIdx + 1)}
                            className="px-3 py-1 rounded-full bg-[#81b64c]/20 text-[#81b64c] border border-[#81b64c]/40 text-[11px] font-bold"
                          >
                            Next mistake →
                          </button>
                        ) : isCrossGameDrill ? (
                          <button
                            type="button"
                            onClick={handleExitCrossGameDrill}
                            className="px-3 py-1 rounded-full bg-[#81b64c] text-white text-[11px] font-bold"
                          >
                            Done · Progress
                          </button>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (isCrossGameDrill) handleExitCrossGameDrill();
                          else setSubTab('moves');
                        }}
                        className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        {isCrossGameDrill ? 'Back to Progress' : 'Exit drill'}
                      </button>
                    </div>
                  </>
                ) : explore ? (
                  <>
                    <div className="flex flex-col gap-1">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#7fb2db]">
                        <Sparkles size={12} />
                        Exploring variation
                      </span>
                      <p className="font-editorial text-[16px] leading-[1.35] text-[var(--text-primary)] m-0">
                        {explore.sans.slice(0, explore.index).join(' ') || 'Tap a piece to try a different move.'}
                      </p>
                    </div>
                    <div className="pt-2 mt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-1.5 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {aiCoachReady && explore.index > 0 && (
                          <button
                            type="button"
                            disabled={coachChatLoading}
                            onClick={() => {
                              const lineStr = explore.sans.slice(0, explore.index).join(' ');
                              setSidebarMode('workspace');
                              setSubTab('moves');
                              setCoachChatOpen(true);
                              setMobileSheetOpen(true);
                              handleAskCoach(`Why not ${lineStr}?`);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#26c2a3]/18 text-[#4cd9bc] border border-[#26c2a3]/40 text-[11px] font-bold disabled:opacity-60"
                          >
                            <MessageCircleQuestion size={11} />
                            <span>Why not {explore.sans[0]}?</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setLiveAnalysisOn((v) => !v)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                            liveAnalysisOn
                              ? 'border-[#81b64c]/50 bg-[#81b64c]/15 text-[#81b64c]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {liveAnalyzing && <Loader2 size={11} className="animate-spin" />}
                          <span>
                            {liveAnalysisOn && liveEval?.lines[0]
                              ? `Engine ${formatEvalLabel(liveEval.lines[0].cp, liveEval.lines[0].mate)}`
                              : 'Live Engine'}
                          </span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExplore(null)}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-bold text-[var(--text-primary)]"
                      >
                        <RotateCcw size={11} />
                        Back to game
                      </button>
                    </div>
                  </>
                ) : activeAnalyzedMove ? (
                  <>
                    <div className="flex flex-col gap-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <ClassificationBadge
                            classification={activeAnalyzedMove.classification}
                            size="sm"
                          />
                          <span className="font-editorial text-[17px] leading-[1.2] font-semibold text-[var(--text-primary)] truncate">
                            {activeAnalyzedMove.coachHeadline}
                          </span>
                        </div>
                        <span className="font-mono-chess text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] shrink-0">
                          {formatEvalLabel(
                            activeAnalyzedMove.evalAfterCp,
                            activeAnalyzedMove.evalAfterMate,
                          )}
                        </span>
                      </div>
                      <p className="text-[13px] leading-relaxed text-[var(--text-secondary)] m-0">
                        {moveAiError ? (
                          <span className="text-[#ff7769]">{moveAiError}</span>
                        ) : (
                          <>
                            {moveAiText && (
                              <span className="inline-flex items-center gap-0.5 mr-1.5 px-1.5 py-0.5 rounded bg-[#81b64c]/18 text-[#81b64c] text-[9px] font-bold uppercase align-middle">
                                AI Coach
                              </span>
                            )}
                            {moveAiText || activeAnalyzedMove.commentary}
                          </>
                        )}
                      </p>
                    </div>

                    <div className="pt-2 mt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-1.5 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {aiCoachReady && (
                          <button
                            type="button"
                            onClick={() => {
                              setSidebarMode('workspace');
                              setSubTab('moves');
                              setCoachChatOpen(true);
                              setMobileSheetOpen(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#26c2a3]/15 text-[#4cd9bc] border border-[#26c2a3]/35 text-[11px] font-bold"
                          >
                            <MessageCircleQuestion size={10} />
                            <span>Ask Coach</span>
                          </button>
                        )}
                        {activeAnalyzedMove.bestMoveSan &&
                          activeAnalyzedMove.bestMoveUci !== activeAnalyzedMove.uci && (
                            <button
                              type="button"
                              onClick={() =>
                                previewVariationFromFen(
                                  currentPly,
                                  activeAnalyzedMove.fenBefore,
                                  activeAnalyzedMove.topLines[0]?.pvUci || [
                                    activeAnalyzedMove.bestMoveUci,
                                  ],
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#81b64c]/18 text-[#81b64c] border border-[#81b64c]/35 text-[11px] font-bold"
                            >
                              <Star size={10} fill="currentColor" />
                              Show best: {activeAnalyzedMove.bestMoveSan}
                            </button>
                          )}
                        {activeAnalyzedMove.topLines[1]?.pvSan[0] && (
                          <button
                            type="button"
                            onClick={() =>
                              previewVariationFromFen(
                                currentPly,
                                activeAnalyzedMove.fenBefore,
                                activeAnalyzedMove.topLines[1].pvUci,
                              )
                            }
                            className="px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)]"
                          >
                            Alt: {activeAnalyzedMove.topLines[1].pvSan.slice(0, 2).join(' ')}
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setLiveAnalysisOn((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                          liveAnalysisOn
                            ? 'border-[#81b64c]/50 bg-[#81b64c]/15 text-[#81b64c]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                        }`}
                      >
                        {liveAnalyzing && <Loader2 size={10} className="animate-spin" />}
                        <span>Engine</span>
                      </button>
                    </div>
                  </>
                ) : activeGame?.review ? (
                  <>
                    <p className="font-editorial text-[17px] leading-[1.35] text-[var(--text-primary)] m-0">
                      Game reviewed. Tap Next to step through coaching insights, or tap any piece to explore lines.
                    </p>
                    <div className="pt-2 mt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSidebarMode('scorecard')}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#81b64c]/18 text-[#81b64c] border border-[#81b64c]/35 text-[11px] font-bold"
                        >
                          <BarChart3 size={11} />
                          View Summary
                        </button>
                        {drillMistakes.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSubTab('retry')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)]"
                          >
                            <RotateCcw size={11} />
                            Retry ({drillMistakes.length})
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setLiveAnalysisOn((v) => !v)}
                        className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                          liveAnalysisOn
                            ? 'border-[#81b64c]/50 bg-[#81b64c]/15 text-[#81b64c]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                        }`}
                      >
                        Engine
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="font-editorial text-[17px] leading-[1.35] text-[var(--text-primary)] m-0">
                      Run Stockfish 19 Lite for move-by-move coaching, accuracy, and key turning points.
                    </p>
                    <div className="pt-2 mt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleRunGameReview(false)}
                        style={{
                          backgroundColor: 'var(--cta-primary-bg)',
                          color: 'var(--cta-primary-text)',
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold shadow-xs cursor-pointer"
                      >
                        <Star size={12} fill="currentColor" />
                        <span>Game Review</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLiveAnalysisOn((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                          liveAnalysisOn
                            ? 'border-[#81b64c]/50 bg-[#81b64c]/15 text-[#81b64c]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                        }`}
                      >
                        {liveAnalyzing && <Loader2 size={10} className="animate-spin" />}
                        <span>Live Engine</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Mobile Clean Pill Action Row (Concept B — hidden on desktop >= 900px) */}
            {(activeGame || isFreePlayMode) && (
              <div className="min-[900px]:hidden grid grid-cols-[1fr_1fr_auto_auto_1.2fr] gap-2 w-full max-w-[520px] sm:max-w-[640px] shrink-0">
                <button
                  type="button"
                  onClick={stepPrevMove}
                  disabled={
                    isFreePlayMode
                      ? freePlay.recordMoves
                        ? freePlay.index <= 0
                        : freePlay.scratchStack.length <= 1
                      : currentPly === 0 && !explore
                  }
                  className="h-11 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] active:bg-[var(--bg-surface-hover)] disabled:opacity-35 flex items-center justify-center shadow-xs transition"
                  aria-label="Previous move"
                >
                  <ChevronLeft size={19} />
                </button>
                <button
                  type="button"
                  onClick={stepNextMove}
                  disabled={
                    isFreePlayMode
                      ? !freePlay.recordMoves || freePlay.index >= freePlay.fens.length - 1
                      : !explore && (!activeGame || currentPly >= activeGame.plies.length)
                  }
                  className="h-11 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] active:bg-[var(--bg-surface-hover)] disabled:opacity-35 flex items-center justify-center shadow-xs transition"
                  aria-label="Next move"
                >
                  <ChevronRight size={19} />
                </button>
                <button
                  type="button"
                  onClick={toggleAutoPlay}
                  disabled={isFreePlayMode}
                  className="w-11 h-11 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] active:bg-[var(--bg-surface-hover)] disabled:opacity-35 flex items-center justify-center shadow-xs transition"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause size={16} /> : <Play size={16} />}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setBoardOrientation((o) => (o === 'white' ? 'black' : 'white'))
                  }
                  className="w-11 h-11 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] active:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-secondary)] shadow-xs transition"
                  aria-label="Flip board"
                >
                  <ArrowUpDown size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setMobileSheetOpen(true)}
                  className="h-11 px-3 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] active:bg-[var(--bg-surface-hover)] flex items-center justify-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] shadow-xs transition"
                >
                  <List size={15} />
                  <span>{isFreePlayMode ? 'Options' : 'Moves'}</span>
                </button>
              </div>
            )}
          </main>

          {/* Mobile Slide-Up Sheet Backdrop Scrim */}
          {mobileSheetOpen && isMobileWorkspace && (
            <div
              className="min-[900px]:hidden fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]"
              onClick={() => setMobileSheetOpen(false)}
              aria-hidden="true"
            />
          )}

          {/* RIGHT PANEL (Desktop Sidebar | Mobile Full-Screen Scorecard/Library | Mobile Slide-Up Moves Sheet) */}
          <aside
            className={`${
              isMobileWorkspace
                ? mobileSheetOpen
                  ? 'fixed inset-x-0 bottom-0 z-50 h-[82dvh] max-h-[82dvh] safe-bottom rounded-t-[20px] shadow-2xl border-t border-[var(--border-strong)] flex'
                  : 'hidden min-[900px]:flex'
                : 'flex flex-1'
            } min-[900px]:static min-[900px]:inset-auto min-[900px]:z-auto min-[900px]:flex-none w-full min-[900px]:w-[420px] lg:w-[460px] xl:w-[500px] 2xl:w-[540px] shrink-0 bg-[var(--bg-sidebar)] min-[900px]:rounded-none min-[900px]:shadow-none min-[900px]:border-t-0 min-[900px]:border-l border-[var(--border-subtle)] flex-col min-h-0 min-[900px]:h-full overflow-hidden`}
          >
            {/* Mobile Slide-Up Sheet Handle & Header */}
            {mobileSheetOpen && isMobileWorkspace && (
              <div className="min-[900px]:hidden flex flex-col items-center pt-2 pb-1 px-4 border-b border-[var(--border-subtle)] shrink-0">
                <div className="w-10 h-1 rounded-full bg-[var(--border-strong)] mb-1.5" />
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    {isFreePlayMode ? 'Free Play · Moves & Save' : 'Moves & Analysis'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileSheetOpen(false)}
                    className="p-1.5 rounded-full hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)]"
                    aria-label="Close panel"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
            )}
            {/* Desktop Top Icon Navigation Bar (hidden on mobile — moved to thumb-friendly bottom nav) */}
            <nav className="hidden min-[900px]:grid grid-cols-6 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
              <button
                type="button"
                onClick={() => setTopTab('analysis')}
                className={`flex flex-col items-center justify-center py-3 gap-1 text-[11px] font-semibold transition border-b-2 cursor-pointer ${
                  topTab === 'analysis'
                    ? 'bg-[var(--bg-sidebar)] text-[var(--text-primary)] border-[#81b64c]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border-transparent'
                }`}
              >
                <Activity size={17} />
                <span>Analysis</span>
              </button>

              <button
                type="button"
                onClick={() => setTopTab('free-play')}
                className={`flex flex-col items-center justify-center py-3 gap-1 text-[11px] font-semibold transition border-b-2 cursor-pointer ${
                  topTab === 'free-play'
                    ? 'bg-[var(--bg-sidebar)] text-[var(--text-primary)] border-[#81b64c]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border-transparent'
                }`}
              >
                <Gamepad2 size={17} />
                <span>Free Play</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setUploadDefaultCollection(
                    topTab === 'study-pgns' ? 'study-pgns' : 'my-games',
                  );
                  setUploadOpen(true);
                }}
                className="flex flex-col items-center justify-center py-3 gap-1 text-[11px] font-semibold text-[var(--text-muted)] hover:text-[#81b64c] transition border-b-2 border-transparent cursor-pointer"
              >
                <PlusSquare size={17} />
                <span>Upload</span>
              </button>

              <button
                type="button"
                onClick={() => setTopTab('my-games')}
                className={`flex flex-col items-center justify-center py-3 gap-1 text-[11px] font-semibold transition border-b-2 cursor-pointer ${
                  topTab === 'my-games'
                    ? 'bg-[var(--bg-sidebar)] text-[var(--text-primary)] border-[#81b64c]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border-transparent'
                }`}
              >
                <Trophy size={17} />
                <span>My Games</span>
              </button>

              <button
                type="button"
                onClick={() => setTopTab('study-pgns')}
                className={`flex flex-col items-center justify-center py-3 gap-1 text-[11px] font-semibold transition border-b-2 cursor-pointer ${
                  topTab === 'study-pgns'
                    ? 'bg-[var(--bg-sidebar)] text-[var(--text-primary)] border-[#81b64c]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border-transparent'
                }`}
              >
                <BookOpen size={17} />
                <span>Study</span>
              </button>

              <button
                type="button"
                onClick={() => setTopTab('improvement')}
                className="flex flex-col items-center justify-center py-3 gap-1 text-[11px] font-semibold text-[var(--text-muted)] hover:text-[#81b64c] transition border-b-2 border-transparent cursor-pointer"
              >
                <TrendingUp size={17} />
                <span>Progress</span>
              </button>
            </nav>

            {/* SIDEBAR BODY */}
            {isFreePlayMode ? (
              <FreePlayPanel
                state={freePlay}
                liveAnalysisOn={liveAnalysisOn}
                liveEval={liveEval}
                canLoadActiveGamePos={Boolean(activeGame)}
                onToggleRecord={handleFreePlayToggleRecord}
                onSelectIndex={(idx) =>
                  setFreePlay((prev) => ({
                    ...prev,
                    index: Math.max(0, Math.min(prev.fens.length - 1, idx)),
                  }))
                }
                onUndo={handleFreePlayUndo}
                onResetBoard={handleFreePlayReset}
                onLoadFromCurrentGame={handleFreePlayLoadFromGame}
                onFlipBoard={() =>
                  setBoardOrientation((o) => (o === 'white' ? 'black' : 'white'))
                }
                onToggleLiveAnalysis={() => setLiveAnalysisOn((v) => !v)}
                onSaveGame={handleFreePlaySaveGame}
              />
            ) : topTab === 'my-games' || topTab === 'study-pgns' ? (
              <LibraryView
                collection={topTab}
                games={games}
                activeGameId={activeGameId}
                usernames={profile.usernames}
                onSelectGame={(g) => handleSelectGame(g, 0)}
                onDeleteGame={handleDeleteGame}
                onOpenUpload={(col) => {
                  setUploadDefaultCollection(col);
                  setUploadOpen(true);
                }}
                onSyncPlatform={handleSyncPlatformGames}
              />
            ) : !activeGame ? (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
                <Trophy size={36} className="text-[#81b64c]" />
                <h2 className="text-base font-extrabold m-0">Upload Your First PGN</h2>
                <p className="text-xs text-[var(--text-muted)] m-0 max-w-xs">
                  Upload a game you played or a master game you want to study to run Stockfish 19
                  Lite move-by-move review.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setUploadDefaultCollection('my-games');
                    setUploadOpen(true);
                  }}
                  className="btn-review-green px-5 py-2.5 rounded-lg text-sm cursor-pointer"
                >
                  Upload PGN
                </button>
              </div>
            ) : sidebarMode === 'scorecard' && activeGame.review ? (
              /* EDITORIAL GAME REVIEW SUMMARY */
              <Suspense
                fallback={
                  <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-muted)] gap-2">
                    <Loader2 size={14} className="animate-spin text-[#81b64c]" />
                    Loading Scorecard...
                  </div>
                }
              >
                <GameScorecard
                  key={activeGame.id}
                  game={activeGame}
                  currentPly={currentPly}
                  orientation={boardOrientation}
                  boardTheme={profile.boardTheme}
                  drillCount={drillMistakes.length}
                  aiCoach={profile.aiCoach}
                  onSelectPly={(ply) => goToPly(ply)}
                  onStartReview={() => {
                    setSidebarMode('workspace');
                    setSubTab('moves');
                    setMobileSheetOpen(false);
                    if (currentPly === 0 && activeGame.plies.length > 0) {
                      goToPly(1, true);
                    }
                  }}
                  onRetryMistakes={() => {
                    setCrossGameDrill(null);
                    setSidebarMode('workspace');
                    setSubTab('retry');
                    setMobileSheetOpen(false);
                    setDrillIdx(0);
                    setDrillFeedback({ status: 'idle', message: '' });
                    setDrillHint(false);
                    setDrillHadMiss(false);
                    setDrillPreviewFen(null);
                    setDrillLastMove(null);
                    setDrillStepIdx(0);
                    setDrillPlayedSans([]);
                  }}
                  onJumpToClassification={(side, cls) => {
                    const targets = Array.isArray(cls) ? cls : [cls];
                    const found = activeGame.review?.moves.find(
                      (m) => m.color === side && targets.includes(m.classification),
                    );
                    if (found) {
                      setSidebarMode('workspace');
                      setSubTab('moves');
                      setMobileSheetOpen(false);
                      goToPly(found.ply);
                    }
                  }}
                  onBackToMoves={() => {
                    setSidebarMode('workspace');
                    setMobileSheetOpen(false);
                  }}
                />
              </Suspense>
            ) : (
              /* SCREENSHOT 1 & 3: WORKSPACE (Moves + Commentary / Turning Points / Retry Mistakes / Openings / Info) */
              <div className="flex-1 min-h-0 flex flex-col">
                {/* Panel Sub-tabs */}
                <div className="flex items-center border-b border-[var(--border-subtle)] px-1 shrink-0 overflow-x-auto">
                  {(
                    [
                      { id: 'moves', label: 'Moves' },
                      {
                        id: 'turning-points',
                        label: activeGame.review
                          ? `Key (${activeGame.review.turningPointPlies.length})`
                          : 'Key',
                      },
                      {
                        id: 'retry',
                        label: isCrossGameDrill
                          ? `Retry (${crossGameDrill!.items.length})`
                          : activeGame.review
                            ? `Retry (${drillMistakes.length})`
                            : 'Retry',
                      },
                      { id: 'openings', label: 'Openings' },
                      { id: 'info', label: 'Info' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSubTab(t.id);
                        if (t.id !== 'openings' && t.id !== 'moves') {
                          stopOpeningDrill();
                        }
                        if (t.id !== 'retry') {
                          setCrossGameDrill(null);
                        } else {
                          setDrillFeedback({ status: 'idle', message: '' });
                          setDrillHint(false);
                          setDrillHadMiss(false);
                          setDrillPreviewFen(null);
                          setDrillLastMove(null);
                          setDrillStepIdx(0);
                          setDrillPlayedSans([]);
                        }
                      }}
                      className={`flex-1 whitespace-nowrap py-2.5 min-[900px]:py-3 px-2 text-xs min-[900px]:text-sm font-bold border-b-2 transition cursor-pointer ${
                        subTab === t.id
                          ? 'border-[var(--text-primary)] text-[var(--text-primary)]'
                          : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {/* SUB-TAB 1: MOVES (Screenshot 1 + Live Engine + Commentary) */}
                {subTab === 'moves' && (
                  <div className="flex-1 min-h-0 flex flex-col">
                    {/* Unified scroll on phone/tablet portrait so move list is never squished; fixed header + scrolling move list on desktop */}
                    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto min-[900px]:overflow-hidden">
                    {/* Stockfish Live Analysis Toggle Row */}
                    <div className="flex items-center justify-between px-3.5 min-[900px]:px-4 py-2 min-[900px]:py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 shrink-0">
                      <label className="inline-flex items-center gap-2 cursor-pointer text-xs min-[900px]:text-sm font-semibold">
                        <input
                          type="checkbox"
                          checked={liveAnalysisOn}
                          onChange={(e) => setLiveAnalysisOn(e.target.checked)}
                          className="sr-only peer"
                        />
                        <span className="w-8 h-4 rounded-full bg-[var(--border-strong)] peer-checked:bg-[#81b64c] relative transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-3 after:h-3 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4" />
                        <span>Analysis</span>
                      </label>

                      <div className="flex items-center gap-2 text-[11px] min-[900px]:text-xs text-[var(--text-muted)]">
                        {liveAnalyzing && (
                          <Loader2 size={12} className="animate-spin text-[#81b64c]" />
                        )}
                        <span>Stockfish 19 Lite</span>
                        {liveAnalysisOn && liveEval && (
                          <span className="font-mono-chess text-[10px] min-[900px]:text-xs">
                            d{liveEval.depth}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Live MultiPV Engine Lines when toggle is ON */}
                    {liveAnalysisOn && liveEval && liveEval.lines.length > 0 && (
                      <div className="px-3 min-[900px]:px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col gap-1.5 shrink-0">
                        {liveEval.lines.slice(0, 3).map((line) => (
                          <button
                            key={line.multipv}
                            type="button"
                            onClick={() => {
                              previewVariationFromFen(currentPly, displayedFen, line.pvUci);
                              setMobileSheetOpen(false);
                            }}
                            className="w-full flex items-center gap-2.5 text-left text-[11px] min-[900px]:text-xs hover:bg-[var(--bg-surface-hover)] rounded px-1.5 py-1 transition cursor-pointer"
                          >
                            <span
                              className={`font-mono-chess font-bold px-2 py-0.5 rounded text-[10px] min-[900px]:text-xs min-w-[48px] text-center shrink-0 ${
                                (line.cp ?? 0) >= 0 || (line.mate ?? -1) > 0
                                  ? 'bg-[#f0efe9] text-[#262421]'
                                  : 'bg-[#1c1b19] text-[#f0efe9] border border-[var(--border-strong)]'
                              }`}
                            >
                              {formatEvalLabel(line.cp, line.mate)}
                            </span>
                            <span className="font-mono-chess text-[var(--text-secondary)] truncate">
                              {line.pvSan.slice(0, 7).join(' ')}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Inline Coach Commentary Card (shown in sidebar on shorter desktop screens; hidden on tall screens where it docks under the board) */}
                    {activeAnalyzedMove && !explore && (
                      <div className="sidebar-coach-card px-3.5 py-2.5 min-[900px]:px-4 min-[900px]:py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col gap-2 shrink-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <ClassificationBadge
                              classification={activeAnalyzedMove.classification}
                              size="md"
                            />
                            <span className="font-editorial text-[15px] min-[900px]:text-[1.0625rem] leading-tight font-semibold truncate">
                              {activeAnalyzedMove.coachHeadline}
                            </span>
                          </div>
                          <span className="font-mono-chess text-[11px] min-[900px]:text-xs font-bold px-2 py-0.5 rounded bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] shrink-0">
                            {formatEvalLabel(
                              activeAnalyzedMove.evalAfterCp,
                              activeAnalyzedMove.evalAfterMate,
                            )}
                          </span>
                        </div>

                        <p className="text-[11px] min-[900px]:text-sm text-[var(--text-secondary)] leading-relaxed m-0 text-prose">
                          {moveAiError ? (
                            <span className="text-[#ff7769]">{moveAiError}</span>
                          ) : (
                            <>
                              {moveAiText && (
                                <span className="inline-flex items-center gap-0.5 mr-1.5 px-1.5 py-0.5 rounded bg-[#81b64c]/18 text-[#81b64c] text-[9px] min-[900px]:text-[11px] font-bold uppercase align-middle">
                                  AI Coach
                                </span>
                              )}
                              {moveAiText || activeAnalyzedMove.commentary}
                            </>
                          )}
                        </p>

                        {/* Clickable Best Line & Book Line preview chips */}
                        <div className="flex flex-wrap items-center gap-1.5 min-[900px]:gap-2 pt-0.5">
                          {activeAnalyzedMove.bestMoveSan &&
                            activeAnalyzedMove.bestMoveUci !== activeAnalyzedMove.uci && (
                              <button
                                type="button"
                                onClick={() => {
                                  previewVariationFromFen(
                                    currentPly,
                                    activeAnalyzedMove.fenBefore,
                                    activeAnalyzedMove.topLines[0]?.pvUci || [
                                      activeAnalyzedMove.bestMoveUci,
                                    ],
                                  );
                                  setMobileSheetOpen(false);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#81b64c]/20 text-[#9ad162] border border-[#81b64c]/40 text-[10px] min-[900px]:text-xs font-bold hover:bg-[#81b64c]/30 transition cursor-pointer"
                              >
                                <Star size={11} fill="currentColor" />
                                Show Best: {activeAnalyzedMove.bestMoveSan}
                              </button>
                            )}
                          {activeAnalyzedMove.topLines[1]?.pvSan[0] && (
                            <button
                              type="button"
                              onClick={() => {
                                previewVariationFromFen(
                                  currentPly,
                                  activeAnalyzedMove.fenBefore,
                                  activeAnalyzedMove.topLines[1].pvUci,
                                );
                                setMobileSheetOpen(false);
                              }}
                              className="px-2.5 py-1 rounded bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-[10px] min-[900px]:text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              Alt: {activeAnalyzedMove.topLines[1].pvSan.slice(0, 3).join(' ')}
                            </button>
                          )}
                          {activeAnalyzedMove.isTurningPoint && (
                            <button
                              type="button"
                              onClick={() => setSubTab('turning-points')}
                              className="ml-auto inline-flex items-center gap-1 text-[10px] min-[900px]:text-xs font-bold text-[#7fb2db] hover:underline cursor-pointer"
                            >
                              <Target size={12} />
                              Turning Point Diagram
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Ask Coach Why (Works on My Games & Study PGNs; expands full-height when open) */}
                    <div
                      className={`px-3 min-[900px]:px-4 py-2 border-b border-[var(--border-subtle)] flex flex-col ${
                        coachChatOpen ? 'flex-1 min-h-0' : 'shrink-0'
                      }`}
                    >
                      <AskCoachChat
                        open={coachChatOpen}
                        onToggleOpen={() => setCoachChatOpen((prev) => !prev)}
                        aiCoachReady={aiCoachReady}
                        messages={coachChatMessages}
                        loading={coachChatLoading || moveAiLoading}
                        error={coachChatError}
                        activeMove={activeAnalyzedMove}
                        hasExplainedMove={Boolean(moveAiText)}
                        onExplainMove={handleExplainActiveMove}
                        exploreSans={
                          explore && explore.index > 0 ? explore.sans.slice(0, explore.index) : []
                        }
                        onAsk={handleAskCoach}
                        onClear={() => {
                          setCoachChatMessages([]);
                          setCoachChatError(null);
                        }}
                      />
                    </div>

                    {/* Opening / Starting Position Strip + Interactive Study PGN Banner + Move List */}
                    {!coachChatOpen && (
                      <>
                        {activeGame.collection === 'study-pgns' && activeGame.plies.length > 0 && (
                          <div className="px-3 min-[900px]:px-4 py-2 border-b border-[var(--border-subtle)] bg-[#7fb2db]/8 flex flex-col gap-1.5 shrink-0">
                            {isOpeningDrillMode && openingDrill ? (
                              <>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-bold text-[#7fb2db] truncate">
                                    Guess the Move · {openingDrill.userMovesCompleted}/
                                    {openingDrill.userMovesTotal} ({openingDrill.userMovesClean} clean)
                                  </span>
                                  <button
                                    type="button"
                                    onClick={handleExitOpeningDrill}
                                    className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                                  >
                                    Exit Study
                                  </button>
                                </div>
                                <div className="text-[11px] text-[var(--text-secondary)] leading-snug">
                                  {openingDrill.message}
                                </div>
                                {openingDrill.coachNote && (
                                  <div className="text-[11px] text-[#9ad162] italic leading-snug">
                                    Note: {openingDrill.coachNote}
                                  </div>
                                )}
                                {openingDrill.status !== 'complete' &&
                                  openingDrill.status !== 'waiting-opponent' && (
                                    <div className="flex items-center gap-1.5 pt-0.5">
                                      <button
                                        type="button"
                                        onClick={requestOpeningDrillHint}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-[11px] font-semibold hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                                      >
                                        <Lightbulb size={11} className="text-[#f0c15c]" />
                                        Hint
                                      </button>
                                      <button
                                        type="button"
                                        onClick={revealOpeningDrillMove}
                                        className="px-2.5 py-1 rounded bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                                      >
                                        Show Move
                                      </button>
                                    </div>
                                  )}
                              </>
                            ) : (
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#7fb2db]">
                                  <BookOpen size={13} />
                                  Interactive Study (Guess the Move)
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCrossGameDrill(null);
                                      setExplore(null);
                                      setIsPlaying(false);
                                      setMobileSheetOpen(false);
                                      startLineDrill('white', {
                                        fullGame: true,
                                        startFromPly: currentPly < activeGame.plies.length ? currentPly : 0,
                                      });
                                    }}
                                    className="px-2.5 py-1 rounded bg-[#81b64c]/20 text-[#9ad162] border border-[#81b64c]/40 text-[11px] font-bold hover:bg-[#81b64c]/30 cursor-pointer"
                                  >
                                    Play White
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCrossGameDrill(null);
                                      setExplore(null);
                                      setIsPlaying(false);
                                      setMobileSheetOpen(false);
                                      startLineDrill('black', {
                                        fullGame: true,
                                        startFromPly: currentPly < activeGame.plies.length ? currentPly : 0,
                                      });
                                    }}
                                    className="px-2.5 py-1 rounded bg-[var(--bg-sidebar)] text-[var(--text-primary)] border border-[var(--border-strong)] text-[11px] font-bold hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                                  >
                                    Play Black
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                        <div className="flex items-center justify-between px-3.5 min-[900px]:px-4 py-1.5 min-[900px]:py-2 text-[11px] min-[900px]:text-xs text-[var(--text-muted)] border-b border-[var(--border-subtle)] shrink-0">
                      <span className="truncate font-medium">{currentOpeningHeader}</span>
                      {activeGame.review && (
                        <button
                          type="button"
                          onClick={() => setSidebarMode('scorecard')}
                          className="inline-flex items-center gap-1 text-[#81b64c] font-bold hover:underline shrink-0 ml-2 cursor-pointer"
                        >
                          <BarChart3 size={13} />
                          Scorecard
                        </button>
                      )}
                    </div>

                    {/* Two-Column Figurine Move List + Move Time Bars (Screenshot 1) */}
                    <div className="min-[900px]:flex-1 min-[900px]:min-h-0 min-[900px]:overflow-y-auto px-2 min-[900px]:px-3 py-1.5">
                      {moveRows.map((row) => {
                        const wActive = !explore && row.white?.ply === currentPly;
                        const bActive = !explore && row.black?.ply === currentPly;
                        const isEvenRow = row.moveNumber % 2 === 0;

                        return (
                          <div key={row.moveNumber} className="flex flex-col">
                            <div
                              ref={wActive || bActive ? activeMoveRowRef : undefined}
                              className={`grid grid-cols-[30px_1fr_1fr_68px] min-[900px]:grid-cols-[36px_1fr_1fr_76px] items-center rounded px-1.5 min-[900px]:px-2 py-1 min-[900px]:py-1.5 text-xs min-[900px]:text-sm ${
                                isEvenRow ? 'bg-[var(--bg-surface)]/45' : ''
                              }`}
                            >
                              {/* Move number */}
                              <span className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)] font-mono-chess">
                                {row.moveNumber}.
                              </span>

                              {/* White Move */}
                              {row.white ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    goToPly(row.white!.ply);
                                    setMobileSheetOpen(false);
                                  }}
                                  className={`flex items-center gap-1.5 px-1.5 min-[900px]:px-2 py-0.5 rounded text-left font-semibold transition cursor-pointer ${
                                    wActive
                                      ? 'bg-[#81b64c]/30 text-[var(--text-primary)] ring-1 ring-[#81b64c]/60'
                                      : 'hover:bg-[var(--bg-surface-hover)]'
                                  }`}
                                >
                                  {row.whiteAnalyzed && (
                                    <ClassificationBadge
                                      classification={row.whiteAnalyzed.classification}
                                      size="xs"
                                    />
                                  )}
                                  <FigurineSan san={row.white.san} />
                                </button>
                              ) : (
                                <span />
                              )}

                              {/* Black Move */}
                              {row.black ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    goToPly(row.black!.ply);
                                    setMobileSheetOpen(false);
                                  }}
                                  className={`flex items-center gap-1.5 px-1.5 min-[900px]:px-2 py-0.5 rounded text-left font-semibold transition cursor-pointer ${
                                    bActive
                                      ? 'bg-[#81b64c]/30 text-[var(--text-primary)] ring-1 ring-[#81b64c]/60'
                                      : 'hover:bg-[var(--bg-surface-hover)]'
                                  }`}
                                >
                                  {row.blackAnalyzed && (
                                    <ClassificationBadge
                                      classification={row.blackAnalyzed.classification}
                                      size="xs"
                                    />
                                  )}
                                  <FigurineSan san={row.black.san} />
                                </button>
                              ) : (
                                <span />
                              )}

                              {/* Per-move Time Bars (Screenshot 1 right-edge mini bars) */}
                              <div className="flex flex-col items-end gap-0.5 text-[9px] min-[900px]:text-[11px] font-mono-chess text-[var(--text-muted)]">
                                {row.white?.timeSpentSec !== undefined && (
                                  <div className="flex items-center gap-1 w-full justify-end">
                                    <div
                                      className="h-1.5 rounded-[1px] bg-[#e6e5e0]"
                                      style={{
                                        width: `${Math.max(4, Math.min(30, (row.white.timeSpentSec / maxTimeSpent) * 30))}px`,
                                      }}
                                    />
                                    <span className="w-8 text-right">
                                      {formatSpentTime(row.white.timeSpentSec)}
                                    </span>
                                  </div>
                                )}
                                {row.black?.timeSpentSec !== undefined && (
                                  <div className="flex items-center gap-1 w-full justify-end">
                                    <div
                                      className="h-1.5 rounded-[1px] bg-[#75726d]"
                                      style={{
                                        width: `${Math.max(4, Math.min(30, (row.black.timeSpentSec / maxTimeSpent) * 30))}px`,
                                      }}
                                    />
                                    <span className="w-8 text-right">
                                      {formatSpentTime(row.black.timeSpentSec)}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Render any PGN comments / embedded Study Variations */}
                            {[row.white, row.black].map(
                              (sidePly) =>
                                sidePly &&
                                (sidePly.pgnComment || sidePly.pgnVariations) && (
                                  <div
                                    key={`note-${sidePly.ply}`}
                                    className="ml-8 mb-1.5 px-2.5 py-1.5 rounded bg-[var(--bg-surface)] border-l-2 border-[#5c8bb0] text-[11px] min-[900px]:text-xs text-[var(--text-secondary)] flex flex-col gap-1 leading-relaxed"
                                  >
                                    {sidePly.pgnComment && <span>{sidePly.pgnComment}</span>}
                                    {sidePly.pgnVariations?.map((v, vi) => (
                                      <button
                                        key={vi}
                                        type="button"
                                        onClick={() =>
                                          previewVariationFromFen(
                                            sidePly.ply,
                                            sidePly.fenBefore,
                                            v.uciMoves,
                                          )
                                        }
                                        className="self-start text-left font-mono-chess text-[10px] min-[900px]:text-xs text-[#7fb2db] hover:underline cursor-pointer"
                                      >
                                        Variation: ({v.moves.slice(0, 6).join(' ')})
                                      </button>
                                    ))}
                                  </div>
                                ),
                            )}
                          </div>
                        );
                      })}
                    </div>
                      </>
                    )}
                    </div>

                    {/* Quick Highlight Summary Strip + Big Green "Game Review" Button (Screenshot 1!) */}
                    <div className="px-3 py-1.5 min-[900px]:px-3.5 min-[900px]:pt-2.5 min-[900px]:pb-2 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex flex-col gap-1.5 min-[900px]:gap-2 shrink-0">
                      {reviewing ? (
                        <div className="flex flex-col gap-1.5 py-1">
                          <div className="flex items-center justify-between text-xs font-semibold">
                            <span className="inline-flex items-center gap-1.5 truncate">
                              <Loader2 size={14} className="animate-spin text-[#81b64c]" />
                              {reviewProgress.stage}
                            </span>
                            <span className="font-mono-chess text-[#81b64c]">
                              {reviewProgress.percent}%
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-[var(--bg-surface)] overflow-hidden">
                            <div
                              className="h-full bg-[#81b64c] transition-all duration-200"
                              style={{ width: `${reviewProgress.percent}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          {quickHighlights.length > 0 && (
                            <div className="flex items-center justify-center flex-wrap gap-3 text-xs font-semibold">
                              {quickHighlights.map((h) => (
                                <span key={h.key} className="inline-flex items-center gap-1">
                                  <ClassificationBadge classification={h.key} size="xs" />
                                  <span style={{ color: CLASSIFICATION_MAP[h.key].color }}>
                                    {h.count} {h.label}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => handleRunGameReview(false)}
                              className="btn-review-green flex-1 py-2.5 rounded-lg text-sm flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-white text-[#6ca137]">
                                <Star size={12} fill="currentColor" />
                              </span>
                              <span>
                                {activeGame.review ? 'View Game Review' : 'Game Review'}
                              </span>
                            </button>
                            {activeGame.review && (
                              <button
                                type="button"
                                onClick={() => handleRunGameReview(true)}
                                className="px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold"
                                title="Re-run Stockfish Review"
                              >
                                <RotateCcw size={14} />
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* SUB-TAB 2: TURNING POINTS & INTERACTIVE MINI-DIAGRAMS */}
                {subTab === 'turning-points' && (
                  <div className="flex-1 min-h-0 flex flex-col">
                    {!activeGame.review ? (
                      <div className="p-6 flex flex-col items-center text-center gap-3">
                        <Target size={32} className="text-[#81b64c]" />
                        <p className="text-xs text-[var(--text-secondary)] m-0">
                          Run <strong>Game Review</strong> first to detect your positive &amp;
                          negative turning points and build interactive position diagrams.
                        </p>
                        <button
                          type="button"
                          onClick={() => handleRunGameReview(false)}
                          className="btn-review-green px-5 py-2 rounded-lg text-xs cursor-pointer"
                        >
                          Run Game Review
                        </button>
                      </div>
                    ) : (
                      <>
                        {/* Filter Pills */}
                        <div className="px-3 min-[900px]:px-4 py-2 min-[900px]:py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0 flex-wrap">
                          <div className="flex gap-1.5">
                            {(
                              [
                                { id: 'all', label: 'All' },
                                { id: 'positive', label: 'Positive' },
                                { id: 'negative', label: 'Mistakes' },
                                { id: 'variation', label: 'Variations' },
                              ] as const
                            ).map((f) => (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => setTpFilter(f.id)}
                                className={`px-2.5 py-1 rounded-md text-[11px] min-[900px]:text-xs font-semibold transition cursor-pointer ${
                                  tpFilter === f.id
                                    ? 'bg-[#81b64c] text-white'
                                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                                }`}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>
                          {activeGame.collection === 'my-games' && (
                            <label className="inline-flex items-center gap-1.5 text-[11px] min-[900px]:text-xs text-[var(--text-secondary)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={tpSideOnly}
                                onChange={(e) => setTpSideOnly(e.target.checked)}
                                className="accent-[#81b64c]"
                              />
                              My moves
                            </label>
                          )}
                        </div>

                        <div className="flex-1 min-h-0 overflow-y-auto p-3 min-[900px]:p-4 flex flex-col gap-3 min-[900px]:gap-4">
                          {turningPoints.length === 0 ? (
                            <div className="p-6 text-center text-xs min-[900px]:text-sm text-[var(--text-muted)]">
                              No turning points match this filter. Try switching to &ldquo;All&rdquo;.
                            </div>
                          ) : (
                            turningPoints.map((mv) => (
                              <TurningPointCard
                                key={mv.ply}
                                move={mv}
                                orientation={boardOrientation}
                                boardTheme={profile.boardTheme}
                                onOpenOnBoard={(ply, lineUci) => {
                                  setSubTab('moves');
                                  setMobileSheetOpen(false);
                                  if (lineUci && lineUci.length > 0 && mv.classification !== 'great' && mv.classification !== 'brilliant') {
                                    previewVariationFromFen(ply, mv.fenBefore, lineUci);
                                  } else {
                                    goToPly(ply);
                                  }
                                }}
                              />
                            ))
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* SUB-TAB 3: RETRY MY MISTAKES / CROSS-GAME TRAINER */}
                {subTab === 'retry' && (
                  <div className="flex-1 min-h-0 flex flex-col">
                    {!isCrossGameDrill && !activeGame.review ? (
                      <div className="p-6 flex flex-col items-center text-center gap-3">
                        <RotateCcw size={32} className="text-[#81b64c]" />
                        <p className="text-xs text-[var(--text-secondary)] m-0">
                          Run <strong>Game Review</strong> to quiz yourself on your mistakes and
                          blunders from this game.
                        </p>
                        <button
                          type="button"
                          onClick={() => handleRunGameReview(false)}
                          className="btn-review-green px-5 py-2 rounded-lg text-xs cursor-pointer"
                        >
                          Run Game Review
                        </button>
                      </div>
                    ) : (
                      <RetryMistakesPanel
                        gameId={activeGame.id}
                        mistakes={drillMistakes}
                        currentIdx={drillIdx}
                        solvedKeys={drillSolved}
                        feedback={drillFeedback}
                        stepProgress={{
                          completedUserMoves:
                            drillFeedback.status === 'solved'
                              ? currentDrillSequence.totalUserMoves
                              : Math.floor((drillStepIdx + 1) / 2),
                          totalUserMoves: currentDrillSequence.totalUserMoves,
                          playedSans: drillPlayedSans,
                        }}
                        hintActive={drillHint}
                        crossGameSession={crossGameDrill}
                        drillProgress={drillProgress}
                        onSelectIndex={selectDrillIndex}
                        onRequestHint={() => setDrillHint(true)}
                        onRevealAnswer={revealCurrentDrillAnswer}
                        onResetDrill={() => {
                          setDrillIdx(0);
                          setDrillSolved(new Set());
                          setDrillFeedback({ status: 'idle', message: '' });
                          setDrillHint(false);
                          setDrillHadMiss(false);
                          setDrillPreviewFen(null);
                          setDrillLastMove(null);
                          setDrillStepIdx(0);
                          setDrillPlayedSans([]);
                          if (crossGameDrill?.items[0]) {
                            setBoardOrientation(crossGameDrill.items[0].move.color);
                          }
                        }}
                        onExitCrossGame={handleExitCrossGameDrill}
                        onOpenSourceGame={(gameId, ply) => {
                          const target = games.find((g) => g.id === gameId);
                          if (target) handleSelectGame(target, ply);
                        }}
                        onStudyMasterMotif={handleStudyMasterMotif}
                      />
                    )}
                  </div>
                )}

                {/* SUB-TAB 4: OPENINGS & BOOK LINES */}
                {subTab === 'openings' && (
                  <div className="flex-1 min-h-0 flex flex-col">
                    <OpeningsPanel
                      game={activeGame}
                      currentFen={displayedFen}
                      currentPly={currentPly}
                      enableLichessExplorer={profile.enableLichessExplorer}
                      openingDrill={openingDrill}
                      onPlayBookMove={(uci) => {
                        stopOpeningDrill();
                        setSubTab('moves');
                        setMobileSheetOpen(false);
                        handleBoardMove(uci);
                      }}
                      onJumpToPly={(ply) => {
                        stopOpeningDrill();
                        setSubTab('moves');
                        setMobileSheetOpen(false);
                        goToPly(ply);
                      }}
                      onStartLineDrill={(side) => {
                        setCrossGameDrill(null);
                        setExplore(null);
                        setIsPlaying(false);
                        setMobileSheetOpen(false);
                        startLineDrill(side);
                      }}
                      onStartDeviationDrill={() => {
                        setCrossGameDrill(null);
                        setExplore(null);
                        setIsPlaying(false);
                        setMobileSheetOpen(false);
                        startDeviationDrill();
                      }}
                      onStopOpeningDrill={handleExitOpeningDrill}
                      onRequestDrillHint={requestOpeningDrillHint}
                      onRevealDrillMove={revealOpeningDrillMove}
                      onOpenMasterGamePgn={(pgn, focusPly) => handleOpenMasterGamePgn(pgn, focusPly)}
                    />
                  </div>
                )}

                {/* SUB-TAB 5: GAME INFO & PERSPECTIVE */}
                {subTab === 'info' && (
                  <div className="flex-1 min-h-0 overflow-y-auto p-3.5 min-[900px]:p-4 flex flex-col gap-3.5 min-[900px]:gap-4 text-xs min-[900px]:text-sm">
                    {/* Your Side Selector */}
                    <div className="rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 min-[900px]:p-4 flex flex-col gap-2.5">
                      <span className="font-bold">Focus Perspective</span>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { id: 'white', label: 'I Played White' },
                            { id: 'black', label: 'I Played Black' },
                            { id: 'both', label: 'Both Sides' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateActiveGameMeta({ userSide: opt.id })}
                            className={`py-1.5 min-[900px]:py-2 px-2 rounded-md border text-[11px] min-[900px]:text-xs font-semibold transition cursor-pointer ${
                              activeGame.userSide === opt.id
                                ? 'border-[#81b64c] bg-[#81b64c]/20 text-[#81b64c]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-surface-hover)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Collection Switcher */}
                    <div className="rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 min-[900px]:p-4 flex flex-col gap-2.5">
                      <span className="font-bold">Library Folder</span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => updateActiveGameMeta({ collection: 'my-games' })}
                          className={`py-1.5 min-[900px]:py-2 px-2 rounded-md border text-[11px] min-[900px]:text-xs font-semibold cursor-pointer ${
                            activeGame.collection === 'my-games'
                              ? 'border-[#81b64c] bg-[#81b64c]/20 text-[#81b64c]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)]'
                          }`}
                        >
                          My Games (Tracked)
                        </button>
                        <button
                          type="button"
                          onClick={() => updateActiveGameMeta({ collection: 'study-pgns' })}
                          className={`py-1.5 min-[900px]:py-2 px-2 rounded-md border text-[11px] min-[900px]:text-xs font-semibold cursor-pointer ${
                            activeGame.collection === 'study-pgns'
                              ? 'border-[#5c8bb0] bg-[#5c8bb0]/20 text-[#7fb2db]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)]'
                          }`}
                        >
                          Study PGNs (Isolated)
                        </button>
                      </div>
                    </div>

                    {/* Headers Table */}
                    <div className="rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 min-[900px]:p-4 flex flex-col gap-2">
                      <span className="font-bold mb-1">PGN Details</span>
                      {[
                        ['Event', activeGame.headers.event],
                        ['Site', activeGame.headers.site],
                        ['Date', activeGame.headers.date],
                        ['White', `${activeGame.headers.white}${activeGame.headers.whiteElo ? ` (${activeGame.headers.whiteElo})` : ''}`],
                        ['Black', `${activeGame.headers.black}${activeGame.headers.blackElo ? ` (${activeGame.headers.blackElo})` : ''}`],
                        ['Result', activeGame.headers.result],
                        ['Time Control', activeGame.headers.timeControl],
                        ['Opening', activeGame.review?.openingName || activeGame.headers.opening],
                        ['ECO', activeGame.review?.eco || activeGame.headers.eco],
                      ]
                        .filter(([, v]) => Boolean(v))
                        .map(([k, v]) => (
                          <div key={k} className="flex justify-between gap-2 text-[11px] min-[900px]:text-xs">
                            <span className="text-[var(--text-muted)]">{k}</span>
                            <span className="font-semibold text-right truncate">{v}</span>
                          </div>
                        ))}
                    </div>

                    {/* Export PGN actions */}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(activeGame.pgn).catch(() => {});
                          setCopiedNotice(true);
                          setTimeout(() => setCopiedNotice(false), 1800);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 min-[900px]:py-2.5 rounded-md min-[900px]:rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] font-semibold cursor-pointer"
                      >
                        <Copy size={14} />
                        {copiedNotice ? 'Copied PGN!' : 'Copy PGN'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const blob = new Blob([activeGame.pgn], { type: 'application/x-chess-pgn' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `${activeGame.headers.white}-vs-${activeGame.headers.black}.pgn`;
                          a.click();
                          URL.revokeObjectURL(url);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 min-[900px]:py-2.5 rounded-md min-[900px]:rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] font-semibold cursor-pointer"
                      >
                        <Download size={14} />
                        Download PGN
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* DESKTOP BOTTOM TRANSPORT CONTROLS (hidden on mobile — uses inline bar right under board) */}
            {topTab === 'analysis' && activeGame && (
              <div className="hidden min-[900px]:flex border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 flex-col gap-1.5 shrink-0">
                <div className="grid grid-cols-5 gap-1.5">
                  <button
                    type="button"
                    onClick={() => goToPly(0, true)}
                    disabled={currentPly === 0 && !explore}
                    className="py-2 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-35 flex items-center justify-center transition"
                    title="Start position (Home)"
                    aria-label="Start position"
                  >
                    <ChevronsLeft size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (explore) {
                        if (explore.index > 0) setExplore({ ...explore, index: explore.index - 1 });
                        else setExplore(null);
                      } else {
                        goToPly(currentPly - 1);
                      }
                    }}
                    disabled={currentPly === 0 && !explore}
                    className="py-2 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-35 flex items-center justify-center transition"
                    title="Previous move (Left Arrow)"
                    aria-label="Previous move"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentPly >= activeGame.plies.length) {
                        goToPly(0, true);
                        setIsPlaying(true);
                      } else {
                        setIsPlaying((p) => !p);
                      }
                    }}
                    className="py-2 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-center transition"
                    title={isPlaying ? 'Pause' : 'Auto-play game'}
                    aria-label={isPlaying ? 'Pause' : 'Auto-play game'}
                  >
                    {isPlaying ? <Pause size={17} /> : <Play size={17} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (explore && explore.index < explore.fens.length - 1) {
                        setExplore({ ...explore, index: explore.index + 1 });
                      } else {
                        goToPly(currentPly + 1);
                      }
                    }}
                    disabled={!explore && currentPly >= activeGame.plies.length}
                    className="py-2 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-35 flex items-center justify-center transition"
                    title="Next move (Right Arrow)"
                    aria-label="Next move"
                  >
                    <ChevronRight size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPly(activeGame.plies.length, true)}
                    disabled={!explore && currentPly >= activeGame.plies.length}
                    className="py-2 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-35 flex items-center justify-center transition"
                    title="End position (End)"
                    aria-label="End position"
                  >
                    <ChevronsRight size={18} />
                  </button>
                </div>

                {/* Bottom Utility Icon Strip */}
                <div className="flex items-center justify-between px-1 pt-0.5 text-[var(--text-muted)]">
                  <div className="flex items-center gap-3.5">
                    <button
                      type="button"
                      onClick={() => setUploadOpen(true)}
                      className="hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer"
                      title="Upload PGN"
                    >
                      <PlusSquare size={15} />
                      <span>Upload PGN</span>
                    </button>
                    {activeGame.review && (
                      <button
                        type="button"
                        onClick={() => {
                          setCrossGameDrill(null);
                          setSidebarMode('workspace');
                          setSubTab('retry');
                          setDrillIdx(0);
                          setDrillFeedback({ status: 'idle', message: '' });
                          setDrillHint(false);
                          setDrillHadMiss(false);
                          setDrillPreviewFen(null);
                          setDrillLastMove(null);
                          setDrillStepIdx(0);
                          setDrillPlayedSans([]);
                        }}
                        className="hover:text-[#81b64c] inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer"
                        title="Retry My Mistakes"
                      >
                        <RotateCcw size={14} />
                        <span>Retry Mistakes</span>
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setBoardOrientation((o) => (o === 'white' ? 'black' : 'white'))
                      }
                      className="hover:text-[var(--text-primary)] p-1.5 cursor-pointer"
                      title="Flip board (F)"
                      aria-label="Flip board"
                    >
                      <ArrowUpDown size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="hover:text-[var(--text-primary)] p-1.5 cursor-pointer"
                      title="Settings"
                      aria-label="Settings"
                    >
                      <Settings size={16} />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </aside>
          {!isMobileFullScorecard && renderMobileBottomNav()}
        </div>
      )}

      {/* Native <dialog> Modals (lazy-loaded on demand) */}
      <Suspense fallback={null}>
        {uploadOpen && (
          <UploadPgnDialog
            open={uploadOpen}
            defaultCollection={uploadDefaultCollection}
            usernames={profile.usernames}
            onClose={() => setUploadOpen(false)}
            onImport={handleImportGames}
          />
        )}

        {settingsOpen && (
          <SettingsDialog
            open={settingsOpen}
            profile={profile}
            onClose={() => setSettingsOpen(false)}
            onSaveProfile={handleSaveProfile}
            onBackupImported={reloadFromDb}
          />
        )}

        {startupGreetingOpen && (
          <StartupBlunderDialog
            open={startupGreetingOpen}
            brief={startupBrief}
            boardTheme={profile.boardTheme}
            showOnStartup={profile.showStartupGreeting !== false}
            onStartWarmup={() => {
              setStartupGreetingOpen(false);
              if (!startupBrief || startupBrief.topItems.length === 0) return;
              launchCrossGameSession(
                {
                  title: 'Startup Blunder Warmup',
                  subtitle: `${startupBrief.topItems.length} highest-impact due mistake${startupBrief.topItems.length === 1 ? '' : 's'} from My Games`,
                  items: startupBrief.topItems,
                },
                'analysis',
              );
            }}
            onStartSingle={() => {
              setStartupGreetingOpen(false);
              if (!startupBrief || startupBrief.topItems.length === 0) return;
              const top = startupBrief.topItems[0];
              launchCrossGameSession(
                {
                  title: 'Startup Blunder Fix',
                  subtitle: `${top.gameTitle} · ${top.opening}`,
                  items: [top],
                },
                'analysis',
              );
            }}
            onDismiss={() => setStartupGreetingOpen(false)}
            onToggleShowOnStartup={(enabled) => {
              handleSaveProfile({ ...profile, showStartupGreeting: enabled });
            }}
          />
        )}
      </Suspense>
    </div>
  );
}

export default App;
