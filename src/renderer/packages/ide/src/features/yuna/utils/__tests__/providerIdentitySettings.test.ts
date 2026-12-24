import {
  applyProviderIdentityPreset,
  buildProviderIdentityPreview,
  formatResolvedProviderIdentityUserAgent,
  OPENCODE_EMULATED_VERSION,
  providerIdentityPresetOptions,
  resolveProviderIdentitySettings,
  resolveProviderIdentityWithOverride,
} from '../../../../../../agent-chat/src/utils/providerIdentitySettings';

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

  it('defaults streamIncludeUsage to true and only opencode honors false', () => {
    expect(resolveProviderIdentitySettings(undefined).streamIncludeUsage).toBe(true);
    expect(resolveProviderIdentitySettings({ preset: 'opencode' }).streamIncludeUsage).toBe(true);
    expect(
      resolveProviderIdentitySettings({ preset: 'opencode', streamIncludeUsage: false })
        .streamIncludeUsage,
    ).toBe(false);
    expect(
      resolveProviderIdentitySettings({ preset: 'claude-code', streamIncludeUsage: false })
        .streamIncludeUsage,
    ).toBe(true);
    expect(
      resolveProviderIdentitySettings({ preset: 'custom', streamIncludeUsage: false })
        .streamIncludeUsage,
    ).toBe(true);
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

/** opencode 预览：契合 OpenCode Go 的完整客户端指纹展示 */
describe('opencode preview', () => {
  it('shows full opencode fingerprint and skips x-app/x-client-app/originator', () => {
    const preview = buildProviderIdentityPreview({ preset: 'opencode' });
    expect(preview.userAgent).toBe(`opencode/${OPENCODE_EMULATED_VERSION}`);
    const headerNames = preview.headers.map(([name]) => name);
    expect(headerNames).toContain('x-opencode-session');
    expect(headerNames).toContain('x-opencode-request');
    expect(headerNames).toContain('x-opencode-client');
    expect(headerNames).toContain('x-opencode-project');
    expect(headerNames).not.toContain('x-app');
    expect(headerNames).not.toContain('x-client-app');
    expect(headerNames).not.toContain('originator');
    const session = preview.headers.find(([name]) => name === 'x-opencode-session');
    expect(session?.[1]).toBe('ses_<runtime-session-id>');
    const request = preview.headers.find(([name]) => name === 'x-opencode-request');
    expect(request?.[1]).toBe('msg_<runtime-session-id>');
    expect(preview.headers.find(([name]) => name === 'x-opencode-client')?.[1]).toBe('cli');
    expect(preview.headers.find(([name]) => name === 'x-opencode-project')?.[1]).toBe('global');
  });

  it('exposes streamIncludeUsage in preview', () => {
    expect(buildProviderIdentityPreview({ preset: 'opencode' }).streamIncludeUsage).toBe(true);
    expect(
      buildProviderIdentityPreview({ preset: 'opencode', streamIncludeUsage: false })
        .streamIncludeUsage,
    ).toBe(false);
  });
});

/** 预设重建：切换预设丢弃残留字段，custom 保留可编辑字段与额外头 */
describe('applyProviderIdentityPreset', () => {
  it('rebuilds from preset canonical fields and drops stale custom fields', () => {
    const next = applyProviderIdentityPreset(
      {
        preset: 'custom',
        sessionHeaderName: 'X-Stale',
        extraHeaders: [{ id: 'h1', name: 'X-Stale-Header', value: 'x' }],
        userAgentProduct: 'my-agent',
      },
      'opencode'
    );
    expect(next.preset).toBe('opencode');
    expect(next.userAgentProduct).toBe('opencode');
    expect(next.extraHeaders).toBeUndefined();
    expect(next.sessionHeaderName).toBeUndefined();
  });

  it('keeps extraHeaders and editable header names only when target preset is custom', () => {
    const next = applyProviderIdentityPreset(
      { preset: 'claude-code', extraHeaders: [{ id: 'h1', name: 'X-Keep', value: 'v' }] },
      'custom'
    );
    expect(next.preset).toBe('custom');
    expect(next.extraHeaders).toEqual([{ id: 'h1', name: 'X-Keep', value: 'v' }]);
    expect(next.userAgentProduct).toBe('yuna-ide');
  });

  it('resolves claude-code canonical fields on preset switch', () => {
    const next = applyProviderIdentityPreset({ preset: 'opencode' }, 'claude-code');
    expect(next.preset).toBe('claude-code');
    expect(next.userAgentProduct).toBe('claude-cli');
    expect(next.entrypoint).toBe('cli');
    expect(next.appHeaderValue).toBe('cli');
  });

  it('resets streamIncludeUsage to true when rebuilding non-custom presets', () => {
    const next = applyProviderIdentityPreset({ preset: 'custom', streamIncludeUsage: false }, 'opencode');
    expect(next.streamIncludeUsage).toBe(true);
  });

  it('preserves streamIncludeUsage when rebuilding custom preset', () => {
    const next = applyProviderIdentityPreset({ preset: 'opencode', streamIncludeUsage: false }, 'custom');
    expect(next.streamIncludeUsage).toBe(false);
  });
});
