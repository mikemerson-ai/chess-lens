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
    id: 'gemini-3.7-flash',
    label: 'Gemini 3.7 Flash (Recent Stable Fast)',
  },
  {
    id: 'gemini-3.6-flash',
    label: 'Gemini 3.6 Flash (Stable Workhorse)',
  },
  {
    id: 'gemini-flash-lite-latest',
    label: 'Gemini Flash-Lite Latest (High-Throughput Auto)',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite (Ultra-Light & Lowest Cost)',
  },
] as const;

// Ordered from best/latest Flash -> recent active Flash -> latest Flash-Lite -> additional
// active Flash & Flash-Lite fallbacks. Placing gemini-flash-lite-latest right after the first
// older Flash fallback ensures fast failover during heavy Flash traffic spikes without using
// deprecated/phased-out models (e.g. gemini-2.5-flash).
export const FLASH_FALLBACK_ORDER = [
  'gemini-flash-latest',
  'gemini-3.7-flash',
  'gemini-flash-lite-latest',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
] as const;

const REQUEST_TIMEOUT_MS = 8_000;
const TRANSIENT_COOLDOWN_MS = 90_000;

// Models that returned 404/retired are skipped for the rest of the session.
const retiredModels = new Set<string>();
// Models that returned 503/429/timeout are temporarily cooled down, then retried automatically.
const transientCooldownUntil = new Map<string, number>();
// Models that reject thinkingConfig (e.g. Gemini 3.5 Flash-Lite) skip it on future calls.
const noThinkingConfigModels = new Set<string>();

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

type GeminiErrorKind = 'auth' | 'retired' | 'transient' | 'fatal';

class GeminiHttpError extends Error {
  status: number;
  kind: GeminiErrorKind;

  constructor(message: string, status: number, kind: GeminiErrorKind = 'fatal') {
    super(message);
    this.status = status;
    this.kind = kind;
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    const message = isAbort
      ? 'Gemini request timed out under high traffic.'
      : 'Network error contacting Gemini API.';
    throw new GeminiHttpError(message, isAbort ? 504 : 503, 'transient');
  } finally {
    clearTimeout(timer);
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

  const sendThinkingConfig = disableThinking && !noThinkingConfigModels.has(cleanModel);

  let resp = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(makeBody(sendThinkingConfig)),
  });

  // Graceful fallback if a selected model rejects thinkingConfig (some models return a generic
  // 400 INVALID_ARGUMENT without mentioning "thinking" in the message).
  if (resp.status === 400 && sendThinkingConfig) {
    const errText = await resp.text().catch(() => '');
    const msg = extractGeminiError(errText, resp.status);
    const kind = classifyGeminiError(resp.status, msg);
    if (kind === 'retired' || kind === 'auth') {
      throw new GeminiHttpError(msg, resp.status, kind);
    }
    resp = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makeBody(false)),
    });
    if (resp.ok) {
      noThinkingConfigModels.add(cleanModel);
    }
  }

  if (!resp.ok) {
    const raw = await resp.text().catch(() => '');
    const msg = extractGeminiError(raw, resp.status);
    throw new GeminiHttpError(msg, resp.status, classifyGeminiError(resp.status, msg));
  }

  const data = (await resp.json()) as GeminiResponsePayload;
  const text = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || '')
    .join('')
    .trim();

  if (!text) {
    throw new GeminiHttpError('AI Coach returned an empty response.', 502, 'transient');
  }
  return text;
}

