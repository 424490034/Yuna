/**
 * 原生工具能力剥离单测（能力位驱动，三条请求构建路径共用）。
 *
 * 口径：
 * - supportsTools=false 时 chat/completions 与 Responses 请求体不携带 tools/tool_choice；
 * - SDK 调用参数剥离供内联工具中间件使用（Anthropic SDK 路径）；
 * - supportsTools=true 或缺省能力位时零变化。
 */

import type { LanguageModelV3CallOptions } from '@ai-sdk/provider';
import { buildChatCompletionsBody } from '../nativeRequestBody';
import { buildResponsesBody } from '../nativeResponsesRequestBody';
import {
  shouldStripNativeTools,
  stripNativeToolsFromCallOptions,
} from '../toolCapabilityStrip';
import type { ModelCapabilities } from '../types';

/** 构造能力位（仅关注 supportsTools，其余字段取安全缺省） */
function caps(supportsTools: boolean): ModelCapabilities {
  return {
    contextWindow: 128_000,
    supportsTools,
    supportsReasoning: false,
    supportsVision: false,
  };
}

/** 构造最小调用选项（chat/completions 路径） */
function chatOptions(): LanguageModelV3CallOptions {
  return {
    prompt: [
      {
        role: 'user',
        content: [{ type: 'text', text: 'hi' }],
      },
    ],
    tools: [
      {
        type: 'function',
        name: 'read',
        description: 'r',
        inputSchema: { type: 'object', properties: {} },
      },
    ],
  };
}

describe('shouldStripNativeTools（能力位唯一判定源）', () => {
  it('supportsTools=false 时判定剥离', () => {
    expect(shouldStripNativeTools(caps(false))).toBe(true);
  });

  it('supportsTools=true 与缺省能力位不剥离', () => {
    expect(shouldStripNativeTools(caps(true))).toBe(false);
    expect(shouldStripNativeTools(undefined)).toBe(false);
  });
});

describe('buildChatCompletionsBody · supportsTools=false 剥离', () => {
  it('tools 与 tool_choice 一并移除', () => {
    const body = buildChatCompletionsBody('m', chatOptions(), false, caps(false));
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
  });

  it('supportsTools=true 路径零变化（tools 照常发送）', () => {
    const body = buildChatCompletionsBody('m', chatOptions(), false, caps(true));
    expect(Array.isArray(body.tools)).toBe(true);
    expect(body.tool_choice).toBe('auto');
  });
});

describe('buildResponsesBody · supportsTools=false 剥离', () => {
  it('body.tools 与 body.tool_choice 一并移除', () => {
    const body = buildResponsesBody(
      'm',
      chatOptions(),
      false,
      'openai',
      undefined,
      false,
      false,
      caps(false),
    );
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
  });

  it('能力位缺省时行为零变化（tools 照常发送）', () => {
    const body = buildResponsesBody('m', chatOptions(), false, 'openai');
    expect(Array.isArray(body.tools)).toBe(true);
  });
});

describe('stripNativeToolsFromCallOptions（SDK 路径中间件用）', () => {
  it('移除 tools 与 toolChoice，其余参数保留', () => {
    const options = {
      prompt: [],
      tools: chatOptions().tools,
      toolChoice: { type: 'auto' as const },
      temperature: 0.5,
    };
    const stripped = stripNativeToolsFromCallOptions(options);
    expect(stripped.tools).toBeUndefined();
    expect(stripped.toolChoice).toBeUndefined();
    expect(stripped.temperature).toBe(0.5);
    expect(stripped.prompt).toEqual([]);
  });
});
