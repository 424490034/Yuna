/**
 * @jest-environment node
 */
// info 请求组装兼容层单元测试（P1 批）— 视觉占位符 / 输出钳制 / stop 单值自适应
// info 覆盖：responses 路径文本模型图片剥离 + 占位；输出上限 64000 钳制；stop 单值字符串形态

import { buildChatCompletionsBody } from '../nativeRequestBody';
import { buildResponsesBody } from '../nativeResponsesRequestBody';
import { NON_VISION_IMAGE_PLACEHOLDER, clampProviderOutputTokens } from '../requestCompatCore';
import type { LanguageModelV3CallOptions, LanguageModelV3Prompt } from '@ai-sdk/provider';

/** 构造带图片附件的 user 消息（file part 形态） */
function userMessageWithImage(): LanguageModelV3Prompt[number] {
  return {
    role: 'user',
    content: [
      { type: 'text', text: '看这张图' },
      { type: 'file', mediaType: 'image/png', data: new Uint8Array([1, 2, 3]) },
    ],
  } as unknown as LanguageModelV3Prompt[number];
}

function opts(prompt: LanguageModelV3Prompt, extra?: Record<string, unknown>): LanguageModelV3CallOptions {
  return { prompt, ...extra } as unknown as LanguageModelV3CallOptions;
}

describe('视觉守卫（文本模型图片剥离 + 占位符）', () => {
  it('completions：不支持视觉的模型收到图片 → 剥离图片且注入占位文本（模型可感知）', () => {
    const body = buildChatCompletionsBody('deepseek-chat', opts([userMessageWithImage()]), false);
    const messages = body.messages as Array<Record<string, unknown>>;
    const userContent = messages[0].content as string;
    expect(userContent).toContain('看这张图');
    expect(userContent).toContain(NON_VISION_IMAGE_PLACEHOLDER);
  });

  it('responses：不支持视觉的模型收到图片 → 剥离 input_image 且注入占位 input_text', () => {
    const body = buildResponsesBody(
      'deepseek-chat',
      opts([userMessageWithImage()]),
      false,
      'deepseek'
    );
    const input = body.input as Array<Record<string, unknown>>;
    const userTurn = input[0] as { role: string; content: Array<Record<string, unknown>> };
    expect(userTurn.role).toBe('user');
    expect(userTurn.content.some((part) => part.type === 'input_image')).toBe(false);
    expect(
      userTurn.content.some(
        (part) => part.type === 'input_text' && String(part.text).includes(NON_VISION_IMAGE_PLACEHOLDER)
      )
    ).toBe(true);
  });
});

describe('输出上限钳制（provider 级 64000 天花板）', () => {
  it('clampProviderOutputTokens：取请求值与天花板较小者', () => {
    expect(clampProviderOutputTokens(200000)).toBe(64000);
    expect(clampProviderOutputTokens(16384)).toBe(16384);
  });

  it('responses：max_output_tokens 超天花板 → 钳到 64000', () => {
    const body = buildResponsesBody(
      'deepseek-chat',
      opts([{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], { maxOutputTokens: 200000 }),
      false,
      'deepseek'
    );
    expect(body.max_output_tokens).toBe(64000);
  });

  it('completions：max_tokens 超天花板 → 钳到 64000', () => {
    const body = buildChatCompletionsBody(
      'deepseek-chat',
      opts([{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], { maxOutputTokens: 200000 }),
      false
    );
    expect(body.max_tokens).toBe(64000);
  });
});

describe('stop 单值自适应（completions）', () => {
  it('单个停止序列 → 字符串形态（严格端点兼容）', () => {
    const body = buildChatCompletionsBody(
      'deepseek-chat',
      opts([{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], { stopSequences: ['END'] }),
      false
    );
    expect(body.stop).toBe('END');
  });

  it('多个停止序列 → 数组形态（上限 4 保留）', () => {
    const body = buildChatCompletionsBody(
      'deepseek-chat',
      opts(
        [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        { stopSequences: ['A', 'B', 'C'] }
      ),
      false
    );
    expect(body.stop).toEqual(['A', 'B', 'C']);
  });
});
