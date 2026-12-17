import type {
  AiCoachConfig,
  AnalyzedMove,
  ChessGameRecord,
  SideColor,
  UserProfile,
} from '../types/chess';
import { formatEvalLabel } from '../engine/analyzer';
import { getCachedAiText, setCachedAiText } from '../storage/db';

export const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest';

const ENV_GEMINI_API_KEY = (import.meta.env.VITE_GEMINI_API_KEY || '').trim();

export const GEMINI_MODEL_PRESETS = [
  {
    id: 'gemini-flash-latest',
    label: 'Gemini Flash Latest (Auto — Always Best Available)',
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash (Latest Pinned Fast)',
  },
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash (Stable — Balanced & Efficient)',
  },
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite (Ultra-Light & Lowest Cost)',
  },
] as const;

const FLASH_FALLBACK_ORDER = [
  'gemini-flash-latest',
  'gemini-3.8-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];

let cachedWorkingFlashModel: string | null = null;

export function getEnvGeminiApiKey(): string {
  return ENV_GEMINI_API_KEY;
}

export function isAiCoachReady(profile?: UserProfile): boolean {
  return Boolean(ENV_GEMINI_API_KEY || profile?.aiCoach?.apiKey?.trim());
}

export function getMoveAiCacheKey(gameId: string, ply: number): string {
  return `move:${gameId}:${ply}`;
}

export function getSummaryAiCacheKey(gameId: string, side: SideColor): string {
  return `summary:${gameId}:${side}`;
}

interface GeminiResponsePayload {
  candidates?: {
    content?: {
      parts?: { text?: string }[];
    };
  }[];
  error?: {
    message?: string;
    code?: number;
  };
}

class GeminiHttpError extends Error {
  status: number;
  isModelUnavailable: boolean;

  constructor(message: string, status: number, isModelUnavailable = false) {
    super(message);
    this.status = status;
    this.isModelUnavailable = isModelUnavailable;
  }
}

async function callGeminiOnce(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPrompt: string,
  maxOutputTokens: number,
  disableThinking = true,
): Promise<string> {
  const cleanKey = apiKey.trim();
  const cleanModel = (model || DEFAULT_GEMINI_MODEL).trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    cleanModel,
  )}:generateContent?key=${encodeURIComponent(cleanKey)}`;

  const makeBody = (withThinkingConfig: boolean) => ({
    system_instruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens,
      ...(withThinkingConfig ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  });

  let resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(makeBody(disableThinking)),
  });

  // Graceful fallback if a selected model does not accept thinkingConfig
  if (resp.status === 400 && disableThinking) {
    const errText = await resp.text().catch(() => '');
    if (errText.toLowerCase().includes('thinking')) {
      resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(makeBody(false)),
      });
    } else {
      const msg = extractGeminiError(errText, resp.status);
      throw new GeminiHttpError(msg, resp.status, isModelUnavailableError(resp.status, msg));
    }
  }

  if (!resp.ok) {
    const raw = await resp.text().catch(() => '');
    const msg = extractGeminiError(raw, resp.status);
    throw new GeminiHttpError(msg, resp.status, isModelUnavailableError(resp.status, msg));
  }

  const data = (await resp.json()) as GeminiResponsePayload;
  const text = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || '')
    .join('')
    .trim();

  if (!text) {
    throw new Error('AI Coach returned an empty response.');
  }
  return text;
}

function isModelUnavailableError(status: number, message: string): boolean {
  if (status === 404) return true;
  if (status !== 400) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('not found') ||
    lower.includes('deprecated') ||
    lower.includes('no longer available') ||
    lower.includes('not supported for generatecontent') ||
    lower.includes('retired')
  );
}

interface GeminiModelsListResponse {
  models?: {
    name?: string;
    supportedGenerationMethods?: string[];
  }[];
}

async function discoverLatestFlashModel(apiKey: string): Promise<string | null> {
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey.trim())}`,
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as GeminiModelsListResponse;
    const flashModels = (data.models || [])
      .filter(
        (m) =>
          m.name &&
          m.supportedGenerationMethods?.includes('generateContent') &&
          m.name.toLowerCase().includes('flash'),
      )
      .map((m) => m.name!.replace(/^models\//, ''))
      .filter((id) => !id.includes('embedding') && !id.includes('tts') && !id.includes('image'));

    if (flashModels.length === 0) return null;
    // Prefer non-preview/non-exp stable or highest version Flash model
    flashModels.sort((a, b) => {
      const aStable = a.includes('preview') || a.includes('exp') ? 0 : 1;
      const bStable = b.includes('preview') || b.includes('exp') ? 0 : 1;
      if (aStable !== bStable) return bStable - aStable;
      return b.localeCompare(a, undefined, { numeric: true });
    });
    return flashModels[0] || null;
  } catch {
    return null;
  }
}

