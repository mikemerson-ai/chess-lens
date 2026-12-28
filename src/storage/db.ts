import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AiCacheEntry, ChessGameRecord, MistakeDrillRecord, UserProfile } from '../types/chess';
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
  drillProgress: {
    key: string;
    value: MistakeDrillRecord;
    indexes: { 'by-game': string; 'by-due': number };
  };
  aiCache: {
    key: string;
    value: AiCacheEntry;
    indexes: { 'by-game': string };
  };
}

const DB_NAME = 'chess-review-studio-v1';
const DB_VERSION = 3;

export const DEFAULT_PROFILE: UserProfile = {
  usernames: [],
  defaultDepth: 'balanced',
  enableLichessExplorer: true,
  soundEnabled: true,
  boardTheme: 'classic-green',
  showStartupGreeting: true,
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
        if (!db.objectStoreNames.contains('drillProgress')) {
          const drillStore = db.createObjectStore('drillProgress', { keyPath: 'id' });
          drillStore.createIndex('by-game', 'gameId');
          drillStore.createIndex('by-due', 'nextDueAt');
        }
        if (!db.objectStoreNames.contains('aiCache')) {
          const aiStore = db.createObjectStore('aiCache', { keyPath: 'key' });
          aiStore.createIndex('by-game', 'gameId');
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
  const tx = db.transaction(['games', 'drillProgress', 'aiCache'], 'readwrite');
  await tx.objectStore('games').delete(id);
  const drillIndex = tx.objectStore('drillProgress').index('by-game');
  let cursor = await drillIndex.openCursor(id);
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  const aiIndex = tx.objectStore('aiCache').index('by-game');
  let aiCursor = await aiIndex.openCursor(id);
  while (aiCursor) {
    await aiCursor.delete();
    aiCursor = await aiCursor.continue();
  }
  await tx.done;
}

export async function getCachedAiText(key: string): Promise<AiCacheEntry | undefined> {
  const db = await getDb();
  return db.get('aiCache', key);
}

export async function setCachedAiText(entry: AiCacheEntry): Promise<void> {
  const db = await getDb();
  await db.put('aiCache', entry);
}

export async function loadAllDrillProgress(): Promise<Record<string, MistakeDrillRecord>> {
  const db = await getDb();
  const records = await db.getAll('drillProgress');
  const map: Record<string, MistakeDrillRecord> = {};
  for (const r of records) {
    map[r.id] = r;
  }
  return map;
}

export async function saveDrillRecord(record: MistakeDrillRecord): Promise<void> {
  const db = await getDb();
  await db.put('drillProgress', record);
}

export async function saveDrillRecordsBatch(records: MistakeDrillRecord[]): Promise<void> {
  if (records.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('drillProgress', 'readwrite');
  await Promise.all([...records.map((r) => tx.store.put(r)), tx.done]);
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
  version: 1 | 2;
  exportedAt: string;
  profile: UserProfile;
  games: ChessGameRecord[];
  drillProgress?: MistakeDrillRecord[];
}

export async function exportBackupJson(): Promise<string> {
  const [profile, games, drillMap] = await Promise.all([
    loadProfile(),
    loadAllGames(),
    loadAllDrillProgress(),
  ]);
  // Never export the user's private AI API key inside a shareable JSON backup
  const sanitizedProfile: UserProfile = {
    ...profile,
    aiCoach: profile.aiCoach
      ? { ...profile.aiCoach, apiKey: '' }
      : undefined,
  };
  const payload: BackupPayload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    profile: sanitizedProfile,
    games,
    drillProgress: Object.values(drillMap),
  };
  return JSON.stringify(payload, null, 2);
}

export async function importBackupJson(rawJson: string): Promise<{ importedGames: number }> {
  const parsed = JSON.parse(rawJson) as Partial<BackupPayload>;
  if (!parsed || !Array.isArray(parsed.games)) {
    throw new Error('Invalid backup file format.');
  }
  if (parsed.profile) {
    const existing = await loadProfile();
    await saveProfile({
      ...DEFAULT_PROFILE,
      ...parsed.profile,
      // Preserve locally saved API key if backup had it stripped
      aiCoach: parsed.profile.aiCoach?.apiKey
        ? parsed.profile.aiCoach
        : existing.aiCoach || parsed.profile.aiCoach,
    });
  }
  await saveGamesBatch(parsed.games);
  if (Array.isArray(parsed.drillProgress)) {
    await saveDrillRecordsBatch(parsed.drillProgress);
  }
  return { importedGames: parsed.games.length };
}
