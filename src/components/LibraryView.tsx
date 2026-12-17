import React, { useMemo, useState } from 'react';
import { BookOpen, Search, Star, Trash2, Trophy, Upload } from 'lucide-react';
import type { ChessGameRecord, GameCollection } from '../types/chess';

interface LibraryViewProps {
  collection: GameCollection;
  games: ChessGameRecord[];
  activeGameId: string | null;
  onSelectGame: (game: ChessGameRecord) => void;
  onDeleteGame: (id: string) => void;
  onOpenUpload: (collection: GameCollection) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  collection,
  games,
  activeGameId,
  onSelectGame,
  onDeleteGame,
  onOpenUpload,
}) => {
  const [query, setQuery] = useState('');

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
          <button
            type="button"
            onClick={() => onOpenUpload(collection)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-[900px]:px-3.5 min-[900px]:py-2 rounded-md min-[900px]:rounded-lg bg-[#81b64c] text-white text-xs min-[900px]:text-sm font-bold hover:brightness-105 shrink-0 cursor-pointer"
          >
            <Upload size={14} />
            Upload PGN
          </button>
        </div>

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
