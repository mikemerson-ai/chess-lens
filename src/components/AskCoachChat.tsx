import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Cpu,
  Loader2,
  MessageCircleQuestion,
  SendHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AnalyzedMove } from '../types/chess';
import type { CoachChatMessage } from '../services/aiCoach';

interface AskCoachChatProps {
  open: boolean;
  onToggleOpen: () => void;
  aiCoachReady: boolean;
  messages: CoachChatMessage[];
  loading: boolean;
  error: string | null;
  activeMove: AnalyzedMove | null;
  hasExplainedMove?: boolean;
  onExplainMove?: () => void;
  exploreSans: string[];
  onAsk: (question: string) => void;
  onClear: () => void;
}

export const AskCoachChat: React.FC<AskCoachChatProps> = ({
  open,
  onToggleOpen,
  aiCoachReady,
  messages,
  loading,
  error,
  activeMove,
  hasExplainedMove,
  onExplainMove,
  exploreSans,
  onAsk,
  onClear,
}) => {
  const [input, setInput] = useState('');
  const [moveHintNotice, setMoveHintNotice] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  useEffect(() => {
    if (exploreSans.length > 0) {
      setMoveHintNotice(false);
    }
  }, [exploreSans]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;
    setInput('');
    setMoveHintNotice(false);
    onAsk(trimmed);
  };

  const exploreLineText = exploreSans.join(' ');
  const altMoveSan =
    exploreSans.length === 0 &&
    activeMove?.topLines[1]?.pvSan[0] &&
    activeMove.topLines[1].pvSan[0] !== activeMove.san
      ? activeMove.topLines[1].pvSan[0]
      : null;

  return (
    <div
      className={`rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden flex flex-col ${
        open ? 'flex-1 min-h-0' : 'shrink-0'
      }`}
    >
      {/* Header toggle */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 min-[900px]:px-3.5 min-[900px]:py-2.5 bg-[var(--bg-sidebar)]/60 shrink-0">
        <button
          type="button"
          onClick={onToggleOpen}
          className="flex-1 flex items-center gap-2 text-left min-w-0 cursor-pointer"
        >
          {open ? (
            <ArrowLeft size={15} className="text-[#7fb2db] shrink-0" />
          ) : (
            <MessageCircleQuestion size={15} className="text-[#7fb2db] shrink-0" />
          )}
          <span className="text-xs min-[900px]:text-sm font-bold text-[var(--text-primary)] truncate">
            {open ? 'Ask Coach Why · Back to Moves' : 'Ask Coach Why'}
          </span>
          {exploreSans.length > 0 && !open && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#26c2a3]/20 text-[#26c2a3] border border-[#26c2a3]/35 truncate">
              Why not {exploreSans[0]}?
            </span>
          )}
          {messages.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#5c8bb0]/20 text-[#7fb2db]">
              {Math.ceil(messages.length / 2)}
            </span>
          )}
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && open && (
            <button
              type="button"
              onClick={onClear}
              className="p-1.5 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] cursor-pointer"
              title="Clear chat"
              aria-label="Clear chat"
            >
              <Trash2 size={13} />
            </button>
          )}
          {!open && (
            <button
              type="button"
              onClick={onToggleOpen}
              className="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] cursor-pointer"
              aria-label="Expand Ask Coach"
            >
              <ChevronDown size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Collapsed 1-click board-move CTA when user played an exploratory move */}
      {!open && exploreSans.length > 0 && aiCoachReady && (
        <div className="px-3 py-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 bg-[#26c2a3]/8">
          <span className="text-[11px] text-[var(--text-secondary)] truncate">
            Played{' '}
            <strong className="font-mono-chess text-[var(--text-primary)]">{exploreLineText}</strong>{' '}
            on board
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              onToggleOpen();
              onAsk(`Why not ${exploreLineText}?`);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#26c2a3]/20 text-[#26c2a3] border border-[#26c2a3]/40 text-[11px] font-bold hover:bg-[#26c2a3]/30 transition shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Sparkles size={11} />
            Ask Why Not
          </button>
        </div>
      )}

      {/* Expanded Body — takes full available height so mobile keyboards & 13" laptops never clip */}
      {open && (
        <div className="flex-1 min-h-0 p-3 min-[900px]:p-3.5 border-t border-[var(--border-subtle)] flex flex-col gap-2.5">
          {!aiCoachReady ? (
            <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Set <code className="font-mono-chess text-[var(--text-primary)]">VITE_GEMINI_API_KEY</code>{' '}
              in your <code className="font-mono-chess text-[var(--text-primary)]">.env</code> file to
              enable AI Coach explanations and follow-up questions.
            </div>
          ) : (
            <>
              {/* Board-move-as-question highlighted CTA */}
              {exploreSans.length > 0 && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => onAsk(`Why not ${exploreLineText}?`)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#26c2a3]/15 border border-[#26c2a3]/40 text-left hover:bg-[#26c2a3]/22 transition cursor-pointer disabled:opacity-60 shrink-0"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] min-[900px]:text-xs font-bold text-[#4cd9bc] truncate">
                      Ask about your board move: &ldquo;Why not {exploreLineText}?&rdquo;
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      Verified with Stockfish before the coach answers
                    </div>
                  </div>
                  <Cpu size={14} className="text-[#4cd9bc] shrink-0" />
                </button>
              )}

              {/* Quick-ask chips */}
              <div className="flex flex-wrap gap-1.5 shrink-0">
                {activeMove && !hasExplainedMove && onExplainMove && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={onExplainMove}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#5c8bb0]/20 text-[#7fb2db] border border-[#5c8bb0]/40 hover:bg-[#5c8bb0]/30 transition cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles size={11} />
                    Explain {activeMove.san}
                  </button>
                )}
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => onAsk('What is the main plan here for the side to move?')}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] hover:border-[#81b64c]/60 hover:text-[var(--text-primary)] text-[var(--text-secondary)] transition cursor-pointer disabled:opacity-50"
                >
                  Explain the plan
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => onAsk('What is the main tactical or positional threat right now?')}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] hover:border-[#81b64c]/60 hover:text-[var(--text-primary)] text-[var(--text-secondary)] transition cursor-pointer disabled:opacity-50"
                >
                  What&apos;s the threat?
                </button>
                {altMoveSan ? (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => onAsk(`Why not ${altMoveSan} instead?`)}
                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] hover:border-[#26c2a3]/60 hover:text-[var(--text-primary)] text-[var(--text-secondary)] transition cursor-pointer disabled:opacity-50"
                  >
                    Why not {altMoveSan}?
                  </button>
                ) : (
                  exploreSans.length === 0 && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setMoveHintNotice(true);
                        inputRef.current?.focus();
                      }}
                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] hover:border-[#26c2a3]/60 hover:text-[var(--text-primary)] text-[var(--text-secondary)] transition cursor-pointer disabled:opacity-50"
                    >
                      Why not another move?
                    </button>
                  )
                )}
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => onAsk('Why is this pawn structure good or bad here?')}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] hover:border-[#81b64c]/60 hover:text-[var(--text-primary)] text-[var(--text-secondary)] transition cursor-pointer disabled:opacity-50"
                >
                  Pawn structure?
                </button>
              </div>

              {moveHintNotice && exploreSans.length === 0 && (
                <div className="text-[11px] text-[#4cd9bc] bg-[#26c2a3]/10 border border-[#26c2a3]/30 rounded-md px-2.5 py-1.5 shrink-0">
                  Tip: <strong>Play any move directly on the board</strong> to test it with Stockfish
                  and ask &ldquo;Why not?&rdquo;, or type a move below (e.g. &ldquo;Why not Bxe6?&rdquo;).
                </div>
              )}

              {/* Chat Thread */}
              <div
                ref={scrollRef}
                className="flex-1 min-h-[84px] overflow-y-auto flex flex-col gap-2 pr-0.5"
              >
                {messages.length === 0 && !loading && !error && (
                  <p className="text-[11px] text-[var(--text-muted)] m-0 leading-relaxed">
                    Tap a quick chip, play a candidate move on the board, or ask any question about
                    this position.
                  </p>
                )}

                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-1 ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`rounded-lg px-2.5 py-1.5 text-xs leading-relaxed max-w-[94%] ${
                        msg.role === 'user'
                          ? 'bg-[#5c8bb0]/20 border border-[#5c8bb0]/35 text-[var(--text-primary)] font-medium'
                          : 'bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-prose'
                      }`}
                    >
                      {msg.role === 'model' && (
                        <span className="inline-flex items-center gap-0.5 mr-1.5 px-1.5 py-0.5 rounded bg-[#81b64c]/18 text-[#81b64c] text-[9px] font-bold uppercase align-middle">
                          Coach
                        </span>
                      )}
                      {msg.text}
                    </div>
                    {msg.engineNote && (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-[10px] font-mono-chess text-[var(--text-muted)] max-w-[96%] truncate">
                        <Cpu size={10} className="text-[#81b64c] shrink-0" />
                        <span className="truncate">{msg.engineNote}</span>
                      </div>
                    )}
                  </div>
                ))}

                {loading && (
                  <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] px-1 py-0.5">
                    <Loader2 size={12} className="animate-spin text-[#81b64c]" />
                    <span>Checking position &amp; thinking...</span>
                  </div>
                )}

                {error && (
                  <div className="text-xs text-[#ff7769] bg-[#ca3431]/10 border border-[#ca3431]/30 rounded-md px-2.5 py-1.5">
                    {error}
                  </div>
                )}
              </div>

              {/* Input form */}
              <form onSubmit={handleSubmit} className="flex items-center gap-1.5 shrink-0 pt-0.5">
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder='Ask "Why not Bxe6?", "What’s my plan?"...'
                  disabled={loading}
                  className="flex-1 min-w-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-2.5 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#81b64c] disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={loading || !input.trim()}
                  className="p-2 rounded-lg bg-[#81b64c] text-white hover:brightness-105 disabled:opacity-45 cursor-pointer shrink-0"
                  aria-label="Send question to Coach"
                >
                  <SendHorizontal size={14} />
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
};
