import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BookMoveOption, ChessGameRecord, SideColor } from '../types/chess';
import { applyUciMove } from '../engine/pgnParser';
import { playChessSound } from '../utils/sounds';

export interface OpeningDrillState {
  mode: 'line' | 'deviation';
  gameId: string;
  side: SideColor;
  title: string;
  /** For 'line' mode: index into game.plies (0..maxPlies). For 'deviation': fixed single quiz. */
  stepIndex: number;
  maxPlies: number;
  fen: string;
  lastMove: { from: string; to: string } | null;
  hintActive: boolean;
  hadMissOnStep: boolean;
  userMovesTotal: number;
  userMovesClean: number;
  userMovesCompleted: number;
  status: 'prompt' | 'waiting-opponent' | 'try-again' | 'revealed' | 'complete';
  message: string;
  coachNote?: string;
  revealArrow?: { from: string; to: string };
  /** Only populated in 'deviation' mode */
  deviationPly?: number;
  deviationPlayedSan?: string;
  deviationBookMoves?: BookMoveOption[];
}

interface UseOpeningDrillOptions {
  activeGame: ChessGameRecord | null;
  soundEnabled: boolean;
  onOrientBoard: (side: SideColor) => void;
}

export function useOpeningDrill({
  activeGame,
  soundEnabled,
  onOrientBoard,
}: UseOpeningDrillOptions) {
  const [drill, setDrill] = useState<OpeningDrillState | null>(null);

  const stopOpeningDrill = useCallback(() => {
    setDrill(null);
  }, []);

  // Auto-clear if active game changes away from drilled game
  useEffect(() => {
    if (drill && (!activeGame || activeGame.id !== drill.gameId)) {
      setDrill(null);
    }
  }, [activeGame, drill]);

  // Auto-play opponent replies in 'line' mode
  useEffect(() => {
    if (!drill || drill.mode !== 'line' || drill.status !== 'waiting-opponent' || !activeGame) {
      return;
    }
    const nextPly = activeGame.plies[drill.stepIndex];
    if (!nextPly || drill.stepIndex >= drill.maxPlies) {
      setDrill((prev) =>
        prev
          ? {
              ...prev,
              status: 'complete',
              message: `Line complete! You recalled ${prev.userMovesClean} of ${prev.userMovesTotal} moves cleanly.`,
            }
          : null,
      );
      return;
    }

    const timer = setTimeout(() => {
      if (soundEnabled) {
        playChessSound(nextPly.isCheck ? 'check' : nextPly.isCapture ? 'capture' : 'move');
      }
      const nextIndex = drill.stepIndex + 1;
      const done = nextIndex >= drill.maxPlies;
      setDrill((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          stepIndex: nextIndex,
          fen: nextPly.fenAfter,
          lastMove: { from: nextPly.from, to: nextPly.to },
          hintActive: false,
          hadMissOnStep: false,
          revealArrow: undefined,
          status: done ? 'complete' : 'prompt',
          message: done
            ? `Line complete! You recalled ${prev.userMovesClean} of ${prev.userMovesTotal} moves cleanly.`
            : `Opponent played ${nextPly.san}. Play ${prev.side === 'white' ? 'White' : 'Black'}'s next move from memory.`,
          coachNote: nextPly.pgnComment || prev.coachNote,
        };
      });
    }, 420);

    return () => clearTimeout(timer);
  }, [drill, activeGame, soundEnabled]);

  const startLineDrill = useCallback(
    (side: SideColor, options?: { fullGame?: boolean; startFromPly?: number }) => {
      if (!activeGame || activeGame.plies.length === 0) return;
      const startIndex = Math.max(
        0,
        Math.min(activeGame.plies.length - 1, options?.startFromPly ?? 0),
      );
      const cap =
        options?.fullGame || activeGame.collection === 'study-pgns'
          ? activeGame.plies.length
          : 20;
      const maxPlies = Math.min(activeGame.plies.length, Math.max(startIndex + 1, cap));
      const userMovesTotal = activeGame.plies
        .slice(startIndex, maxPlies)
        .filter((p) => p.color === side).length;
      if (userMovesTotal === 0) return;

      const firstPly = activeGame.plies[startIndex];
      const prevPly = startIndex > 0 ? activeGame.plies[startIndex - 1] : null;
      const waitingOpponent = firstPly.color !== side;
      const isStudy = activeGame.collection === 'study-pgns';

      onOrientBoard(side);
      setDrill({
        mode: 'line',
        gameId: activeGame.id,
        side,
        title:
          activeGame.review?.openingName ||
          activeGame.headers.opening ||
          `${activeGame.headers.white} vs ${activeGame.headers.black}`,
        stepIndex: startIndex,
        maxPlies,
        fen: firstPly.fenBefore,
        lastMove: prevPly ? { from: prevPly.from, to: prevPly.to } : null,
        hintActive: false,
        hadMissOnStep: false,
        userMovesTotal,
        userMovesClean: 0,
        userMovesCompleted: 0,
        status: waitingOpponent ? 'waiting-opponent' : 'prompt',
        message: waitingOpponent
          ? 'Opponent is playing the next move...'
          : isStudy
            ? `Guess ${side === 'white' ? 'White' : 'Black'}'s study move on the board.`
            : `Play ${side === 'white' ? 'White' : 'Black'}'s opening move from memory.`,
        coachNote: prevPly?.pgnComment,
      });
    },
    [activeGame, onOrientBoard],
  );

  const startDeviationDrill = useCallback(() => {
    const dev = activeGame?.review?.firstDeviation;
    if (!activeGame || !dev || dev.bookMoves.length === 0) return;
    const plyObj = activeGame.plies[dev.ply - 1];
    if (!plyObj) return;
    const prevPly = dev.ply > 1 ? activeGame.plies[dev.ply - 2] : undefined;

    onOrientBoard(dev.color);
    setDrill({
      mode: 'deviation',
      gameId: activeGame.id,
      side: dev.color,
      title: dev.openingName || activeGame.review?.openingName || 'Opening Deviation',
      stepIndex: dev.ply - 1,
      maxPlies: dev.ply,
      fen: plyObj.fenBefore,
      lastMove: prevPly ? { from: prevPly.from, to: prevPly.to } : null,
      hintActive: false,
      hadMissOnStep: false,
      userMovesTotal: 1,
      userMovesClean: 0,
      userMovesCompleted: 0,
      status: 'prompt',
      message: `On move ${dev.moveNumber}${dev.color === 'white' ? '.' : '...'} you played ${dev.playedSan}. Play an established book move instead.`,
      deviationPly: dev.ply,
      deviationPlayedSan: dev.playedSan,
      deviationBookMoves: dev.bookMoves,
    });
  }, [activeGame, onOrientBoard]);

  const requestHint = useCallback(() => {
    setDrill((prev) => (prev ? { ...prev, hintActive: true, hadMissOnStep: true } : null));
  }, []);

  const revealMove = useCallback(() => {
    if (!drill || !activeGame) return;

    if (drill.mode === 'deviation') {
      const topBook = drill.deviationBookMoves?.[0];
      if (!topBook) return;
      const applied = applyUciMove(drill.fen, topBook.uci);
      if (!applied) return;
      if (soundEnabled) playChessSound('move');
      const altList = (drill.deviationBookMoves || [])
        .slice(0, 3)
        .map((b) => b.san)
        .join(', ');
      setDrill((prev) =>
        prev
          ? {
              ...prev,
              fen: applied.fen,
              lastMove: { from: applied.from, to: applied.to },
              hintActive: false,
              hadMissOnStep: true,
              status: 'complete',
              revealArrow: { from: applied.from, to: applied.to },
              message: `Main book move was ${topBook.san}. Established choices here: ${altList}.`,
            }
          : null,
      );
      return;
    }

    const expected = activeGame.plies[drill.stepIndex];
    if (!expected) return;
    if (soundEnabled) playChessSound('move');
    const nextIndex = drill.stepIndex + 1;
    const done = nextIndex >= drill.maxPlies;
    const nextIsOpponent = !done && activeGame.plies[nextIndex]?.color !== drill.side;

    setDrill((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        stepIndex: nextIndex,
        fen: expected.fenAfter,
        lastMove: { from: expected.from, to: expected.to },
        hintActive: false,
        hadMissOnStep: false,
        userMovesCompleted: prev.userMovesCompleted + 1,
        revealArrow: { from: expected.from, to: expected.to },
        status: done ? 'complete' : nextIsOpponent ? 'waiting-opponent' : 'prompt',
        message: done
          ? `Line complete! You recalled ${prev.userMovesClean} of ${prev.userMovesTotal} moves cleanly.`
          : `Study line move was ${expected.san}.`,
        coachNote: expected.pgnComment,
      };
    });
  }, [drill, activeGame, soundEnabled]);

  const handleMove = useCallback(
    (uci: string): boolean => {
      if (!drill || !activeGame) return false;
      if (drill.status === 'waiting-opponent' || drill.status === 'complete') return true;

      if (drill.mode === 'deviation') {
        const bookMoves = drill.deviationBookMoves || [];
        const matched = bookMoves.find((b) => b.uci === uci);
        const applied = applyUciMove(drill.fen, uci);
        if (!applied) return true;

        if (matched) {
          if (soundEnabled) playChessSound('success');
          const clean = !drill.hadMissOnStep && !drill.hintActive;
          const total = matched.total || 0;
          const statsNote =
            total > 0
              ? ` (${total.toLocaleString()} master/explorer games)`
              : '';
          setDrill((prev) =>
            prev
              ? {
                  ...prev,
                  fen: applied.fen,
                  lastMove: { from: applied.from, to: applied.to },
                  hintActive: false,
                  userMovesClean: prev.userMovesClean + (clean ? 1 : 0),
                  userMovesCompleted: 1,
                  status: 'complete',
                  revealArrow: { from: applied.from, to: applied.to },
                  message: `Great recall! ${matched.san} is a solid book move${statsNote}.`,
                }
              : null,
          );
        } else {
          if (soundEnabled) playChessSound('error');
          setDrill((prev) =>
            prev
              ? {
                  ...prev,
                  hadMissOnStep: true,
                  status: 'try-again',
                  message:
                    applied.san === prev.deviationPlayedSan
                      ? `${applied.san} is the off-book move from your game. Try an established book choice or tap Hint.`
                      : `${applied.san} isn't among the main book replies here. Try again or tap Hint.`,
                }
              : null,
          );
        }
        return true;
      }

      // 'line' mode
      const expected = activeGame.plies[drill.stepIndex];
      if (!expected) return true;
      const applied = applyUciMove(drill.fen, uci);
      if (!applied) return true;

      const isMain = uci === expected.uci;
      const matchedVariation = expected.pgnVariations?.find((v) => v.uciMoves[0] === uci);

      if (isMain || matchedVariation) {
        if (soundEnabled) playChessSound('success');
        const clean = !drill.hadMissOnStep && !drill.hintActive;
        const nextIndex = drill.stepIndex + 1;
        const done = nextIndex >= drill.maxPlies;
        const nextIsOpponent = !done && activeGame.plies[nextIndex]?.color !== drill.side;

        setDrill((prev) => {
          if (!prev) return null;
          const nextClean = prev.userMovesClean + (clean ? 1 : 0);
          const nextCompleted = prev.userMovesCompleted + 1;
          return {
            ...prev,
            stepIndex: nextIndex,
            fen: expected.fenAfter,
            lastMove: { from: expected.from, to: expected.to },
            hintActive: false,
            hadMissOnStep: false,
            userMovesClean: nextClean,
            userMovesCompleted: nextCompleted,
            revealArrow: undefined,
            status: done ? 'complete' : nextIsOpponent ? 'waiting-opponent' : 'prompt',
            message: done
              ? `Line complete! You recalled ${nextClean} of ${prev.userMovesTotal} moves cleanly.`
              : isMain
                ? `Correct: ${expected.san}!`
                : `${applied.san} is a saved study variation! Continuing main line (${expected.san}).`,
            coachNote: expected.pgnComment || matchedVariation?.comment,
          };
        });
      } else {
        if (soundEnabled) playChessSound('error');
        setDrill((prev) =>
          prev
            ? {
                ...prev,
                hadMissOnStep: true,
                status: 'try-again',
                message: `${applied.san} isn't the move in this line. Try again or tap Hint.`,
              }
            : null,
        );
      }
      return true;
    },
    [drill, activeGame, soundEnabled],
  );

  const hintSquare = useMemo<string | null>(() => {
    if (!drill || !drill.hintActive || !activeGame) return null;
    if (drill.mode === 'deviation') {
      const top = drill.deviationBookMoves?.[0]?.uci;
      return top && top.length >= 2 ? top.slice(0, 2) : null;
    }
    const expected = activeGame.plies[drill.stepIndex];
    return expected ? expected.from : null;
  }, [drill, activeGame]);

  return {
    openingDrill: drill,
    openingDrillHintSquare: hintSquare,
    startLineDrill,
    startDeviationDrill,
    stopOpeningDrill,
    requestOpeningDrillHint: requestHint,
    revealOpeningDrillMove: revealMove,
    handleOpeningDrillMove: handleMove,
  };
}
