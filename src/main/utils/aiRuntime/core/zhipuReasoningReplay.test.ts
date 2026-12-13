import type { LanguageModelV3CallOptions } from '@ai-sdk/provider';
import { resolveModelCapabilities } from './modelCapabilities';
import { buildChatCompletionsBody } from './nativeRequestBody';

/** 出站 assistant 消息（仅保留断言所需字段） */
interface ProjectedAssistantMessage {
  role: string;
  content: unknown;
  reasoning_content?: string;
}

/**
 * 构造多轮历史：首轮 assistant 带真实思考，次轮 assistant 缺失思考。
 * 用于验证「有真实思考则回传、缺失不伪造」的软性回放语义。
 */
function makeMultiTurnPrompt(): LanguageModelV3CallOptions {
  return {
    prompt: [
      { role: 'user', content: [{ type: 'text', text: '第一问' }] },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: '真实思考过程' },
          { type: 'text', text: '第一答' },
        ],
      },
      { role: 'user', content: [{ type: 'text', text: '第二问' }] },
      {
        role: 'assistant',
        content: [{ type: 'text', text: '第二答' }],
      },
    ],
  } as LanguageModelV3CallOptions;
}

/**
 * 走真实能力解析与请求体装配链路（与运行时一致），返回投影后的 assistant 消息。
 * @param modelId 模型标识
 * @param vendorId 厂商标识
 */
function projectAssistantMessages(
  modelId: string,
  vendorId: string,
): ProjectedAssistantMessage[] {
  // 解析厂商能力位（zai/zhipu 默认声明 reasoning_content 软性回放）
  const capabilities = resolveModelCapabilities(modelId, vendorId, 'openai-completions');
  // 真实请求体装配：历史消息投影为 OpenAI chat/completions 消息
  const body = buildChatCompletionsBody(modelId, makeMultiTurnPrompt(), false, capabilities);
  const messages = body.messages as ProjectedAssistantMessage[];
  return messages.filter((message) => message.role === 'assistant');
}

/** zhipu/glm 跨轮 reasoning_content 软性回放回归 */
describe('zhipu/glm 历史 reasoning_content 软性回放', () => {
  it.each([
    ['glm-5', 'zhipu'],
    ['glm-4.7', 'zhipu'],
    ['glm-5', 'zai'],
    ['glm-4.7', 'zai'],
  ])('%s/%s：多轮历史带真实思考时回传 reasoning_content', (modelId, vendorId) => {
    const assistants = projectAssistantMessages(modelId, vendorId);
    // 多轮投影：两条 assistant 历史均保留
    expect(assistants).toHaveLength(2);
    // 首轮真实思考按 reasoning_content 回传，且正文不被思考内容污染
    expect(assistants[0]!.reasoning_content).toBe('真实思考过程');
    expect(assistants[0]!.content).toBe('第一答');
  });

  it.each([
    ['glm-5', 'zhipu'],
    ['glm-4.7', 'zhipu'],
    ['glm-5', 'zai'],
    ['glm-4.7', 'zai'],
  ])('%s/%s：历史缺失思考时不合成占位', (modelId, vendorId) => {
    const assistants = projectAssistantMessages(modelId, vendorId);
    // 次轮无思考正文：不得写入 reasoning_content 键（含空串占位）
    expect('reasoning_content' in assistants[1]!).toBe(false);
    expect(assistants[1]!.content).toBe('第二答');
  });
});
