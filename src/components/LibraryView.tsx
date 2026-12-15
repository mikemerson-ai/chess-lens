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
      <div className="p-3.5 border-b border-[var(--border-subtle)] flex flex-col gap-2.5 safe-top">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {isMyGames ? (
              <Trophy size={16} className="text-[#81b64c]" />
            ) : (
              <BookOpen size={16} className="text-[#7fb2db]" />
            )}
            <div>
              <h2 className="text-sm font-extrabold m-0">
                {isMyGames ? 'My Games' : 'Study PGNs'}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] m-0">
                {isMyGames
                  ? 'Reviewed games here power My Improvement'
                  : 'Master games & openings — separate from your personal stats'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenUpload(collection)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#81b64c] text-white text-xs font-bold hover:brightness-105 shrink-0"
          >
            <Upload size={13} />
            Upload PGN
          </button>
        </div>

        {/* Search */}
        <div className="relative">
          <Search
            size={14}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search player, opening, or event..."
            className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-8 pr-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#81b64c]"
          />
        </div>
      </div>

      {/* Game List */}
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border-strong)] p-6 text-center flex flex-col items-center gap-2.5">
            <p className="text-xs text-[var(--text-muted)] m-0">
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
                className="btn-review-green px-4 py-2 rounded-lg text-xs cursor-pointer"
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
                className={`group rounded-lg border p-3 cursor-pointer transition flex flex-col gap-1.5 ${
                  active
                    ? 'border-[#81b64c] bg-[#81b64c]/12'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex flex-col gap-0.5">
                    <div className="text-xs font-bold truncate">
                      <span className="inline-block w-2 h-2 rounded-xs bg-[#f0efe9] border border-black/40 mr-1.5" />
                      {game.headers.white}{' '}
                      {game.headers.whiteElo && (
                        <span className="text-[var(--text-muted)] font-normal">
                          ({game.headers.whiteElo})
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-bold truncate">
                      <span className="inline-block w-2 h-2 rounded-xs bg-[#262421] border border-white/30 mr-1.5" />
                      {game.headers.black}{' '}
                      {game.headers.blackElo && (
                        <span className="text-[var(--text-muted)] font-normal">
                          ({game.headers.blackElo})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-1.5 py-0.5 rounded bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-[11px] font-mono-chess font-bold">
                      {game.headers.result}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteGame(game.id);
                      }}
                      className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-[#ca3431]/20 hover:text-[#ff7769] text-[var(--text-muted)] transition"
                      title="Delete game"
                      aria-label="Delete game"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] pt-0.5">
                  <span className="truncate max-w-[190px]">{opening}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span>{Math.ceil(game.plies.length / 2)} moves</span>
                    {acc !== null ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#81b64c]/20 text-[#81b64c] font-bold font-mono-chess">
                        <Star size={10} fill="currentColor" />
                        {acc.toFixed(1)}%
                      </span>
                    ) : (
                      <span className="text-[10px] italic">Not reviewed</span>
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
