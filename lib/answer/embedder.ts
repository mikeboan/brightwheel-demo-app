import { GoogleGenerativeAI } from '@google/generative-ai';
import { createGeminiLog } from './geminiLog.ts';

/** Port for turning text into embedding vectors. Faked in tests. */
export type Embedder = {
  embed(text: string): Promise<number[]>;
  embedMany(texts: string[]): Promise<number[][]>;
};

type EmbedderOptions = { apiKey?: string; model?: string };

/**
 * Operational logger for the embedding edge. Embedding responses carry no token
 * usage, so we log request size (count + chars) and the returned vector
 * count/dimension; failures log quota/retry info like the other clients. Off in
 * production by default — see `geminiLog.ts` for the `GEMINI_LOG` switch.
 */
const log = createGeminiLog();

/**
 * Default embedding model. Confirmed via single live smoke calls that the SDK
 * shapes are `model.embedContent(text)` -> `result.embedding.values` and
 * `model.batchEmbedContents({ requests })` -> `result.embeddings[i].values`.
 * (text-embedding-004 returns 404 for this key; gemini-embedding-001 is the
 * available embedContent model per ListModels.)
 */
const DEFAULT_EMBED_MODEL = 'gemini-embedding-001';

/**
 * Gemini adapter for the Embedder port. Lazily constructed and side-effect-free
 * on creation (the API-key check and model build are deferred to first use), so
 * importing the module/store never requires a key at build time.
 *
 * `embedMany` issues a single batchEmbedContents request for all texts, keeping
 * the call burst to one request per clustering pass.
 */
export function createGeminiEmbedder(options?: EmbedderOptions): Embedder {
  let cached: ReturnType<GoogleGenerativeAI['getGenerativeModel']> | undefined;

  const model = () => {
    if (!cached) {
      const apiKey = options?.apiKey ?? process.env.GEMINI_API_KEY;
      if (!apiKey) throw new Error('GEMINI_API_KEY is not set');
      const genAI = new GoogleGenerativeAI(apiKey);
      cached = genAI.getGenerativeModel({
        model: options?.model ?? DEFAULT_EMBED_MODEL,
      });
    }
    return cached;
  };

  return {
    async embed(text: string): Promise<number[]> {
      const [vector] = await this.embedMany([text]);
      return vector;
    },

    async embedMany(texts: string[]): Promise<number[][]> {
      if (texts.length === 0) return [];
      const result = await log.call(
        'embed',
        {
          model: options?.model ?? DEFAULT_EMBED_MODEL,
          texts: texts.length,
          chars: texts.reduce((sum, t) => sum + t.length, 0),
        },
        () =>
          model().batchEmbedContents({
            requests: texts.map((text) => ({
              content: { role: 'user', parts: [{ text }] },
            })),
          }),
        (r) => ({ vectors: r.embeddings.length, dims: r.embeddings[0]?.values.length ?? 0 }),
      );
      return result.embeddings.map((e) => e.values);
    },
  };
}
