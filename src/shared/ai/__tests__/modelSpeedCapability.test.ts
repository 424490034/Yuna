/**
 * @jest-environment node
 */
// info 模型速度能力投影：范式/OAuth → API 协议 → 服务等级族 → 可用速度（未知=全允许）

import {
  projectModelSupportedSpeeds,
  resolveModelSpeedFamily,
  resolveProviderApiProtocol,
  resolveProviderOauthKind,
  supportedModelSpeedIds,
} from '../modelSpeedCapability';

describe('resolveProviderApiProtocol', () => {
  it('按范式映射协议', () => {
    expect(resolveProviderApiProtocol({ paradigm: 'openai-compatible' })).toBe('openai-completions');
    expect(resolveProviderApiProtocol({ paradigm: 'anthropic' })).toBe('anthropic-messages');
    expect(resolveProviderApiProtocol({ paradigm: 'gemini' })).toBe('google-gemini');
  });

  it('codex OAuth 覆盖为 responses 协议', () => {
    expect(resolveProviderApiProtocol({ paradigm: 'anthropic', oauthKind: 'codex' })).toBe(
      'openai-responses',
    );
  });

  it('未知范式返回 undefined', () => {
    expect(resolveProviderApiProtocol({})).toBeUndefined();
    expect(resolveProviderApiProtocol({ paradigm: 'unknown' })).toBeUndefined();
  });
});

describe('resolveProviderOauthKind', () => {
  it('codexAuth 优先判定为 codex', () => {
    expect(resolveProviderOauthKind({ codexAuth: { accessToken: 'x' } })).toBe('codex');
  });

  it('oauthAuth.provider 透传合法形态', () => {
    expect(resolveProviderOauthKind({ oauthAuth: { provider: 'claude' } })).toBe('claude');
    expect(resolveProviderOauthKind({ oauthAuth: { provider: 'antigravity' } })).toBe('antigravity');
  });

  it('非法或缺失凭证返回 undefined', () => {
    expect(resolveProviderOauthKind({ oauthAuth: { provider: 'other' } })).toBeUndefined();
    expect(resolveProviderOauthKind({})).toBeUndefined();
  });
});

describe('resolveModelSpeedFamily', () => {
  it('协议映射到供应商族', () => {
    expect(resolveModelSpeedFamily('openai-completions')).toBe('openai');
    expect(resolveModelSpeedFamily('openai-responses')).toBe('openai');
    expect(resolveModelSpeedFamily('anthropic-messages')).toBe('anthropic');
    expect(resolveModelSpeedFamily('google-gemini')).toBe('google');
  });

  it('未知协议无族', () => {
    expect(resolveModelSpeedFamily(undefined)).toBeUndefined();
    expect(resolveModelSpeedFamily('unknown')).toBeUndefined();
  });
});

describe('supportedModelSpeedIds', () => {
  it('族基线遵循各自实现能力', () => {
    expect(supportedModelSpeedIds('openai')).toEqual(['fast', 'ultrafast', 'slow', 'std']);
    expect(supportedModelSpeedIds('anthropic')).toEqual(['fast', 'std']);
    expect(supportedModelSpeedIds('google')).toEqual(['fast', 'slow', 'std']);
  });

  it('族未知返回 undefined（全允许）', () => {
    expect(supportedModelSpeedIds(undefined)).toBeUndefined();
  });
});

describe('projectModelSupportedSpeeds', () => {
  it('按提供商范式投影可用速度', () => {
    expect(projectModelSupportedSpeeds({ paradigm: 'openai-compatible' })).toEqual([
      'fast',
      'ultrafast',
      'slow',
      'std',
    ]);
    expect(projectModelSupportedSpeeds({ paradigm: 'anthropic' })).toEqual(['fast', 'std']);
    expect(projectModelSupportedSpeeds({ paradigm: 'gemini' })).toEqual(['fast', 'slow', 'std']);
  });

  it('codex OAuth 归入 openai 族', () => {
    expect(projectModelSupportedSpeeds({ paradigm: 'openai-compatible', codexAuth: {} })).toEqual([
      'fast',
      'ultrafast',
      'slow',
      'std',
    ]);
  });

  it('来源缺失或范式未知时保持全允许', () => {
    expect(projectModelSupportedSpeeds(undefined)).toBeUndefined();
    expect(projectModelSupportedSpeeds({})).toBeUndefined();
  });
});
