import type { ChessGameRecord } from '../types/chess';
import { parsePgnDocuments } from '../engine/pgnParser';

export type SyncPlatform = 'chesscom' | 'lichess';

export interface SyncGamesResult {
  newGames: ChessGameRecord[];
  skippedDuplicates: number;
  totalFetched: number;
}

function gameFingerprint(g: ChessGameRecord): string {
  const moveSig = g.plies
    .slice(0, 14)
    .map((p) => p.uci)
    .join(',');
  return [
    (g.headers.white || '').trim().toLowerCase(),
    (g.headers.black || '').trim().toLowerCase(),
    (g.headers.date || '').trim(),
    (g.headers.result || '').trim(),
    moveSig,
  ].join('|');
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 12_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    throw new Error(
      isAbort
        ? 'Sync request timed out. Please try again.'
        : 'Network error contacting the chess server.',
    );
  } finally {
    clearTimeout(timer);
  }
}

async function fetchChessComPgns(username: string, limit: number): Promise<string[]> {
  const cleanUser = username.trim().toLowerCase();
  const archResp = await fetchWithTimeout(
    `https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/archives`,
  );
  if (archResp.status === 404) {
    throw new Error(`Chess.com player "${username.trim()}" was not found.`);
  }
  if (!archResp.ok) {
    throw new Error(`Chess.com API error (HTTP ${archResp.status}).`);
  }

  const archData = (await archResp.json()) as { archives?: string[] };
  const archives = (archData.archives || []).slice(-3).reverse(); // newest months first
  if (archives.length === 0) return [];

  const pgns: string[] = [];
  for (const monthUrl of archives) {
    if (pgns.length >= limit) break;
    const resp = await fetchWithTimeout(monthUrl);
    if (!resp.ok) continue;
    const data = (await resp.json()) as { games?: { pgn?: string; rules?: string }[] };
    const monthGames = (data.games || []).slice().reverse(); // newest first
    for (const g of monthGames) {
      if (g.rules && g.rules !== 'chess') continue; // skip variants (chess960, bughouse, etc.)
      if (g.pgn && g.pgn.trim()) {
        pgns.push(g.pgn.trim());
        if (pgns.length >= limit) break;
      }
    }
  }
  return pgns;
}

async function fetchLichessPgnBundle(username: string, limit: number): Promise<string> {
  const cleanUser = username.trim();
  const url = `https://lichess.org/api/games/user/${encodeURIComponent(
    cleanUser,
  )}?max=${limit}&clocks=true&opening=true&perfType=bullet,blitz,rapid,classical,correspondence`;
  const resp = await fetchWithTimeout(url, {
    headers: { Accept: 'application/x-chess-pgn' },
  });
  if (resp.status === 404) {
    throw new Error(`Lichess player "${cleanUser}" was not found.`);
  }
  if (resp.status === 429) {
    throw new Error('Lichess rate limit reached. Please wait a minute and try again.');
  }
  if (!resp.ok) {
    throw new Error(`Lichess API error (HTTP ${resp.status}).`);
  }
  return (await resp.text()).trim();
}

/**
 * Fetch recent standard chess games from Chess.com or Lichess, parse them into My Games,
 * and deduplicate against games already in IndexedDB.
 */
export async function syncRecentGamesFromPlatform(
  platform: SyncPlatform,
  username: string,
  existingGames: ChessGameRecord[],
  knownUsernames: string[],
  limit = 20,
): Promise<SyncGamesResult> {
  const cleanUser = username.trim();
  if (!cleanUser) {
    throw new Error('Enter your Chess.com or Lichess username first.');
  }

  const mergedUsernames = Array.from(
    new Set([cleanUser, ...knownUsernames].map((u) => u.trim()).filter(Boolean)),
  );

  let rawPgn = '';
  if (platform === 'chesscom') {
    const pgns = await fetchChessComPgns(cleanUser, limit);
    rawPgn = pgns.join('\n\n');
  } else {
    rawPgn = await fetchLichessPgnBundle(cleanUser, limit);
  }

  if (!rawPgn.trim()) {
    return { newGames: [], skippedDuplicates: 0, totalFetched: 0 };
  }

  const parsed = parsePgnDocuments(rawPgn, 'my-games', mergedUsernames);
  const existingSet = new Set(
    existingGames.filter((g) => g.collection === 'my-games').map(gameFingerprint),
  );

  const newGames: ChessGameRecord[] = [];
  let skippedDuplicates = 0;

  for (const g of parsed) {
    const fp = gameFingerprint(g);
    if (existingSet.has(fp)) {
      skippedDuplicates++;
    } else {
      existingSet.add(fp);
      newGames.push(g);
    }
  }

  return {
    newGames,
    skippedDuplicates,
    totalFetched: parsed.length,
  };
}
