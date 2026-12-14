// info 本地模型网关身份配方单测：注入头内容、会话/请求覆盖与默认填充开关语义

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

  it('opencode-go 用解析会话/请求 id 注入完整指纹', () => {
    const headers = buildGatewayIdentityHeaders('opencode-go', {
      sessionId: 'ses_resolved',
      requestId: 'msg_7',
      hadClientSession: true,
    });
    expect(headers['x-opencode-session']).toBe('ses_resolved');
    expect(headers['x-opencode-request']).toBe('msg_7');
    expect(headers['x-opencode-client']).toBe('cli');
    expect(headers['x-opencode-project']).toBeDefined();
    expect(headers['User-Agent']).toMatch(/^opencode\//);
  });

  it('requestId 缺省时保留构造器生成的 msg_ 随机请求 id', () => {
    const headers = buildGatewayIdentityHeaders('opencode-go', {
      sessionId: 'ses_resolved',
      hadClientSession: true,
    });
    expect(headers['x-opencode-request']).toMatch(/^msg_/);
  });

  it('派生会话且显式关闭填充：不下发身份头', () => {
    expect(
      buildGatewayIdentityHeaders('opencode-go', {
        sessionId: 'ses_derived',
        hadClientSession: false,
        fillSessionHeader: false,
      }),
    ).toEqual({});
  });

  it('显式会话关闭填充开关不影响注入', () => {
    const headers = buildGatewayIdentityHeaders('opencode-go', {
      sessionId: 'ses_client',
      hadClientSession: true,
      fillSessionHeader: false,
    });
    expect(headers['x-opencode-session']).toBe('ses_client');
  });

  it('无会话 id：不下发身份头', () => {
    expect(buildGatewayIdentityHeaders('opencode-go', { sessionId: '' })).toEqual({});
  });

  it('claude-code 注入 Claude CLI 指纹 UA', () => {
    expect(buildGatewayIdentityHeaders('claude-code')['User-Agent']).toContain('claude-cli');
  });

  it('codex 注入 Codex TUI 指纹 UA', () => {
    expect(buildGatewayIdentityHeaders('codex')['User-Agent']).toContain('codex-tui');
  });
});

describe('resolveModelBindingIdentity', () => {
  it('缺省回退 default', () => {
    expect(resolveModelBindingIdentity(undefined)).toBe('default');
    expect(resolveModelBindingIdentity('opencode-go')).toBe('opencode-go');
  });
});
