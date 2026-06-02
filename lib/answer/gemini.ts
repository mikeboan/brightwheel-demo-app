import {
  GoogleGenerativeAI,
  SchemaType,
  type GenerateContentResult,
  type GenerativeModel,
  type ResponseSchema,
} from "@google/generative-ai";
import type { LlmClient, RawAnswer } from "./types.ts";
import type { DraftLlm, RawDraft } from "./draftEntry.ts";
import type {
  ClusterLabel,
  ClusterLabeler,
  RawLabels,
} from "../operator/labelCluster.ts";
import { buildLabelPrompt, interpretLabels } from "../operator/labelCluster.ts";
import { createGeminiLog, describePrompt, tokensOf } from "./geminiLog.ts";

type ClientOptions = { apiKey?: string; model?: string };

/**
 * Shared operational logger for the generateContent-based clients. Logs each
 * prompt, its token usage, and any quota/retry info on failure. Off in
 * production by default; see `geminiLog.ts` for the `GEMINI_LOG` switch.
 */
const log = createGeminiLog();

/** Token usage extracted from a generateContent result, for the response log. */
const usageMeta = (result: GenerateContentResult) => {
  const tokens = tokensOf(result.response.usageMetadata);
  return tokens ? { tokens } : {};
};

/**
 * Default model for the generateContent-based clients. A current flash model
 * confirmed available for this key via the ListModels endpoint, supporting
 * generateContent + JSON structured output. (gemini-1.5-flash was retired and
 * returns 404.) Override per-client with the `model` option.
 */
const DEFAULT_MODEL = "gemini-2.5-flash";

/**
 * Gemini adapter for the LlmClient port (the impure edge). Uses structured
 * JSON output (responseMimeType + responseSchema) so the model returns the
 * RawAnswer shape directly. Thin by design: it does no interpretation — that
 * lives in the pure `interpret` function. Manually verified at integration
 * time via the eval harness (npm run eval); not covered by unit tests because
 * it makes a network call.
 *
 * Construction is side-effect-free: the model (and the API-key check) is
 * deferred to the first call so importing this module — and the store that
 * wires it — never requires GEMINI_API_KEY at build/import time.
 */
export function createGeminiClient(options?: ClientOptions): LlmClient {
  const model = lazyModel(RAW_ANSWER_SCHEMA, options);
  const name = modelName(options);

  return {
    async generateAnswer(prompt: string): Promise<RawAnswer> {
      const result = await log.call(
        "answer",
        { model: name, ...describePrompt(prompt, log.verbose) },
        () => model().generateContent(prompt),
        usageMeta,
      );
      return JSON.parse(result.response.text()) as RawAnswer;
    },
  };
}

/**
 * Gemini adapter for the DraftLlm port. Same thin, lazily-constructed pattern
 * as the answer client, with a schema matching RawDraft. Manually verified at
 * integration time; not unit-tested against the network.
 */
export function createGeminiDraftClient(options?: ClientOptions): DraftLlm {
  const model = lazyModel(RAW_DRAFT_SCHEMA, options);
  const name = modelName(options);

  return {
    async generateDraft(prompt: string): Promise<RawDraft> {
      const result = await log.call(
        "draft",
        { model: name, ...describePrompt(prompt, log.verbose) },
        () => model().generateContent(prompt),
        usageMeta,
      );
      return JSON.parse(result.response.text()) as RawDraft;
    },
  };
}

/**
 * Gemini adapter for the ClusterLabeler port. Reuses the proven generateContent
 * JSON path (gemini-2.5-flash) with a batch schema, naming ALL clusters in a
 * single request, then validates via the pure interpretLabels (per-cluster
 * representative fallback). One call per dashboard load regardless of theme
 * count — the rate-limit win. Lazy; not unit-tested against the network.
 */
