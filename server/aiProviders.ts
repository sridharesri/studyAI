import { GoogleGenAI, Type } from '@google/genai';

export type FreeProviderId = 'groq' | 'gemini' | 'nvidia' | 'ollama';

export interface ProviderErrorPayload {
  error: string;
  code: 'MISSING_API_KEY' | 'RATE_LIMIT_EXCEEDED' | 'PROVIDER_UNAVAILABLE' | 'INVALID_INPUT' | 'UPSTREAM_ERROR';
  provider: FreeProviderId;
  retryAfterSeconds?: number;
  instructions: string;
}

export class ProviderRequestError extends Error {
  status: number;
  payload: ProviderErrorPayload;

  constructor(status: number, payload: ProviderErrorPayload) {
    super(payload.error);
    this.status = status;
    this.payload = payload;
  }
}

interface ProviderMetrics {
  requestTimestamps: number[];
  dailyRequests: number;
  lastError: string | null;
  lastLatencyMs: number | null;
  lastTestedAt: string | null;
  rpmLimit: number;
  model: string;
}

const providerMetrics: Record<FreeProviderId, ProviderMetrics> = {
  groq: {
    requestTimestamps: [],
    dailyRequests: 0,
    lastError: null,
    lastLatencyMs: null,
    lastTestedAt: null,
    rpmLimit: 30,
    model: 'llama-3.3-70b-versatile',
  },
  gemini: {
    requestTimestamps: [],
    dailyRequests: 0,
    lastError: null,
    lastLatencyMs: null,
    lastTestedAt: null,
    rpmLimit: 15,
    model: 'gemini-4-hydrogen',
  },
  nvidia: {
    requestTimestamps: [],
    dailyRequests: 0,
    lastError: null,
    lastLatencyMs: null,
    lastTestedAt: null,
    rpmLimit: 40,
    model: process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b',
  },
  ollama: {
    requestTimestamps: [],
    dailyRequests: 0,
    lastError: null,
    lastLatencyMs: null,
    lastTestedAt: null,
    rpmLimit: 0, // Local hardware bound
    model: process.env.OLLAMA_MODEL || 'llama3.2',
  },
};

function pruneOldTimestamps(timestamps: number[]): number[] {
  const cutoff = Date.now() - 60_000;
  return timestamps.filter((ts) => ts > cutoff);
}

function recordRequest(provider: FreeProviderId, latencyMs: number, error: string | null) {
  const metric = providerMetrics[provider];
  metric.requestTimestamps = pruneOldTimestamps(metric.requestTimestamps);
  metric.requestTimestamps.push(Date.now());
  metric.dailyRequests += 1;
  metric.lastLatencyMs = latencyMs;
  metric.lastError = error;
  metric.lastTestedAt = new Date().toISOString();
}

export function validateOllamaBaseUrl(rawUrl: string | undefined): string {
  const fallback = 'http://127.0.0.1:11434';
  if (!rawUrl || !rawUrl.trim()) return fallback;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Invalid protocol');
    }
    const allowedHosts = new Set(['localhost', '127.0.0.1', '::1']);
    if (!allowedHosts.has(parsed.hostname)) {
      throw new Error('Only local loopback Ollama endpoints (localhost / 127.0.0.1) are permitted.');
    }
    return parsed.origin;
  } catch {
    return fallback;
  }
}

function isProviderConfigured(provider: FreeProviderId): boolean {
  if (provider === 'nvidia') {
    return Boolean(process.env.NVIDIA_API_KEY && process.env.NVIDIA_API_KEY.trim().length > 8);
  }
  if (provider === 'groq') {
    return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim().length > 8);
  }
  if (provider === 'gemini') {
    return Boolean(
      process.env.GEMINI_API_KEY &&
      process.env.GEMINI_API_KEY.trim().length > 8 &&
      !process.env.GEMINI_API_KEY.includes('MY_GEMINI_API_KEY'),
    );
  }
  return true;
}

export function getDefaultConfiguredProvider(): FreeProviderId {
  const envPref = process.env.AI_PRIMARY_PROVIDER;
  if (envPref === 'nvidia' && isProviderConfigured('nvidia')) return 'nvidia';
  if (envPref === 'groq' && isProviderConfigured('groq')) return 'groq';
  if (envPref === 'gemini' && isProviderConfigured('gemini')) return 'gemini';
  if (envPref === 'ollama') return 'ollama';

  if (isProviderConfigured('nvidia')) return 'nvidia';
  if (isProviderConfigured('groq')) return 'groq';
  if (isProviderConfigured('gemini')) return 'gemini';
  return 'groq';
}