async function callGemini(
  apiKey: string,
  preferredModel: string,
  systemInstruction: string,
  userPrompt: string,
  maxOutputTokens: number,
  disableThinking = true,
): Promise<{ text: string; modelUsed: string }> {
  const candidates = Array.from(
    new Set(
      [
        preferredModel || DEFAULT_GEMINI_MODEL,
        cachedWorkingFlashModel,
        ...FLASH_FALLBACK_ORDER,
      ].filter((m): m is string => Boolean(m && m.trim())),
    ),
  );

  let lastErr: unknown = null;
  for (const candidate of candidates) {
    try {
      const text = await callGeminiOnce(
        apiKey,
        candidate,
        systemInstruction,
        userPrompt,
        maxOutputTokens,
        disableThinking,
      );
      cachedWorkingFlashModel = candidate;
      return { text, modelUsed: candidate };
    } catch (err) {
      lastErr = err;
      if (!(err instanceof GeminiHttpError) || !err.isModelUnavailable) {
        throw err;
      }
    }
  }

  // Last-resort live discovery from the Gemini Models API if all known IDs were retired
  const discovered = await discoverLatestFlashModel(apiKey);
  if (discovered && !candidates.includes(discovered)) {
    const text = await callGeminiOnce(
      apiKey,
      discovered,
      systemInstruction,
      userPrompt,
      maxOutputTokens,
      disableThinking,
    );
    cachedWorkingFlashModel = discovered;
    return { text, modelUsed: discovered };
  }

  throw lastErr instanceof Error ? lastErr : new Error('No available Gemini Flash model found.');
}

function extractGeminiError(raw: string, status: number): string {
  try {
    const parsed = JSON.parse(raw) as GeminiResponsePayload;
    if (parsed.error?.message) return parsed.error.message;
  } catch {
    // ignore JSON parse failure
  }
  if (status === 401 || status === 403) return 'Invalid Google AI Studio API key.';
  if (status === 429) return 'Rate limit reached on your API key. Try again in a moment.';
  return `Gemini API error (HTTP ${status}).`;
}

export async function testGeminiApiKey(
  apiKey: string,
  model = DEFAULT_GEMINI_MODEL,
): Promise<string> {
  const { text } = await callGemini(
    apiKey,
    model,
    'Reply with exactly "Ready" and nothing else.',
    'Ping',
    16,
    true,
  );
  return text;
}

