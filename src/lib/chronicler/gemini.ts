/**
 * The Chronicler — minimal Gemini REST client with retry + token accounting.
 * Runs server-side on Railway (GOOGLE_AI_API_KEY never leaves the server).
 */

export interface GeminiResult {
  text: string
  inputTokens: number
  outputTokens: number
  model: string
}

export function chroniclerModel(override?: string | null): string {
  return (override && /^[a-z0-9.\-]+$/i.test(override) ? override : null) || process.env.CHRONICLER_MODEL || 'gemini-2.5-flash'
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function callGemini(opts: {
  prompt: string
  json: boolean
  model?: string | null
  temperature?: number
  maxOutputTokens?: number
}): Promise<GeminiResult> {
  const apiKey = process.env.GOOGLE_AI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY
  if (!apiKey) throw new Error('GOOGLE_AI_API_KEY not configured')
  const model = chroniclerModel(opts.model)
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
  const generationConfig: Record<string, unknown> = {
    temperature: opts.temperature ?? 0.2,
    maxOutputTokens: opts.maxOutputTokens ?? 8192,
    ...(opts.json ? { responseMimeType: 'application/json' } : {}),
  }
  // 2.5 Flash "thinking" tokens bill as output; extraction doesn't need them.
  if (/flash/i.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 }

  let lastErr = ''
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: opts.prompt }] }], generationConfig }),
      signal: AbortSignal.timeout(120_000),
    }).catch((e: unknown) => {
      lastErr = e instanceof Error ? e.message : String(e)
      return null
    })
    if (res && res.ok) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data: any = await res.json()
      const text: string = (data?.candidates?.[0]?.content?.parts || [])
        .map((p: { text?: string }) => p.text || '')
        .join('')
      const u = data?.usageMetadata || {}
      return {
        text,
        inputTokens: Number(u.promptTokenCount || 0),
        outputTokens: Number(u.candidatesTokenCount || 0) + Number(u.thoughtsTokenCount || 0),
        model,
      }
    }
    if (res) {
      lastErr = `HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`
      if (res.status !== 429 && res.status < 500) break // non-retryable
    }
    await sleep(2000 * 2 ** attempt)
  }
  throw new Error(`Gemini call failed: ${lastErr}`)
}
