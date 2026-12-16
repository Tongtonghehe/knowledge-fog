import { generateText, Output, createProviderRegistry } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { openai } from "@ai-sdk/openai";
import { google } from "@ai-sdk/google";
import { deepseek } from "@ai-sdk/deepseek";
import type { AppConfig } from "../../config.ts";
import type { Recognizer } from "./index.ts";
import { instructions, renderConversation } from "./prompt.ts";
import { ResultSchema } from "./schema.ts";

const providers = createProviderRegistry({ anthropic, openai, google, deepseek });
const env = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
};
export function keyForModel(model: string) {
  const provider = model.split(":")[0];
  if (!Object.hasOwn(env, provider)) throw new Error("未注册模型厂商 " + provider);
  return env[provider as keyof typeof env];
}

export function createAiSdk(cfg: AppConfig["recognizer"]): Recognizer {
  return {
    async recognize(conv, fields) {
      const result = await generateText({
        model: providers.languageModel(cfg.model as `${keyof typeof env}:${string}`),
        system: instructions(fields),
        prompt: renderConversation(conv),
        output: Output.object({ schema: ResultSchema }),
        maxOutputTokens: cfg.maxTokens,
        providerOptions: cfg.providerOptions,
      });
      return {
        candidates: ResultSchema.parse(result.output).candidates,
        usage: { inputTokens: result.usage.inputTokens ?? 0, outputTokens: result.usage.outputTokens ?? 0 },
      };
    },
  };
}
