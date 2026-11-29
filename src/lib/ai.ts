import { createOpenAI } from "@ai-sdk/openai";

/**
 * 阿里云百炼（DashScope）OpenAI 兼容模式配置。
 *
 * 百炼提供与 OpenAI 协议兼容的 endpoint，所以直接用 @ai-sdk/openai 的
 * createOpenAI 工厂即可，不需要额外 SDK。切换厂商时原则上只改
 * BASE_URL + MODEL + API_KEY。
 *
 * 文档：https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope
 */

const BAILIAN_BASE_URL =
  process.env.BAILIAN_BASE_URL ??
  "https://dashscope.aliyuncs.com/compatible-mode/v1";

/** 默认用 qwen-plus（速度/质量/价格比较均衡），可用 BAILIAN_MODEL 覆盖 */
export const DEFAULT_BAILIAN_MODEL = process.env.BAILIAN_MODEL ?? "qwen-plus";

const getApiKey = (): string => process.env.DASHSCOPE_API_KEY ?? "";

/**
 * 流式对话 / 工具调用使用的模型。
 *
 * 用函数而不是模块级常量：模块加载时环境变量可能还没注入，
 * 而且单测里可以按需改 env。
 */
export const getBailianModel = () => {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error(
      "DASHSCOPE_API_KEY 未配置：请在 .env.local 中填入阿里云百炼的 API Key"
    );
  }

  const provider = createOpenAI({
    apiKey,
    baseURL: BAILIAN_BASE_URL,
  });

  // 注意：@ai-sdk/openai v3 的 provider(modelId) 默认走 Responses API（/responses），
  // 百炼兼容模式只实现了 /chat/completions，必须显式用 .chat。
  return provider.chat(DEFAULT_BAILIAN_MODEL);
};

/** 单轮纯文本补全（用于编辑器的行内建议、选中代码改写） */
export async function bailianChatCompletion(prompt: string): Promise<string> {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error(
      "DASHSCOPE_API_KEY 未配置：请在 .env.local 中填入阿里云百炼的 API Key"
    );
  }

  const response = await fetch(`${BAILIAN_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: DEFAULT_BAILIAN_MODEL,
      messages: [
        {
          role: "user",
          content: prompt,
        },
      ],
      temperature: 0.7,
      max_tokens: 512,
    }),
    signal: AbortSignal.timeout(60000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Bailian API error: ${response.status} ${response.statusText}${
        detail ? ` - ${detail}` : ""
      }`
    );
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content ?? "";
}