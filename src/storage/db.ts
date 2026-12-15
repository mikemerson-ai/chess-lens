import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ChessGameRecord, UserProfile } from '../types/chess';
import type { LichessExplorerResult } from '../engine/openingBook';

interface ChessStudioDB extends DBSchema {
  games: {
    key: string;
    value: ChessGameRecord;
    indexes: { 'by-collection': string; 'by-created': number };
  };
  settings: {
    key: string;
    value: UserProfile;
  };
  explorerCache: {
    key: string;
    value: { fenKey: string; result: LichessExplorerResult; cachedAt: number };
  };
}

const DB_NAME = 'chess-review-studio-v1';
const DB_VERSION = 1;

export const DEFAULT_PROFILE: UserProfile = {
  usernames: [],
  defaultDepth: 'balanced',
  enableLichessExplorer: true,
  soundEnabled: true,
  boardTheme: 'classic-green',
};

let dbPromise: Promise<IDBPDatabase<ChessStudioDB>> | null = null;

function getDb(): Promise<IDBPDatabase<ChessStudioDB>> {
  if (!dbPromise) {
    dbPromise = openDB<ChessStudioDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('games')) {
          const store = db.createObjectStore('games', { keyPath: 'id' });
          store.createIndex('by-collection', 'collection');
          store.createIndex('by-created', 'createdAt');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
        if (!db.objectStoreNames.contains('explorerCache')) {
          db.createObjectStore('explorerCache', { keyPath: 'fenKey' });
        }
      },
    });
  }
  return dbPromise;
}

export async function loadAllGames(): Promise<ChessGameRecord[]> {
  const db = await getDb();
  const all = await db.getAll('games');
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveGame(game: ChessGameRecord): Promise<void> {
  const db = await getDb();
  await db.put('games', game);
}

export async function saveGamesBatch(games: ChessGameRecord[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('games', 'readwrite');
  await Promise.all([...games.map((g) => tx.store.put(g)), tx.done]);
}

export async function deleteGame(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('games', id);
}

export async function loadProfile(): Promise<UserProfile> {
  const db = await getDb();
  const saved = await db.get('settings', 'profile');
  return saved ? { ...DEFAULT_PROFILE, ...saved } : { ...DEFAULT_PROFILE };
}

export async function saveProfile(profile: UserProfile): Promise<void> {
  const db = await getDb();
  await db.put('settings', profile, 'profile');
}

export async function getCachedExplorer(fenKey: string): Promise<LichessExplorerResult | undefined> {
  const db = await getDb();
  const entry = await db.get('explorerCache', fenKey);
  return entry?.result;
}

export async function setCachedExplorer(
  fenKey: string,
  result: LichessExplorerResult,
): Promise<void> {
  const db = await getDb();
  await db.put('explorerCache', { fenKey, result, cachedAt: Date.now() });
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  profile: UserProfile;
  games: ChessGameRecord[];
}

export async function exportBackupJson(): Promise<string> {
  const [profile, games] = await Promise.all([loadProfile(), loadAllGames()]);
  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    profile,
    games,
  };
  return JSON.stringify(payload, null, 2);
}

export async function importBackupJson(rawJson: string): Promise<{ importedGames: number }> {
  const parsed = JSON.parse(rawJson) as Partial<BackupPayload>;
  if (!parsed || !Array.isArray(parsed.games)) {
    throw new Error('Invalid backup file format.');
  }
  if (parsed.profile) {
    await saveProfile({ ...DEFAULT_PROFILE, ...parsed.profile });
  }
  await saveGamesBatch(parsed.games);
  return { importedGames: parsed.games.length };
}
