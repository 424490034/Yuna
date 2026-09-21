import {
  buildProviderIdentityPreview,
  formatResolvedProviderIdentityUserAgent,
  OPENCODE_EMULATED_VERSION,
  providerIdentityPresetOptions,
  resolveProviderIdentitySettings,
  resolveProviderIdentityWithOverride,
} from '../providerIdentitySettings';

/** opencode 预设解析：OpenCode Go 网关指纹字段 */
describe('opencode preset resolution', () => {
  it('resolves opencode preset with x-opencode-session header name', () => {
    const r = resolveProviderIdentitySettings({ preset: 'opencode' });
    expect(r.preset).toBe('opencode');
    expect(r.userAgentMode).toBe('opencode');
    expect(r.userAgentProduct).toBe('opencode');
    expect(r.sessionHeaderName).toBe('x-opencode-session');
    expect(r.appHeaderValue).toBe('');
    expect(r.clientAppValue).toBe('');
    expect(r.systemPromptPrefix).toContain('OpenCode');
  });

  it('formats opencode UA with emulated version (not preview version)', () => {
    const r = resolveProviderIdentitySettings({ preset: 'opencode' });
    expect(formatResolvedProviderIdentityUserAgent(r)).toBe(`opencode/${OPENCODE_EMULATED_VERSION}`);
  });

  it('lists opencode in preset options', () => {
    expect(providerIdentityPresetOptions().some((o) => o.id === 'opencode')).toBe(true);
  });

  it('resolves opencode via per-provider override', () => {
    const r = resolveProviderIdentityWithOverride({ preset: 'yuna-default' }, { preset: 'opencode' });
    expect(r.preset).toBe('opencode');
    expect(r.sessionHeaderName).toBe('x-opencode-session');
  });
});

/** 自定义预设请求头扩展：key 名可编辑 + 额外请求头 */
describe('custom preset header customization', () => {
  it('uses default header names when custom names are blank', () => {
    const r = resolveProviderIdentitySettings({ preset: 'custom', appHeaderValue: 'desktop' });
    expect(r.appHeaderName).toBe('x-app');
    expect(r.clientAppHeaderName).toBe('x-client-app');
    expect(r.sessionHeaderName).toBe('X-Yuna-Session-Id');
    expect(r.extraHeaders).toEqual([]);
  });

  it('resolves custom header names and filters blank extra headers', () => {
    const r = resolveProviderIdentitySettings({
      preset: 'custom',
      appHeaderName: 'X-My-App',
      clientAppHeaderName: 'X-My-Client',
      sessionHeaderName: 'X-My-Session',
      extraHeaders: [
        { id: 'h1', name: 'X-Custom-Auth', value: 'token' },
        { id: 'h2', name: '   ', value: 'skipped' },
      ],
    });
    expect(r.appHeaderName).toBe('X-My-App');
    expect(r.clientAppHeaderName).toBe('X-My-Client');
    expect(r.sessionHeaderName).toBe('X-My-Session');
    expect(r.extraHeaders).toEqual([{ id: 'h1', name: 'X-Custom-Auth', value: 'token' }]);
  });

  it('preview shows custom header names and extra headers', () => {
    const preview = buildProviderIdentityPreview({
      preset: 'custom',
      appHeaderName: 'X-My-App',
      appHeaderValue: 'desktop',
      clientAppHeaderName: 'X-My-Client',
      clientAppValue: 'my-client',
      sessionHeaderName: 'X-My-Session',
      extraHeaders: [{ id: 'h1', name: 'X-Custom-Auth', value: 'token' }],
    });
    const headerMap = new Map(preview.headers);
    expect(headerMap.get('X-My-App')).toBe('desktop');
    expect(headerMap.get('X-My-Client')).toBe('my-client');
    expect(headerMap.get('X-My-Session')).toBe('<runtime-session-id>');
    expect(headerMap.get('X-Custom-Auth')).toBe('token');
    expect(headerMap.has('x-app')).toBe(false);
    expect(headerMap.has('x-client-app')).toBe(false);
  });

  it('falls back to default header name when custom name has invalid chars', () => {
    const r = resolveProviderIdentitySettings({ preset: 'custom', appHeaderName: 'bad name' });
    expect(r.appHeaderName).toBe('x-app');
  });

  it('filters extra headers with blank or invalid names in preview', () => {
    const preview = buildProviderIdentityPreview({
      preset: 'custom',
      extraHeaders: [
        { id: 'h1', name: 'bad name', value: 'x' },
        { id: 'h2', name: 'X-Ok', value: 'y' },
      ],
    });
    const headerNames = preview.headers.map(([name]) => name);
    expect(headerNames).toContain('X-Ok');
    expect(headerNames.some((name) => name.includes(' ') && name !== 'User-Agent')).toBe(false);
  });
});

/** opencode 预览：契合 OpenCode Go 的请求头展示 */
describe('opencode preview', () => {
  it('shows ses_ session format and skips x-app/x-client-app/originator', () => {
    const preview = buildProviderIdentityPreview({ preset: 'opencode' });
    expect(preview.userAgent).toBe(`opencode/${OPENCODE_EMULATED_VERSION}`);
    const headerNames = preview.headers.map(([name]) => name);
    expect(headerNames).toContain('x-opencode-session');
    expect(headerNames).not.toContain('x-app');
    expect(headerNames).not.toContain('x-client-app');
    expect(headerNames).not.toContain('originator');
    const session = preview.headers.find(([name]) => name === 'x-opencode-session');
    expect(session?.[1]).toBe('ses_<runtime-session-id>');
  });
});