export async function explainMoveWithCoach(
  game: ChessGameRecord,
  move: AnalyzedMove,
  config?: AiCoachConfig,
  forceRefresh = false,
): Promise<string> {
  const apiKey = ENV_GEMINI_API_KEY || config?.apiKey?.trim() || '';
  if (!apiKey) throw new Error('Gemini API key is not configured.');
  const cacheKey = getMoveAiCacheKey(game.id, move.ply);
  if (!forceRefresh) {
    const cached = await getCachedAiText(cacheKey);
    if (cached?.text) return cached.text;
  }

  const sideStats =
    move.color === 'white' ? game.review?.white : game.review?.black;
  const estRating = sideStats?.estimatedRating || 1300;
  const evalBefore = formatEvalLabel(move.evalBeforeCp, move.evalBeforeMate);
  const evalAfter = formatEvalLabel(move.evalAfterCp, move.evalAfterMate);
  const bestPv = move.topLines[0]?.pvSan.slice(0, 5).join(' ') || move.bestMoveSan;
  const playedPv = move.playedLine?.pvSan.slice(0, 5).join(' ') || '';

  const systemInstruction =
    'You are a concise, encouraging chess coach. Translate the verified Stockfish engine data into 2-3 plain-English sentences explaining WHY the played move succeeded or failed and the concrete idea behind the best line. Never invent moves outside the given FEN/PVs. No markdown headers or bullet lists.';

  const userPrompt = [
    `Level: ~${estRating} Elo | Phase: ${move.phase} | Opening: ${game.review?.openingName || 'Unknown'}`,
    `FEN before move: ${move.fenBefore}`,
    `Move played: ${move.moveNumber}${move.color === 'white' ? '.' : '...'} ${move.san} (${move.classification}, eval ${evalBefore} -> ${evalAfter})`,
    `Stockfish best line: ${bestPv}`,
    playedPv ? `Refutation after played move: ${playedPv}` : '',
    move.motifs.length > 0 ? `Detected tags: ${move.motifs.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const model = DEFAULT_GEMINI_MODEL;
  const { text, modelUsed } = await callGemini(apiKey, model, systemInstruction, userPrompt, 220, true);

  await setCachedAiText({
    key: cacheKey,
    gameId: game.id,
    text,
    model: modelUsed,
    createdAt: Date.now(),
  });

  return text;
}

export async function summarizeGameWithCoach(
  game: ChessGameRecord,
  side: SideColor,
  config?: AiCoachConfig,
  forceRefresh = false,
): Promise<string> {
  const apiKey = ENV_GEMINI_API_KEY || config?.apiKey?.trim() || '';
  if (!apiKey) throw new Error('Gemini API key is not configured.');
  const review = game.review;
  if (!review) throw new Error('Run Game Review first.');

  const cacheKey = getSummaryAiCacheKey(game.id, side);
  if (!forceRefresh) {
    const cached = await getCachedAiText(cacheKey);
    if (cached?.text) return cached.text;
  }

  const stats = side === 'white' ? review.white : review.black;
  const keyMoments = review.moves
    .filter(
      (m) =>
        m.color === side &&
        (m.classification === 'blunder' ||
          m.classification === 'mistake' ||
          m.classification === 'miss' ||
          m.classification === 'brilliant' ||
          m.classification === 'great'),
    )
    .sort((a, b) => b.winProbLoss - a.winProbLoss)
    .slice(0, 4)
    .map(
      (m) =>
        `${m.moveNumber}${side === 'white' ? '.' : '...'} ${m.san} (${m.classification}, best ${m.bestMoveSan}${m.motifs[0] ? `, ${m.motifs[0]}` : ''})`,
    );

  const systemInstruction =
    'You are a supportive personal chess coach. Summarize the story of this game in 3-4 short, clear sentences for the player, ending with one concrete habit to focus on next game. Ground every point strictly in the provided stats and key moves. Plain prose only, no markdown headers.';

  const userPrompt = [
    `Side: ${side} | Result: ${game.headers.result} | Opening: ${review.openingName} (${review.eco})`,
    `Accuracy: ${stats.accuracy.toFixed(1)}% (Est. ${stats.estimatedRating} Elo) | Blunders: ${stats.counts.blunder}, Mistakes/Misses: ${stats.counts.mistake + stats.counts.miss}, Great/Brilliant: ${stats.counts.great + stats.counts.brilliant}`,
    `Phase accuracy: Opening ${stats.phaseAccuracy.opening ?? 'n/a'}%, Middlegame ${stats.phaseAccuracy.middlegame ?? 'n/a'}%, Endgame ${stats.phaseAccuracy.endgame ?? 'n/a'}%`,
    review.firstDeviation && review.firstDeviation.color === side
      ? `First book deviation: move ${review.firstDeviation.moveNumber} (${review.firstDeviation.playedSan} instead of ${review.firstDeviation.bookMoves.slice(0, 2).map((b) => b.san).join('/')})`
      : '',
    keyMoments.length > 0 ? `Key moments: ${keyMoments.join('; ')}` : 'No major blunders.',
  ]
    .filter(Boolean)
    .join('\n');

  const model = DEFAULT_GEMINI_MODEL;
  const { text, modelUsed } = await callGemini(apiKey, model, systemInstruction, userPrompt, 300, true);

  await setCachedAiText({
    key: cacheKey,
    gameId: game.id,
    text,
    model: modelUsed,
    createdAt: Date.now(),
  });

  return text;
}
