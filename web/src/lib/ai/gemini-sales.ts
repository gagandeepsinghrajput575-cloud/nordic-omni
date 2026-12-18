import { InferenceError } from './inference';

export const SALES_MODEL = 'gemini-4-hydrogen';

export async function geminiSalesReply(input: {
  apiKey: string;
  system: string;
  user: string;
  schema: Record<string, unknown>;
  maxTokens: number | null;
  timeoutMs: number | null;
}): Promise<unknown> {
  const schema = { ...input.schema };
  delete schema.$schema;
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${SALES_MODEL}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': input.apiKey },
        cache: 'no-store',
        signal: input.timeoutMs === null ? undefined : AbortSignal.timeout(input.timeoutMs),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: input.system }] },
          contents: [{ role: 'user', parts: [{ text: input.user }] }],
          generationConfig: {
            thinkingConfig: { thinkingLevel: 'MEDIUM' },
            responseMimeType: 'application/json',
            responseJsonSchema: schema,
            ...(input.maxTokens === null ? {} : { maxOutputTokens: input.maxTokens }),
          },
        }),
      },
    );
    if (!response.ok) throw new InferenceError('Gemini request failed.', response.status);
    const data = await response.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts
      ?.filter(part => !part.thought).map(part => part.text ?? '').join('');
    if (!text) throw new InferenceError('Gemini returned no answer.');
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof InferenceError) throw error;
    if (error instanceof Error && error.name === 'TimeoutError') throw new InferenceError('Gemini timed out.', 504);
    throw new InferenceError('Gemini response unavailable.');
  }
}
