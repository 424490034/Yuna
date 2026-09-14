import {
  defaultProviderIdentitySettings,
  formatResolvedProviderIdentityUserAgent,
  resolveProviderIdentitySettings,
  type ProviderIdentitySettings,
} from '../providerIdentityRuntime';

/** preset 推断与字段回退 */
describe('resolveProviderIdentitySettings', () => {
  it('returns yuna-default for empty input', () => {
    const r = resolveProviderIdentitySettings(undefined);
    expect(r.preset).toBe('yuna-default');
    expect(r.userAgentProduct).toBe('yuna-ide');
    expect(r.sessionHeaderName).toBe('X-Yuna-Session-Id');
  });

  it('returns claude-code preset verbatim', () => {
    const r = resolveProviderIdentitySettings({ preset: 'claude-code' });
    expect(r.userAgentMode).toBe('claude-code');
    expect(r.userAgentProduct).toBe('claude-cli');
    expect(r.systemPromptPrefix).toContain('Claude Code');
  });

  it('keeps custom fields for custom preset', () => {
    const r = resolveProviderIdentitySettings({
      preset: 'custom',
      userAgentProduct: 'my-agent',
      entrypoint: 'api',
      systemPromptPrefix: 'You are mine.',
    });
    expect(r.preset).toBe('custom');
    expect(r.userAgentProduct).toBe('my-agent');
    expect(r.entrypoint).toBe('api');
    expect(r.systemPromptPrefix).toBe('You are mine.');
  });

  it('falls back to defaults for blank custom fields', () => {
    const r = resolveProviderIdentitySettings({ preset: 'custom', userAgentProduct: '  ' });
    expect(r.userAgentProduct).toBe('yuna-ide');
  });

  it('default settings object matches claude-code preset', () => {
    expect(defaultProviderIdentitySettings().preset).toBe('claude-code');
  });
});

/** UA 格式化：各预设指纹 */
describe('formatResolvedProviderIdentityUserAgent', () => {
  it('formats generic UA from product/version/entrypoint', () => {
    const r = resolveProviderIdentitySettings(undefined);
    const ua = formatResolvedProviderIdentityUserAgent(r, '1.2.3');
    expect(ua).toBe('yuna-ide/1.2.3 (desktop, client-app/yuna-ide)');
  });

  it('formats claude-code fingerprint with emulated version', () => {
    const r = resolveProviderIdentitySettings({ preset: 'claude-code' });
    expect(formatResolvedProviderIdentityUserAgent(r, '9.9.9')).toMatch(/^claude-cli\//);
  });

  it('formats codex fingerprint with emulated version (not app version)', () => {
    const r = resolveProviderIdentitySettings({ preset: 'codex' });
    // info Codex UA 用模拟版本常量（0.118.0）而非应用版本——与主链路 oauthHeaders 硬编码指纹一致
    expect(formatResolvedProviderIdentityUserAgent(r, '1.2.3')).toContain('codex-tui/0.118.0');
  });

  it('formats antigravity fixed UA', () => {
    const r = resolveProviderIdentitySettings({ preset: 'antigravity' });
    expect(formatResolvedProviderIdentityUserAgent(r, '1.2.3')).toMatch(/^antigravity\//);
  });
});

/** providerIdentity 类型仅测试引用（避免 no-undef） */
describe('providerIdentity types', () => {
  it('accepts partial raw settings', () => {
    const raw: ProviderIdentitySettings = { preset: 'custom' };
    expect(raw.preset).toBe('custom');
  });
});
