import "server-only";
import { routerEnabled, routerModel, routerUrl } from './openrouter';

import type { Workspace } from "@/db/schema";
import { createOpenAICompatibleClient, type OpenAICompatibleClient } from "@/lib/ai/openai-client";
import {
  DEFAULT_INFERENCE_MODEL,
  DEFAULT_INFERENCE_URL,
  inferenceToken,
  isLiveKitInferenceConfigured,
} from "@/lib/ai/inference";
import type { ProviderStatus } from "@/lib/types";

export interface ResolvedProvider extends ProviderStatus {
  apiKey: string;
}

interface EnvCandidate {
  key: string;
  label: string;
  baseURL: string;
  model: string;
}

function envCandidates(): EnvCandidate[] {
  return [
    {
      key: "OPENAI_API_KEY",
      label: "OpenAI",
      baseURL: process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1",
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
    },
    {
      key: "OPENROUTER_API_KEY",
      label: "OpenRouter",
      baseURL: "https://openrouter.ai/api/v1",
      model: process.env.OPENROUTER_MODEL?.trim() || "openai/gpt-4o-mini",
    },
    {
      key: "DEEPSEEK_API_KEY",
      label: "DeepSeek",
      baseURL: "https://api.deepseek.com/v1",
      model: process.env.DEEPSEEK_MODEL?.trim() || "deepseek-chat",
    },
    {
      key: "GEMINI_API_KEY",
      label: "Google Gemini",
      baseURL: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash",
    },
    {
      key: "GROQ_API_KEY",
      label: "Groq",
      baseURL: "https://api.groq.com/openai/v1",
      model: process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile",
    },
  ];
}

export function maskKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "not set";
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}••••`;
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function resolveProvider(workspace: Workspace): ResolvedProvider {
  if (routerEnabled()) {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim() ?? '';
    return { configured: Boolean(apiKey), apiKey, apiKeyHint: maskKey(apiKey),
      label: 'OpenRouter / Alibaba', baseURL: routerUrl, model: routerModel, source: 'environment' };
  }
  const workspaceKey = workspace.providerApiKey?.trim() ?? "";
  const workspaceBase = workspace.providerBaseUrl?.trim() ?? "";
  const workspaceModel = workspace.providerModel?.trim() ?? "";

  if (workspaceBase && workspaceModel) {
    const defaultBase = process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1";
    const apiKey = workspaceKey || (workspaceBase === defaultBase ? process.env.OPENAI_API_KEY?.trim() ?? "" : "");
    return {
      configured: true,
      label: workspace.providerLabel?.trim() || "Custom provider",
      baseURL: workspaceBase,
      model: workspaceModel,
      source: "workspace",
      apiKeyHint: maskKey(apiKey),
      apiKey,
    };
  }

  const candidate = envCandidates().find((entry) => Boolean(process.env[entry.key]));
  if (candidate) {
    const apiKey = process.env[candidate.key] ?? "";
    return {
      configured: true,
      label: candidate.label,
      baseURL: candidate.baseURL,
      model: candidate.model,
      source: "environment",
      apiKeyHint: maskKey(apiKey),
      apiKey,
    };
  }

  if (isLiveKitInferenceConfigured()) {
    return {
      configured: true,
      label: "LiveKit Inference Gateway",
      baseURL: DEFAULT_INFERENCE_URL,
      model: DEFAULT_INFERENCE_MODEL,
      source: "environment",
      apiKeyHint: "lk-jwt••••",
      apiKey: "",
    };
  }

  return {
    configured: false,
    label: "Nordic-Omni local brain",
    baseURL: "",
    model: "grounded-receptionist-v1",
    source: "none",
    apiKeyHint: "not set",
    apiKey: "",
  };
}

export async function resolveProviderAsync(workspace: Workspace): Promise<ResolvedProvider> {
  const resolved = resolveProvider(workspace);
  if (resolved.configured && !resolved.apiKey && resolved.baseURL === DEFAULT_INFERENCE_URL) {
    try {
      const token = await inferenceToken();
      return { ...resolved, apiKey: token };
    } catch {
      return {
        configured: false,
        label: "Nordic-Omni local brain",
        baseURL: "",
        model: "grounded-receptionist-v1",
        source: "none",
        apiKeyHint: "not set",
        apiKey: "",
      };
    }
  }
  return resolved;
}

export function providerClient(provider: ResolvedProvider): OpenAICompatibleClient {
  return createOpenAICompatibleClient({
    baseURL: provider.baseURL,
    apiKey: provider.apiKey,
    model: provider.model,
    headers: {
      "HTTP-Referer": "https://nordic-omni.dk",
      "X-Title": "Nordic-Omni Receptionist",
    },
  });
}
