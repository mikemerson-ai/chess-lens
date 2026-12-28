import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Loader2, RefreshCw, Search, Star, Trash2, Trophy, Upload } from 'lucide-react';
import type { ChessGameRecord, GameCollection } from '../types/chess';
import type { SyncGamesResult, SyncPlatform } from '../services/gameSync';

interface LibraryViewProps {
  collection: GameCollection;
  games: ChessGameRecord[];
  activeGameId: string | null;
  usernames?: string[];
  onSelectGame: (game: ChessGameRecord) => void;
  onDeleteGame: (id: string) => void;
  onOpenUpload: (collection: GameCollection) => void;
  onSyncPlatform?: (
    platform: SyncPlatform,
    username: string,
    limit: number,
  ) => Promise<SyncGamesResult>;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  collection,
  games,
  activeGameId,
  usernames = [],
  onSelectGame,
  onDeleteGame,
  onOpenUpload,
  onSyncPlatform,
}) => {
  const [query, setQuery] = useState('');
  const [syncOpen, setSyncOpen] = useState(false);
  const [platform, setPlatform] = useState<SyncPlatform>('chesscom');
  const [syncUsername, setSyncUsername] = useState(usernames[0] || '');
  const [syncLimit, setSyncLimit] = useState<number>(20);
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncMessage, setSyncMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!syncUsername && usernames[0]) {
      setSyncUsername(usernames[0]);
    }
  }, [usernames, syncUsername]);

  const handleRunSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSyncPlatform || syncLoading) return;
    setSyncLoading(true);
    setSyncMessage(null);
    try {
      const res = await onSyncPlatform(platform, syncUsername, syncLimit);
      if (res.totalFetched === 0) {
        setSyncMessage({
          kind: 'err',
          text: `No standard chess games found for "${syncUsername.trim()}" on ${
            platform === 'chesscom' ? 'Chess.com' : 'Lichess'
          }.`,
        });
      } else if (res.newGames.length === 0) {
        setSyncMessage({
          kind: 'ok',
          text: `Already up to date (${res.skippedDuplicates} recent game${
            res.skippedDuplicates === 1 ? '' : 's'
          } already in My Games).`,
        });
      } else {
        setSyncMessage({
          kind: 'ok',
          text: `Imported ${res.newGames.length} new game${res.newGames.length === 1 ? '' : 's'}${
            res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} duplicates skipped)` : ''
          }.`,
        });
      }
    } catch (err: any) {
      setSyncMessage({
        kind: 'err',
        text: err?.message || 'Could not sync games right now.',
      });
    } finally {
      setSyncLoading(false);
    }
  };

  const filtered = useMemo(() => {
    const list = games.filter((g) => g.collection === collection);
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (g) =>
        g.headers.white.toLowerCase().includes(q) ||
        g.headers.black.toLowerCase().includes(q) ||
        (g.review?.openingName || g.headers.opening || '').toLowerCase().includes(q) ||
        (g.headers.event || '').toLowerCase().includes(q),
    );
  }, [games, collection, query]);

  const isMyGames = collection === 'my-games';

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header */}
      <div className="p-3.5 min-[900px]:p-5 border-b border-[var(--border-subtle)] flex flex-col gap-2.5 min-[900px]:gap-3.5 safe-top">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {isMyGames ? (
              <Trophy size={18} className="text-[#81b64c] shrink-0" />
            ) : (
              <BookOpen size={18} className="text-[#7fb2db] shrink-0" />
            )}
            <div>
              <h2 className="text-sm min-[900px]:text-base font-extrabold m-0">
                {isMyGames ? 'My Games' : 'Study PGNs'}
              </h2>
              <p className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)] m-0 mt-0.5">
                {isMyGames
                  ? 'Reviewed games here power My Improvement'
                  : 'Master games & openings — separate from your personal stats'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isMyGames && onSyncPlatform && (
              <button
                type="button"
                onClick={() => {
                  setSyncOpen((prev) => !prev);
                  setSyncMessage(null);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-[900px]:px-3 min-[900px]:py-2 rounded-md min-[900px]:rounded-lg border text-xs min-[900px]:text-sm font-bold transition cursor-pointer ${
                  syncOpen
                    ? 'border-[#26c2a3] bg-[#26c2a3]/18 text-[#4cd9bc]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                }`}
                title="Sync recent games from Chess.com or Lichess"
              >
                <RefreshCw size={13} className={syncLoading ? 'animate-spin' : ''} />
                <span>Sync</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenUpload(collection)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-[900px]:px-3.5 min-[900px]:py-2 rounded-md min-[900px]:rounded-lg bg-[#81b64c] text-white text-xs min-[900px]:text-sm font-bold hover:brightness-105 shrink-0 cursor-pointer"
            >
              <Upload size={14} />
              Upload
            </button>
          </div>
        </div>

        {/* Collapsible Chess.com / Lichess Sync Panel (My Games only) */}
        {isMyGames && syncOpen && onSyncPlatform && (
          <form
            onSubmit={handleRunSync}
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 flex flex-col gap-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-0.5">
                <button
                  type="button"
                  onClick={() => setPlatform('chesscom')}
                  className={`px-2.5 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
                    platform === 'chesscom'
                      ? 'bg-[#81b64c] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Chess.com
                </button>
                <button
                  type="button"
                  onClick={() => setPlatform('lichess')}
                  className={`px-2.5 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
                    platform === 'lichess'
                      ? 'bg-[#81b64c] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Lichess
                </button>
              </div>
              <select
                value={syncLimit}
                onChange={(e) => setSyncLimit(Number(e.target.value))}
                aria-label="Number of recent games to sync"
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)] focus:outline-none focus:border-[#81b64c]"
              >
                <option value={10}>Last 10</option>
                <option value={20}>Last 20</option>
                <option value={40}>Last 40</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={syncUsername}
                onChange={(e) => setSyncUsername(e.target.value)}
                placeholder={
                  platform === 'chesscom' ? 'Chess.com username...' : 'Lichess username...'
                }
                disabled={syncLoading}
                className="flex-1 min-w-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#81b64c]"
              />
              <button
                type="submit"
                disabled={syncLoading || !syncUsername.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#81b64c] text-white text-xs font-bold hover:brightness-105 disabled:opacity-50 shrink-0 cursor-pointer"
              >
                {syncLoading ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <RefreshCw size={13} />
                )}
                <span>{syncLoading ? 'Syncing...' : 'Fetch'}</span>
              </button>
            </div>

            {syncMessage && (
              <div
                className={`text-[11px] leading-snug ${
                  syncMessage.kind === 'ok' ? 'text-[#9ad162]' : 'text-[#ff7769]'
                }`}
              >
                {syncMessage.text}
              </div>
            )}
          </form>
        )}

        {/* Search */}
        <div className="relative">
          <Search
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search player, opening, or event..."
            className="w-full rounded-md min-[900px]:rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-9 pr-3 py-1.5 min-[900px]:py-2 text-xs min-[900px]:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#81b64c]"
          />
        </div>
      </div>

      {/* Game List */}
      <div className="flex-1 overflow-y-auto p-3 min-[900px]:p-4 flex flex-col gap-2 min-[900px]:gap-2.5">
        {filtered.length === 0 ? (
          <div className="rounded-lg min-[900px]:rounded-xl border border-dashed border-[var(--border-strong)] p-6 min-[900px]:p-8 text-center flex flex-col items-center gap-3">
            <p className="text-xs min-[900px]:text-sm text-[var(--text-muted)] m-0 text-prose">
              {query
                ? 'No games match your search.'
                : isMyGames
                  ? 'No personal games yet. Upload a .pgn file to start reviewing!'
                  : 'No Study PGNs yet. Upload master games or opening lines to analyze move by move.'}
            </p>
            {!query && (
              <button
                type="button"
                onClick={() => onOpenUpload(collection)}
                className="btn-review-green px-4 py-2 min-[900px]:px-5 min-[900px]:py-2.5 rounded-lg text-xs min-[900px]:text-sm cursor-pointer"
              >
                Upload PGN
              </button>
            )}
          </div>
        ) : (
          filtered.map((game) => {
            const active = game.id === activeGameId;
            const userSide = game.userSide === 'black' ? 'black' : 'white';
            const acc = game.review
              ? userSide === 'white'
                ? game.review.white.accuracy
                : game.review.black.accuracy
              : null;
            const opening = game.review?.openingName || game.headers.opening || 'Chess Game';

            return (
              <div
                key={game.id}
                onClick={() => onSelectGame(game)}
                className={`group rounded-lg min-[900px]:rounded-xl border p-3 min-[900px]:p-4 cursor-pointer transition flex flex-col gap-1.5 min-[900px]:gap-2 ${
                  active
                    ? 'border-[#81b64c] bg-[#81b64c]/12'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex flex-col gap-0.5 min-[900px]:gap-1">
                    <div className="text-xs min-[900px]:text-sm font-bold truncate">
                      <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#f0efe9] border border-black/40 mr-2 align-middle" />
                      {game.headers.white}{' '}
                      {game.headers.whiteElo && (
                        <span className="text-[var(--text-muted)] font-normal">
                          ({game.headers.whiteElo})
                        </span>
                      )}
                    </div>
                    <div className="text-xs min-[900px]:text-sm font-bold truncate">
                      <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#262421] border border-white/30 mr-2 align-middle" />
                      {game.headers.black}{' '}
                      {game.headers.blackElo && (
                        <span className="text-[var(--text-muted)] font-normal">
                          ({game.headers.blackElo})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-[11px] min-[900px]:text-xs font-mono-chess font-bold">
                      {game.headers.result}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteGame(game.id);
                      }}
                      className="p-1.5 rounded opacity-0 group-hover:opacity-100 hover:bg-[#ca3431]/20 hover:text-[#ff7769] text-[var(--text-muted)] transition cursor-pointer"
                      title="Delete game"
                      aria-label="Delete game"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] min-[900px]:text-xs text-[var(--text-muted)] pt-0.5">
                  <span className="truncate min-w-0 flex-1">{opening}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span>{Math.ceil(game.plies.length / 2)} moves</span>
                    {acc !== null ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#81b64c]/20 text-[#81b64c] font-bold font-mono-chess">
                        <Star size={11} fill="currentColor" />
                        {acc.toFixed(1)}%
                      </span>
                    ) : (
                      <span className="text-[10px] min-[900px]:text-xs italic">Not reviewed</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
