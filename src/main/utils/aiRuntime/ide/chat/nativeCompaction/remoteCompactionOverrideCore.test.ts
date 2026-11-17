/**
 * 压缩专用端点/模型覆盖解析测试
 *
 * 覆盖：默认关闭沿用主模型、启用后模型/协议独立覆盖、
 * 非法协议回退主协议并标注原因、线路由生效协议派生。
 */
import {
  isCompactionAdapterApi,
  resolveCompactionLineForApi,
  resolveEffectiveCompactionTarget,
} from './remoteCompactionOverrideCore';

/** 主模型身份 */
const main = {
  vendorId: 'anthropic',
  apiProtocol: 'anthropic-messages',
  modelId: 'claude-sonnet-main',
  baseUrl: 'https://api.anthropic.com',
};

describe('resolveEffectiveCompactionTarget · 默认关闭', () => {
  it('未配置覆盖时完全沿用主模型', () => {
    expect(resolveEffectiveCompactionTarget({ main })).toMatchObject({
      overridden: false,
      apiProtocol: 'anthropic-messages',
      modelId: 'claude-sonnet-main',
      line: 'anthropic-messages',
      modelOverridden: false,
      apiOverridden: false,
      reason: 'override-disabled',
    });
  });

  it('enabled=false 时即便声明 api/model 也不生效', () => {
    const target = resolveEffectiveCompactionTarget({
      main,
      override: { enabled: false, api: 'openai-responses', model: 'gpt-compact' },
    });
    expect(target.overridden).toBe(false);
    expect(target.modelId).toBe('claude-sonnet-main');
    expect(target.line).toBe('anthropic-messages');
  });
});

describe('resolveEffectiveCompactionTarget · 显式启用', () => {
  it('允许压缩模型与主模型不同', () => {
    const target = resolveEffectiveCompactionTarget({
      main,
      override: { enabled: true, model: 'claude-haiku-compact' },
    });
    expect(target).toMatchObject({
      overridden: true,
      modelId: 'claude-haiku-compact',
      modelOverridden: true,
      apiProtocol: 'anthropic-messages',
      apiOverridden: false,
    });
  });

  it('按压缩端点选择 Responses 适配器', () => {
    const target = resolveEffectiveCompactionTarget({
      main,
      override: { enabled: true, api: 'openai-responses', model: 'gpt-5-compact' },
    });
    expect(target).toMatchObject({
      overridden: true,
      apiProtocol: 'openai-responses',
      modelId: 'gpt-5-compact',
      line: 'responses',
      apiOverridden: true,
      modelOverridden: true,
    });
  });

  it('非法协议覆盖回退主协议并标注原因', () => {
    const target = resolveEffectiveCompactionTarget({
      main,
      override: { enabled: true, api: 'openai-completions', model: 'gpt-4o' },
    });
    expect(target).toMatchObject({
      overridden: true,
      apiProtocol: 'anthropic-messages',
      line: 'anthropic-messages',
      modelId: 'gpt-4o',
      reason: 'override-api-unsupported',
    });
  });

  it('空串模型/协议不覆盖', () => {
    const target = resolveEffectiveCompactionTarget({
      main,
      override: { enabled: true, api: '  ', model: '' },
    });
    expect(target.modelId).toBe('claude-sonnet-main');
    expect(target.modelOverridden).toBe(false);
    expect(target.apiOverridden).toBe(false);
  });
});

describe('协议工具函数', () => {
  it('仅接受原生压缩可用的两种协议', () => {
    expect(isCompactionAdapterApi('anthropic-messages')).toBe(true);
    expect(isCompactionAdapterApi('openai-responses')).toBe(true);
    expect(isCompactionAdapterApi('openai-completions')).toBe(false);
  });

  it('线路由协议派生，其余协议为 null', () => {
    expect(resolveCompactionLineForApi('anthropic-messages')).toBe('anthropic-messages');
    expect(resolveCompactionLineForApi('openai-responses')).toBe('responses');
    expect(resolveCompactionLineForApi('google-gemini')).toBeNull();
  });
});
