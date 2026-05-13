import { openai } from '@inngest/agent-kit';

export const DEFAULT_SILICONFLOW_MODEL = 'zai-org/GLM-4.6';

export async function siliconflowChatCompletion(prompt: string): Promise<string> {
  const response = await fetch('https://api.siliconflow.cn/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${process.env.SILICONFLOW_API_KEY!}`,
      'HTTP-Referer': 'https://polaris.ai',
      'X-Title': 'Polaris AI',
    },
    body: JSON.stringify({
      model: DEFAULT_SILICONFLOW_MODEL,
      messages: [
        {
          role: 'user',
          content: prompt,
        },
      ],
      temperature: 0.7,
      max_tokens: 512,
    }),
    signal: AbortSignal.timeout(60000),
  });

  if (!response.ok) {
    throw new Error(`SiliconFlow API error: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  return data.choices[0]?.message?.content || '';
}

export const siliconflowAgentModel = openai({
  model: DEFAULT_SILICONFLOW_MODEL,
  apiKey: process.env.SILICONFLOW_API_KEY!,
  baseUrl: 'https://api.siliconflow.cn/v1',
});
