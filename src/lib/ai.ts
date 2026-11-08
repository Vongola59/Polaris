import { openai } from '@inngest/agent-kit';

/**
 * 阿里云百炼（DashScope）OpenAI 兼容模式配置。
 *
 * 百炼提供与 OpenAI 协议兼容的 endpoint，所以直接用 openai() 工厂即可，
 * 不需要额外 SDK。切换其它模型厂商时，原则上只要改 BASE_URL + MODEL + API_KEY。
 *
 * 文档：https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope
 */

const BAILIAN_BASE_URL =
  process.env.BAILIAN_BASE_URL ??
  'https://dashscope.aliyuncs.com/compatible-mode/v1';

/** 默认用 qwen-plus（速度/质量/价格比较均衡），可用 BAILIAN_MODEL 覆盖 */
export const DEFAULT_BAILIAN_MODEL = process.env.BAILIAN_MODEL ?? 'qwen-plus';

const getApiKey = (): string => process.env.DASHSCOPE_API_KEY ?? '';

/** 单轮纯文本补全（用于编辑器的行内建议、选中代码改写） */
export async function bailianChatCompletion(prompt: string): Promise<string> {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error(
      'DASHSCOPE_API_KEY 未配置：请在 .env.local 中填入阿里云百炼的 API Key'
    );
  }

  const response = await fetch(`${BAILIAN_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: DEFAULT_BAILIAN_MODEL,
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
    const detail = await response.text().catch(() => '');
    throw new Error(
      `Bailian API error: ${response.status} ${response.statusText}${detail ? ` - ${detail}` : ''}`
    );
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content ?? '';
}

/** Agent Kit 使用的模型实例（Agent 循环、工具调用都走这个） */
export const bailianAgentModel = openai({
  model: DEFAULT_BAILIAN_MODEL,
  apiKey: getApiKey(),
  baseUrl: BAILIAN_BASE_URL,
});