export const routerEnabled = () => process.env.OPENROUTER_PINNED === '1';
export const routerUrl = 'https://openrouter.ai/api/v1';
export const routerModel = 'deepseek/deepseek-v4.1-flash-1214';
export const routerOptions = {
  provider: { only: ['alibaba'], allow_fallbacks: false },
  reasoning: { effort: 'high' },
};

// Mark only the system prefix. Cache eligibility depends on the endpoint.
export function routerSystemPrefix(text: string) {
  return [{ type: 'text', text, cache_control: { type: 'ephemeral' } }];
}

export function reportCache(usage: unknown) {
  const stats = usage as { prompt_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } | undefined;
  if (stats?.prompt_tokens_details?.cached_tokens != null) {
    console.info('[OpenRouter] prompt tokens', stats.prompt_tokens, 'cached', stats.prompt_tokens_details.cached_tokens);
  }
}