function classifyGeminiError(status: number, message: string): GeminiErrorKind {
  const lower = message.toLowerCase();

  if (status === 401 || status === 403) {
    return 'auth';
  }

  if (status === 404) {
    return 'retired';
  }

  if (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    lower.includes('overloaded') ||
    lower.includes('high demand') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('service unavailable') ||
    lower.includes('resource exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('try again later') ||
    lower.includes('deadline exceeded')
  ) {
    return 'transient';
  }

  if (
    status === 400 &&
    (lower.includes('not found') ||
      lower.includes('deprecated') ||
      lower.includes('no longer available') ||
      lower.includes('not supported for generatecontent') ||
      lower.includes('retired'))
  ) {
    return 'retired';
  }

  return 'fatal';
}

interface GeminiModelsListResponse {
  models?: {
    name?: string;
    supportedGenerationMethods?: string[];
  }[];
}

async function discoverFlashModels(apiKey: string): Promise<string[]> {
  try {
    const resp = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey.trim())}`,
      { method: 'GET' },
      8_000,
    );
    if (!resp.ok) return [];
    const data = (await resp.json()) as GeminiModelsListResponse;
    const flashModels = (data.models || [])
      .filter(
        (m) =>
          m.name &&
          m.supportedGenerationMethods?.includes('generateContent') &&
          m.name.toLowerCase().includes('flash'),
      )
      .map((m) => m.name!.replace(/^models\//, ''))
      .filter(
        (id) =>
          !id.includes('embedding') &&
          !id.includes('tts') &&
          !id.includes('image') &&
          !id.includes('omni') &&
          !id.startsWith('gemini-2.5-flash') &&
          !retiredModels.has(id),
      );

    // Prefer stable (non-preview/non-exp) and newest Flash models first
    flashModels.sort((a, b) => {
      const aStable = a.includes('preview') || a.includes('exp') ? 0 : 1;
      const bStable = b.includes('preview') || b.includes('exp') ? 0 : 1;
      if (aStable !== bStable) return bStable - aStable;
      const aLite = a.includes('lite') ? 0 : 1;
      const bLite = b.includes('lite') ? 0 : 1;
      if (aLite !== bLite) return bLite - aLite;
      return b.localeCompare(a, undefined, { numeric: true });
    });
    return flashModels;
  } catch {
    return [];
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
  const now = Date.now();
  const baseCandidates = Array.from(
    new Set(
      [preferredModel || DEFAULT_GEMINI_MODEL, ...FLASH_FALLBACK_ORDER].filter(
        (m): m is string => Boolean(m && m.trim()) && !retiredModels.has(m),
      ),
    ),
  );

  // Try healthy models first; keep temporarily cooled-down models as a last pass
  // so a brief traffic spike never permanently downgrades the session.
  const readyCandidates: string[] = [];
  const cooledDownCandidates: string[] = [];
  for (const model of baseCandidates) {
    const cooldownUntil = transientCooldownUntil.get(model) ?? 0;
    if (cooldownUntil > now) {
      cooledDownCandidates.push(model);
    } else {
      transientCooldownUntil.delete(model);
      readyCandidates.push(model);
    }
  }
  const candidates = [...readyCandidates, ...cooledDownCandidates];

  let lastErr: unknown = null;
  let sawTransientFailure = false;
  const tried = new Set<string>();

  const tryCandidate = async (candidate: string): Promise<{ text: string; modelUsed: string } | null> => {
    tried.add(candidate);
    try {
      const text = await callGeminiOnce(
        apiKey,
        candidate,
        systemInstruction,
        userPrompt,
        maxOutputTokens,
        disableThinking,
      );
      transientCooldownUntil.delete(candidate);
      return { text, modelUsed: candidate };
    } catch (err) {
      lastErr = err;
      if (!(err instanceof GeminiHttpError)) {
        throw err;
      }
      if (err.kind === 'auth' || err.kind === 'fatal') {
        throw err;
      }
      if (err.kind === 'retired') {
        retiredModels.add(candidate);
        return null;
      }
      // Transient high-traffic / 503 / 429 / timeout: cool down briefly & fail over
      sawTransientFailure = true;
      transientCooldownUntil.set(candidate, Date.now() + TRANSIENT_COOLDOWN_MS);
      return null;
    }
  };

  for (const candidate of candidates) {
    const result = await tryCandidate(candidate);
    if (result) return result;
  }

  // Last-resort live discovery from the Gemini Models API if all known IDs were busy or retired
  const discovered = (await discoverFlashModels(apiKey)).filter((id) => !tried.has(id)).slice(0, 2);
  for (const candidate of discovered) {
    const result = await tryCandidate(candidate);
    if (result) return result;
  }

  if (sawTransientFailure) {
    throw new Error(
      'All Gemini Flash models are temporarily busy due to high traffic. Please try again in a moment.',
    );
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
  if (status === 503) return 'Gemini model is temporarily overloaded due to high traffic.';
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

  const model = config?.model?.trim() || DEFAULT_GEMINI_MODEL;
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

  const model = config?.model?.trim() || DEFAULT_GEMINI_MODEL;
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
