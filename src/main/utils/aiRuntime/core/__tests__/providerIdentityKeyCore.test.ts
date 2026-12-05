/**
 * @jest-environment node
 */
// info Provider 身份键映射层单测：跨大小写/路径稳定、可选段往返、别名归一

import { deriveProviderIdentityKey, parseProviderIdentityKey } from '../providerIdentityKeyCore';
import { canonicalProviderType } from '../providerPresetRegistry';

describe('deriveProviderIdentityKey', () => {
  it('大小写/协议前缀/尾斜杠差异不影响身份键', () => {
    const first = deriveProviderIdentityKey({
      providerType: 'Google-Gemini',
      apiProtocol: 'OpenAI-Completions',
      baseUrl: 'https://API.Example.com/v1/',
      accountKey: 'acc',
      buildVersion: '19.4.0',
    });
    const second = deriveProviderIdentityKey({
      providerType: 'google-interactions',
      apiProtocol: 'openai-completions',
      baseUrl: 'api.example.com',
      accountKey: 'acc',
      buildVersion: '19.4.0',
    });
    expect(first).toBe(second);
  });

  it('账户与构建版本差异产生不同身份键', () => {
    const base = {
      providerType: 'openai',
      apiProtocol: 'openai-responses',
      baseUrl: 'api.openai.com',
    };
    expect(
      deriveProviderIdentityKey({ ...base, accountKey: 'account-a' }),
    ).not.toBe(deriveProviderIdentityKey({ ...base, accountKey: 'account-b' }));
    expect(
      deriveProviderIdentityKey({ ...base, buildVersion: '1' }),
    ).not.toBe(deriveProviderIdentityKey({ ...base, buildVersion: '2' }));
  });
});

describe('parseProviderIdentityKey', () => {
  it('派生键可往返还原全部分段（含特殊字符）', () => {
    const key = deriveProviderIdentityKey({
      providerType: 'custom',
      apiProtocol: 'anthropic-messages',
      baseUrl: 'https://relay.local:8443/v1',
      accountKey: 'acc|1/中文',
      buildVersion: '2026-12-03',
    });
    expect(parseProviderIdentityKey(key)).toEqual({
      providerType: 'custom',
      apiProtocol: 'anthropic-messages',
      host: 'relay.local:8443',
      accountKey: 'acc|1/中文',
      buildVersion: '2026-12-03',
    });
  });

  it('缺失可选分段解析为 undefined', () => {
    expect(parseProviderIdentityKey(deriveProviderIdentityKey({ providerType: 'ollama' }))).toEqual({
      providerType: 'ollama',
    });
  });

  it('空键安全回退 unknown', () => {
    expect(parseProviderIdentityKey('')).toEqual({ providerType: 'unknown' });
  });
});

describe('canonicalProviderType', () => {
  it('已知别名归一为规范 provider id', () => {
    expect(canonicalProviderType('Google-Gemini')).toBe('google');
    expect(canonicalProviderType('google-interactions')).toBe('google');
    expect(canonicalProviderType('dashscope')).toBe('qwen-portal');
    expect(canonicalProviderType('z.ai')).toBe('zai');
    expect(canonicalProviderType('kimi-code-global')).toBe('kimi-code');
  });

  it('未知 provider 原样归一，不落封闭枚举', () => {
    expect(canonicalProviderType('  Future-Provider  ')).toBe('future-provider');
    expect(canonicalProviderType('verda')).toBe('verda');
  });
});