export function getProvidersStatus(activeProvider?: FreeProviderId) {
  const requestedConfigured =
    activeProvider && ['groq', 'gemini', 'nvidia', 'ollama'].includes(activeProvider) && isProviderConfigured(activeProvider);
  const defaultProvider = requestedConfigured ? activeProvider! : getDefaultConfiguredProvider();

  const groqTimestamps = pruneOldTimestamps(providerMetrics.groq.requestTimestamps);
  const geminiTimestamps = pruneOldTimestamps(providerMetrics.gemini.requestTimestamps);
  const nvidiaTimestamps = pruneOldTimestamps(providerMetrics.nvidia.requestTimestamps);
  const ollamaTimestamps = pruneOldTimestamps(providerMetrics.ollama.requestTimestamps);

  const groqConfigured = isProviderConfigured('groq');
  const geminiConfigured = isProviderConfigured('gemini');
  const nvidiaConfigured = isProviderConfigured('nvidia');

  return {
    activeProvider: defaultProvider,
    localExtractiveReady: true,
    anyLlmConfigured: groqConfigured || geminiConfigured || nvidiaConfigured,
    zeroBillingPolicy: {
      autoUpgradeToPaid: false,
      silentPaidFallback: false,
      paidOpenAiBlocked: true,
      keysStoredServerSideOnly: true,
    },
    providers: {
      nvidia: {
        id: 'nvidia' as const,
        name: 'NVIDIA NIM Free Tier',
        model: process.env.NVIDIA_MODEL?.trim() || providerMetrics.nvidia.model,
        configured: nvidiaConfigured,
        rpmUsed: nvidiaTimestamps.length,
        rpmLimit: providerMetrics.nvidia.rpmLimit,
        dailyRequests: providerMetrics.nvidia.dailyRequests,
        lastError: providerMetrics.nvidia.lastError,
        lastLatencyMs: providerMetrics.nvidia.lastLatencyMs,
        lastTestedAt: providerMetrics.nvidia.lastTestedAt,
        limitSummary: 'Free NVIDIA developer credits (40 RPM limit, zero auto-upgrade).',
        setupInstructions: 'Add NVIDIA_API_KEY in backend environment variables (free key from build.nvidia.com).',
      },
      groq: {
        id: 'groq' as const,
        name: 'Groq Free Tier',
        model: providerMetrics.groq.model,
        configured: groqConfigured,
        rpmUsed: groqTimestamps.length,
        rpmLimit: providerMetrics.groq.rpmLimit,
        dailyRequests: providerMetrics.groq.dailyRequests,
        lastError: providerMetrics.groq.lastError,
        lastLatencyMs: providerMetrics.groq.lastLatencyMs,
        lastTestedAt: providerMetrics.groq.lastTestedAt,
        limitSummary: 'Free tier subject to 30 RPM and daily token quotas.',
        setupInstructions: 'Add GROQ_API_KEY to backend environment variables (free key from console.groq.com, no card required).',
      },
      gemini: {
        id: 'gemini' as const,
        name: 'Google Gemini Free Tier',
        model: providerMetrics.gemini.model,
        configured: geminiConfigured,
        rpmUsed: geminiTimestamps.length,
        rpmLimit: providerMetrics.gemini.rpmLimit,
        dailyRequests: providerMetrics.gemini.dailyRequests,
        lastError: providerMetrics.gemini.lastError,
        lastLatencyMs: providerMetrics.gemini.lastLatencyMs,
        lastTestedAt: providerMetrics.gemini.lastTestedAt,
        limitSummary: 'Free tier subject to 15 RPM and daily request quotas.',
        setupInstructions: 'Configure GEMINI_API_KEY in AI Studio Secrets or backend .env.',
      },
      ollama: {
        id: 'ollama' as const,
        name: 'Local Open-Source (Ollama)',
        model: process.env.OLLAMA_MODEL || providerMetrics.ollama.model,
        configured: true,
        endpoint: validateOllamaBaseUrl(process.env.OLLAMA_BASE_URL),
        rpmUsed: ollamaTimestamps.length,
        rpmLimit: 0,
        dailyRequests: providerMetrics.ollama.dailyRequests,
        lastError: providerMetrics.ollama.lastError,
        lastLatencyMs: providerMetrics.ollama.lastLatencyMs,
        lastTestedAt: providerMetrics.ollama.lastTestedAt,
        limitSummary: '100% offline local inference on your machine. Subject only to local CPU/GPU hardware.',
        setupInstructions: 'Install Ollama locally and run `ollama pull llama3.2` then `ollama serve` on 127.0.0.1:11434.',
      },
    },
  };
}

