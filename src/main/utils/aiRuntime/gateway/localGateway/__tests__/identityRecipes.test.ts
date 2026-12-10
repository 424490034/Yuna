// info 本地模型网关身份配方单测：注入头内容、会话头来源优先级与默认填充开关语义

import {
  buildGatewayIdentityHeaders,
  resolveModelBindingIdentity,
} from '../identityRecipes';

describe('buildGatewayIdentityHeaders', () => {
  it('default/undefined 注入空对象（行为与无配置一致）', () => {
    expect(buildGatewayIdentityHeaders(undefined)).toEqual({});
    expect(buildGatewayIdentityHeaders('default')).toEqual({});
    expect(buildGatewayIdentityHeaders('unknown' as never)).toEqual({});
  });

  it('约定头派生 ses_ 形会话头（同输入跨请求稳定）', () => {
    const first = buildGatewayIdentityHeaders('opencode-go', { sessionKey: 'conv-9' });
    const second = buildGatewayIdentityHeaders('opencode-go', { sessionKey: 'conv-9' });
    expect(first['x-opencode-session']).toMatch(/^ses_/);
    expect(first['x-opencode-session']).toBe(second['x-opencode-session']);
    expect(first['User-Agent']).toMatch(/^opencode\//);
    expect(first['x-opencode-client']).toBe('cli');
    expect(first['x-opencode-project']).toBeDefined();
  });

  it('opencode 原生会话头原样透传（不再派生）', () => {
    const headers = buildGatewayIdentityHeaders('opencode-go', {
      sessionKey: 'ses_client-native-id',
      sessionIsOpencodeNative: true,
    });
    expect(headers['x-opencode-session']).toBe('ses_client-native-id');
  });

  it('无会话头缺省开启默认填充：按 fallbackSeed 派生稳定伪会话', () => {
    const first = buildGatewayIdentityHeaders('opencode-go', { fallbackSeed: 'glm-5' });
    const second = buildGatewayIdentityHeaders('opencode-go', { fallbackSeed: 'glm-5' });
    expect(first['x-opencode-session']).toMatch(/^ses_/);
    expect(first['x-opencode-session']).toBe(second['x-opencode-session']);
  });

  it('无会话头且显式关闭默认填充：不下发任何身份头（无头请求原样透传）', () => {
    const headers = buildGatewayIdentityHeaders('opencode-go', {
      fallbackSeed: 'glm-5',
      fillSessionHeader: false,
    });
    expect(headers).toEqual({});
  });

  it('有会话头时关闭填充开关不影响注入', () => {
    const headers = buildGatewayIdentityHeaders('opencode-go', {
      sessionKey: 'conv-2',
      fillSessionHeader: false,
    });
    expect(headers['x-opencode-session']).toMatch(/^ses_/);
  });

  it('claude-code 注入 Claude CLI 指纹 UA', () => {
    const headers = buildGatewayIdentityHeaders('claude-code');
    expect(headers['User-Agent']).toContain('claude-cli');
  });

  it('codex 注入 Codex TUI 指纹 UA', () => {
    const headers = buildGatewayIdentityHeaders('codex');
    expect(headers['User-Agent']).toContain('codex-tui');
  });
});

describe('resolveModelBindingIdentity', () => {
  it('缺省回退 default', () => {
    expect(resolveModelBindingIdentity(undefined)).toBe('default');
    expect(resolveModelBindingIdentity('opencode-go')).toBe('opencode-go');
  });
});