export function createGeminiLabelClient(
  options?: ClientOptions,
): ClusterLabeler {
  const model = lazyModel(RAW_LABELS_SCHEMA, options);
  const name = modelName(options);

  return {
    async labelAll(clusters): Promise<ClusterLabel[]> {
      if (clusters.length === 0) return [];
      const prompt = buildLabelPrompt(clusters);
      const result = await log.call(
        "label",
        { model: name, clusters: clusters.length, ...describePrompt(prompt, log.verbose) },
        () => model().generateContent(prompt),
        usageMeta,
      );
      const raw = JSON.parse(result.response.text()) as RawLabels;
      return interpretLabels(raw, clusters);
    },
  };
}

/**
 * Return a memoized getter that builds the Gemini model on first use. The
 * API-key lookup and model construction happen lazily, so merely creating a
 * client (or importing a module that does) has no side effects and needs no
 * key — only an actual generate call does.
 */
/** The model name a client will use, for logging (mirrors buildModel's choice). */
function modelName(options?: ClientOptions): string {
  return options?.model ?? DEFAULT_MODEL;
}

function lazyModel(
  responseSchema: ResponseSchema,
  options?: ClientOptions,
): () => GenerativeModel {
  let cached: GenerativeModel | undefined;
  return () => {
    if (!cached) cached = buildModel(responseSchema, options);
    return cached;
  };
}

function buildModel(
  responseSchema: ResponseSchema,
  options?: ClientOptions,
): GenerativeModel {
  const apiKey = options?.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set");
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  return genAI.getGenerativeModel({
    model: options?.model ?? DEFAULT_MODEL,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema,
    },
  });
}

const RAW_ANSWER_SCHEMA: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    status: {
      type: SchemaType.STRING,
      format: "enum",
      enum: ["answered", "unsure", "clarify"],
      description:
        "answered if grounded in the knowledge base; clarify if the answer " +
        "varies by location/program and the parent has not said which; else unsure",
    },
    answer: {
      type: SchemaType.STRING,
      description: "the answer text when status is answered",
      nullable: true,
    },
    reason: {
      type: SchemaType.STRING,
      description: "why the question could not be answered, when unsure",
      nullable: true,
    },
    citations: {
      type: SchemaType.ARRAY,
      items: { type: SchemaType.STRING },
      description: "ids of knowledge base entries used",
      nullable: true,
    },
    sensitive: {
      type: SchemaType.BOOLEAN,
      description: "true for health/injury/medication/allergy questions",
      nullable: true,
    },
    category: {
      type: SchemaType.STRING,
      format: "enum",
      enum: ["health", "injury", "medication", "allergy", "other"],
      description: "the sensitive category when sensitive is true",
      nullable: true,
    },
    clarifyPrompt: {
      type: SchemaType.STRING,
      description: "the disambiguation question to ask, when status is clarify",
      nullable: true,
    },
    options: {
      type: SchemaType.ARRAY,
      description: "the disambiguation choices, when status is clarify",
      nullable: true,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          label: {
            type: SchemaType.STRING,
            description: "short chip text, e.g. the location name",
          },
          query: {
            type: SchemaType.STRING,
            description: "a complete unambiguous rephrasing for this option",
          },
        },
        required: ["label", "query"],
      },
    },
  },
  required: ["status"],
};

const RAW_DRAFT_SCHEMA: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    title: {
      type: SchemaType.STRING,
      description: "short handbook entry title; empty string if none possible",
    },
    body: {
      type: SchemaType.STRING,
      description: "the entry body text; empty string if none possible",
    },
  },
  required: ["title", "body"],
};

const RAW_LABELS_SCHEMA: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    labels: {
      type: SchemaType.ARRAY,
      description:
        "one entry per input group, in the same order as the groups given",
      items: {
        type: SchemaType.OBJECT,
        properties: {
          label: {
            type: SchemaType.STRING,
            description: "short theme label, 2-4 words",
          },
          topic: {
            type: SchemaType.STRING,
            description:
              "suggested handbook topic that would answer the group's questions",
          },
        },
        required: ["label", "topic"],
      },
    },
  },
  required: ["labels"],
};