export function resolveProvider(requested?: string): FreeProviderId {
  if (requested === 'groq' || requested === 'gemini' || requested === 'nvidia' || requested === 'ollama') {
    return requested;
  }
  return getDefaultConfiguredProvider();
}

async function callGroqChat(messages: { role: 'system' | 'user'; content: string }[], jsonMode = false): Promise<{ text: string; latencyMs: number; model: string }> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new ProviderRequestError(400, {
      error: 'GROQ_API_KEY is not configured in backend environment variables.',
      code: 'MISSING_API_KEY',
      provider: 'groq',
      instructions: 'Set GROQ_API_KEY in your backend .env (free at console.groq.com) or switch to Gemini Free Tier or Local Ollama.',
    });
  }

  const start = Date.now();
  const model = providerMetrics.groq.model;
  let resp: Response;
  try {
    resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.25,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
    });
  } catch (err) {
    const latency = Date.now() - start;
    const msg = err instanceof Error ? err.message : 'Network error connecting to Groq';
    recordRequest('groq', latency, msg);
    throw new ProviderRequestError(503, {
      error: `Unable to reach Groq free API: ${msg}`,
      code: 'PROVIDER_UNAVAILABLE',
      provider: 'groq',
      instructions: 'Check your internet connection, retry shortly, or switch to Local Ollama.',
    });
  }

  const latency = Date.now() - start;
  if (resp.status === 429) {
    const retryAfter = Number(resp.headers.get('retry-after') || '60');
    const errText = await resp.text().catch(() => 'Rate limit exceeded');
    recordRequest('groq', latency, `429 Rate Limit: ${errText.slice(0, 140)}`);
    throw new ProviderRequestError(429, {
      error: 'Groq free-tier rate limit reached (30 RPM / daily token cap). StudyAI will never auto-upgrade to a paid plan.',
      code: 'RATE_LIMIT_EXCEEDED',
      provider: 'groq',
      retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : 60,
      instructions: 'Wait for the cooldown window, or manually switch to Gemini Free Tier or Local Ollama.',
    });
  }

  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    const code = resp.status === 401 || resp.status === 403 ? 'MISSING_API_KEY' : 'UPSTREAM_ERROR';
    recordRequest('groq', latency, `HTTP ${resp.status}: ${errBody.slice(0, 140)}`);
    throw new ProviderRequestError(resp.status, {
      error: `Groq API returned HTTP ${resp.status}. ${errBody.slice(0, 180)}`,
      code,
      provider: 'groq',
      instructions: code === 'MISSING_API_KEY'
        ? 'Verify your GROQ_API_KEY in backend environment variables.'
        : 'Retry later or switch to another free provider.',
    });
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) {
    recordRequest('groq', latency, 'Empty response from Groq');
    throw new ProviderRequestError(502, {
      error: 'Groq returned an empty completion.',
      code: 'UPSTREAM_ERROR',
      provider: 'groq',
      instructions: 'Please retry your request.',
    });
  }

  recordRequest('groq', latency, null);
  return { text, latencyMs: latency, model };
}

async function callGeminiFree(
  systemInstruction: string,
  userPrompt: string,
  responseSchema?: Record<string, unknown>,
): Promise<{ text: string; latencyMs: number; model: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey.includes('MY_GEMINI_API_KEY')) {
    throw new ProviderRequestError(400, {
      error: 'GEMINI_API_KEY is not configured in backend environment variables.',
      code: 'MISSING_API_KEY',
      provider: 'gemini',
      instructions: 'Add GEMINI_API_KEY in Settings > Secrets (or backend .env), or switch to Groq Free Tier / Local Ollama.',
    });
  }

  const start = Date.now();
  const model = 'gemini-4-hydrogen';
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  try {
    const response = await ai.models.generateContent({
      model,
      contents: userPrompt,
      config: {
        systemInstruction,
        ...(responseSchema
          ? {
              responseMimeType: 'application/json',
              responseSchema: responseSchema as never,
            }
          : {}),
      },
    });
    const latency = Date.now() - start;
    const text = (response.text ?? '').trim();
    if (!text) {
      recordRequest('gemini', latency, 'Empty response from Gemini');
      throw new ProviderRequestError(502, {
        error: 'Gemini free tier returned an empty response.',
        code: 'UPSTREAM_ERROR',
        provider: 'gemini',
        instructions: 'Retry your request or switch to another free provider.',
      });
    }
    recordRequest('gemini', latency, null);
    return { text, latencyMs: latency, model };
  } catch (err) {
    if (err instanceof ProviderRequestError) throw err;
    const latency = Date.now() - start;
    const message = err instanceof Error ? err.message : String(err);
    recordRequest('gemini', latency, message.slice(0, 180));

    if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
      throw new ProviderRequestError(429, {
        error: 'Gemini free-tier quota or rate limit reached. StudyAI will never auto-switch to paid billing.',
        code: 'RATE_LIMIT_EXCEEDED',
        provider: 'gemini',
        retryAfterSeconds: 60,
        instructions: 'Retry after a minute or switch to Groq Free Tier / Local Ollama.',
      });
    }
    if (message.includes('403') || message.includes('400') || message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
      throw new ProviderRequestError(403, {
        error: `Gemini API key check failed: ${message.slice(0, 180)}`,
        code: 'MISSING_API_KEY',
        provider: 'gemini',
        instructions: 'Verify GEMINI_API_KEY in Settings > Secrets or backend .env.',
      });
    }
    throw new ProviderRequestError(502, {
      error: `Gemini free API error: ${message.slice(0, 180)}`,
      code: 'UPSTREAM_ERROR',
      provider: 'gemini',
      instructions: 'Retry later or switch to Groq Free Tier / Local Ollama.',
    });
  }
}

