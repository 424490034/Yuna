/**
 * @jest-environment node
 */
// info Native File Support 单元测试
// info 覆盖 image/pdf/audio/video 原生输入判定、第一方 Provider 白名单、强制文本提取

import { resolveNativeFileSupport } from '../nativeFileSupport';

// info 构建测试用 model
function makeModel(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { id: 'openai::gpt-4o', name: 'gpt-4o', ...overrides };
}

// info 构建测试用 provider
function makeProvider(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { id: 'openai', ...overrides };
}

describe('resolveNativeFileSupport', () => {
  // info OpenAI Responses LLM 模型支持原生 PDF
  it('OpenAI Responses LLM 模型支持原生 PDF', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'openai' }) as never,
      makeModel({ id: 'openai::gpt-4o', name: 'gpt-4o' }) as never,
      'openai',
    );
    expect(ns.pdf).toBe(true);
    expect(typeof ns.image).toBe('boolean');
  });

  // info Anthropic 模型支持原生 PDF
  it('Anthropic 模型支持原生 PDF', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'anthropic' }) as never,
      makeModel({
        id: 'anthropic::claude-3-5-sonnet',
        name: 'claude-3-5-sonnet',
      }) as never,
      'anthropic',
    );
    expect(ns.pdf).toBe(true);
  });

  // info Gemini 模型支持原生 PDF
  it('Gemini 模型支持原生 PDF', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'google' }) as never,
      makeModel({ id: 'google::gemini-2.5-pro', name: 'gemini-2.5-pro' }) as never,
      'google',
    );
    expect(ns.pdf).toBe(true);
  });

  // info openai-compatible 聚合器不支持原生 PDF
  it('openai-compatible 聚合器不支持原生 PDF', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'somehub' }) as never,
      makeModel({ id: 'somehub::gpt-4o', name: 'gpt-4o' }) as never,
      'openai-compatible',
    );
    expect(ns.pdf).toBe(false);
  });

  // info 音频能力基于模型 capabilities 数组
  it('音频能力基于模型 capabilities 数组', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'somehub' }) as never,
      makeModel({
        id: 'somehub::gemini-audio',
        name: 'gemini-audio',
        capabilities: ['audio_recognition'],
      }) as never,
      'openai-compatible',
    );
    expect(ns.audio).toBe(true);
    expect(ns.video).toBe(false);
    expect(ns.pdf).toBe(false);
  });

  // info qiniu Provider 强制文本提取
  it('qiniu Provider 强制文本提取', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'qiniu' }) as never,
      makeModel({ id: 'qiniu::gpt-4o', name: 'gpt-4o' }) as never,
      'openai',
    );
    expect(ns.pdf).toBe(false);
  });

  // info qiniu 作为 presetProviderId 也强制文本提取
  it('qiniu 作为 presetProviderId 也强制文本提取', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'wrapper', presetProviderId: 'qiniu' }) as never,
      makeModel({ id: 'wrapper::gpt-4o', name: 'gpt-4o' }) as never,
      'openai',
    );
    expect(ns.pdf).toBe(false);
  });

  // info 图像基于视觉模型判定
  it('图像基于视觉模型判定（gpt-4o 推断为 vision）', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'somehub' }) as never,
      makeModel({ id: 'somehub::gpt-4o', name: 'gpt-4o' }) as never,
      'openai-compatible',
    );
    expect(ns.image).toBe(true);
  });

  // info 图像能力基于 capabilities 数组
  it('图像能力基于 capabilities 数组', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'somehub' }) as never,
      makeModel({
        id: 'somehub::text-model',
        name: 'text-model',
        capabilities: ['vision'],
      }) as never,
      'openai-compatible',
    );
    expect(ns.image).toBe(true);
  });

  // info video 能力基于 capabilities 数组
  it('video 能力基于 capabilities 数组', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'google' }) as never,
      makeModel({
        id: 'google::gemini-2.5-pro',
        name: 'gemini-2.5-pro',
        capabilities: ['video'],
      }) as never,
      'google',
    );
    expect(ns.video).toBe(true);
  });

  // info Azure Responses 端点 + OpenAI LLM 模型支持原生 PDF
  it('Azure Responses 端点 + OpenAI LLM 模型支持原生 PDF', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'azure' }) as never,
      makeModel({ id: 'azure::gpt-4o', name: 'gpt-4o' }) as never,
      'azure-responses',
    );
    expect(ns.pdf).toBe(true);
  });

  // info Bedrock 端点 + Anthropic 模型支持原生 PDF
  it('Bedrock 端点 + Anthropic 模型支持原生 PDF', () => {
    const ns = resolveNativeFileSupport(
      makeProvider({ id: 'bedrock' }) as never,
      makeModel({
        id: 'bedrock::claude-3-5-sonnet',
        name: 'claude-3-5-sonnet',
      }) as never,
      'bedrock',
    );
    expect(ns.pdf).toBe(true);
  });
});
