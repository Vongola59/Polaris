import { generateText, type LanguageModel } from "ai";

/**
 * 判断这条用户消息是否真的要求改项目。
 *
 * 背景：qwen 在 auto 模式下不会主动发 tool call，所以改代码类请求必须
 * 用 toolChoice="required" 推它一把。但纯建议/解释类问题不该被强制调工具，
 * 否则会多一轮 list/read、增加延迟和成本，甚至生成不需要的提案。
 *
 * 策略：明确的编辑动词直接判 EDIT；明确的问题句式直接判 CHAT；
 * 两者都不明确的才花一次很小的模型调用做兜底分类。
 */

const EXPLICIT_EDIT =
  /(创建|新增|添加|加上|加入|加一个|加个|实现|修改|改成|改为|调整|替换|删除|移除|重命名|修复|重构|写一个|写个|做一个|做个|生成|接入|集成|补充|完善|create|add|implement|modify|change|update|delete|remove|rename|fix|write|refactor|replace|integrate)/i;

const ADVICE_QUESTION =
  /(怎么|如何|为什么|为何|建议|解释|区别|原理|分析|是否|能不能|可以吗|吗\s*[?？]|what|why|how|explain|advice|difference|review)/i;

const CLASSIFIER_SYSTEM = `You classify a user's message for a coding assistant.
Reply with exactly one word:
EDIT - the user wants to create, modify, delete or rename project files, or implement/fix code.
CHAT - the user only asks a question, wants advice, an explanation, or is discussing the project.
Do not explain. Reply only EDIT or CHAT.`;

export const classifyNeedsWrite = async (
  model: LanguageModel,
  message: string
): Promise<boolean> => {
  if (EXPLICIT_EDIT.test(message)) {
    return true;
  }

  if (ADVICE_QUESTION.test(message)) {
    return false;
  }

  try {
    const { text } = await generateText({
      model,
      system: CLASSIFIER_SYSTEM,
      prompt: message,
      maxOutputTokens: 8,
      temperature: 0,
    });

    return /edit/i.test(text);
  } catch {
    // 分类失败时保守处理：不强制工具，避免给纯问题制造副作用
    return false;
  }
};