async function callOllamaLocal(
  messages: { role: 'system' | 'user'; content: string }[],
  jsonMode = false,
  customEndpoint?: string,
  customModel?: string,
): Promise<{ text: string; latencyMs: number; model: string }> {
  const baseUrl = validateOllamaBaseUrl(customEndpoint || process.env.OLLAMA_BASE_URL);
  const model = (customModel || process.env.OLLAMA_MODEL || 'llama3.2').trim();
  const start = Date.now();

  let resp: Response;
  try {
    resp = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        ...(jsonMode ? { format: 'json' } : {}),
      }),
    });
  } catch {
    const latency = Date.now() - start;
    recordRequest('ollama', latency, `Local Ollama unreachable at ${baseUrl}`);
    throw new ProviderRequestError(503, {
      error: `Local Ollama server is not running at ${baseUrl}.`,
      code: 'PROVIDER_UNAVAILABLE',
      provider: 'ollama',
      instructions: `Start Ollama locally (\`ollama serve\`) and ensure model \`${model}\` is pulled (\`ollama pull ${model}\`), or switch to Groq/Gemini Free Tier.`,
    });
  }

  const latency = Date.now() - start;
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    recordRequest('ollama', latency, `HTTP ${resp.status}: ${errText.slice(0, 140)}`);
    throw new ProviderRequestError(resp.status, {
      error: `Ollama returned HTTP ${resp.status}: ${errText.slice(0, 160)}`,
      code: 'PROVIDER_UNAVAILABLE',
      provider: 'ollama',
      instructions: `Ensure \`ollama pull ${model}\` has completed locally.`,
    });
  }

  const data = (await resp.json()) as { message?: { content?: string } };
  const text = data.message?.content?.trim();
  if (!text) {
    recordRequest('ollama', latency, 'Empty response from Ollama');
    throw new ProviderRequestError(502, {
      error: 'Ollama returned an empty response.',
      code: 'UPSTREAM_ERROR',
      provider: 'ollama',
      instructions: 'Verify your local model is loaded and try again.',
    });
  }

  recordRequest('ollama', latency, null);
  return { text, latencyMs: latency, model };
}

async function callNvidiaChat(
  messages: { role: 'system' | 'user'; content: string }[],
  jsonMode = false,
): Promise<{ text: string; latencyMs: number; model: string }> {
  const apiKey = process.env.NVIDIA_API_KEY?.trim();
  if (!apiKey) {
    throw new ProviderRequestError(400, {
      error: 'NVIDIA_API_KEY is not configured in backend environment variables.',
      code: 'MISSING_API_KEY',
      provider: 'nvidia',
      instructions: 'Set NVIDIA_API_KEY in your backend .env / Secrets (free credits at build.nvidia.com) or switch providers.',
    });
  }

  const start = Date.now();
  const model = process.env.NVIDIA_MODEL?.trim() || providerMetrics.nvidia.model;
  let resp: Response;
  try {
    resp = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.25,
        max_tokens: 4096,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
    });
  } catch (err) {
    const latency = Date.now() - start;
    const msg = err instanceof Error ? err.message : 'Network error connecting to NVIDIA NIM';
    recordRequest('nvidia', latency, msg);
    throw new ProviderRequestError(503, {
      error: `Unable to reach NVIDIA NIM API: ${msg}`,
      code: 'PROVIDER_UNAVAILABLE',
      provider: 'nvidia',
      instructions: 'Check your internet connection, retry shortly, or switch to Groq, Gemini, or Local Ollama.',
    });
  }

  const latency = Date.now() - start;
  if (resp.status === 429) {
    const retryAfter = Number(resp.headers.get('retry-after') || '60');
    const errText = await resp.text().catch(() => 'Rate limit exceeded');
    recordRequest('nvidia', latency, `429 Rate Limit: ${errText.slice(0, 140)}`);
    throw new ProviderRequestError(429, {
      error: 'NVIDIA NIM rate or credit limit reached. StudyAI will never auto-upgrade to paid billing.',
      code: 'RATE_LIMIT_EXCEEDED',
      provider: 'nvidia',
      retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : 60,
      instructions: 'Wait for the cooldown window, or manually switch to Groq, Gemini, or Local Ollama.',
    });
  }

  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    const code = resp.status === 401 || resp.status === 403 ? 'MISSING_API_KEY' : 'UPSTREAM_ERROR';
    recordRequest('nvidia', latency, `HTTP ${resp.status}: ${errBody.slice(0, 140)}`);
    throw new ProviderRequestError(resp.status, {
      error: `NVIDIA NIM API returned HTTP ${resp.status}. ${errBody.slice(0, 180)}`,
      code,
      provider: 'nvidia',
      instructions:
        code === 'MISSING_API_KEY'
          ? 'Verify your NVIDIA_API_KEY in backend environment variables.'
          : 'Retry later or switch to another free provider.',
    });
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string | null; reasoning_content?: string | null } }>;
  };
  const text = (data.choices?.[0]?.message?.content ?? '').trim();
  if (!text) {
    recordRequest('nvidia', latency, 'Empty response from NVIDIA NIM');
    throw new ProviderRequestError(502, {
      error: 'NVIDIA NIM returned an empty completion.',
      code: 'UPSTREAM_ERROR',
      provider: 'nvidia',
      instructions: 'Please retry your request.',
    });
  }

  recordRequest('nvidia', latency, null);
  return { text, latencyMs: latency, model };
}

export async function generateFreeCompletion(params: {
  provider: FreeProviderId;
  systemInstruction: string;
  userPrompt: string;
  jsonMode?: boolean;
  geminiSchema?: Record<string, unknown>;
  ollamaEndpoint?: string;
  ollamaModel?: string;
}): Promise<{ text: string; latencyMs: number; model: string; provider: FreeProviderId }> {
  if (params.provider === 'nvidia') {
    const res = await callNvidiaChat(
      [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.userPrompt },
      ],
      Boolean(params.jsonMode),
    );
    return { ...res, provider: 'nvidia' };
  }

  if (params.provider === 'groq') {
    const res = await callGroqChat(
      [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.userPrompt },
      ],
      Boolean(params.jsonMode),
    );
    return { ...res, provider: 'groq' };
  }

  if (params.provider === 'gemini') {
    const res = await callGeminiFree(params.systemInstruction, params.userPrompt, params.geminiSchema);
    return { ...res, provider: 'gemini' };
  }

  const res = await callOllamaLocal(
    [
      { role: 'system', content: params.systemInstruction },
      { role: 'user', content: params.userPrompt },
    ],
    Boolean(params.jsonMode),
    params.ollamaEndpoint,
    params.ollamaModel,
  );
  return { ...res, provider: 'ollama' };
}

export const FLASHCARD_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    flashcards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          front: { type: Type.STRING, description: 'Clear active-recall study question.' },
          back: { type: Type.STRING, description: 'Concise, accurate answer grounded in the text.' },
          difficulty: { type: Type.STRING, description: 'Easy, Medium, or Hard' },
          pageNumber: { type: Type.INTEGER, description: 'Source page number.' },
          sectionTitle: { type: Type.STRING, description: 'Source section heading if available.' },
          topic: { type: Type.STRING, description: 'Short concept/topic label.' },
        },
        required: ['front', 'back', 'difficulty', 'pageNumber'],
      },
    },
  },
  required: ['flashcards'],
};

export const QUIZ_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionType: { type: Type.STRING, description: 'MCQ, True/False, Short Answer, or Descriptive' },
          difficulty: { type: Type.STRING, description: 'Easy, Medium, or Hard' },
          topic: { type: Type.STRING },
          prompt: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          correctIndex: { type: Type.INTEGER },
          correctAnswer: { type: Type.STRING },
          explanation: { type: Type.STRING },
          pageNumber: { type: Type.INTEGER },
          sectionTitle: { type: Type.STRING },
        },
        required: ['questionType', 'difficulty', 'topic', 'prompt', 'correctAnswer', 'explanation', 'pageNumber'],
      },
    },
  },
  required: ['questions'],
};
