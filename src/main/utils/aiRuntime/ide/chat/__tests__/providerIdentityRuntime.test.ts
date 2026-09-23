import {
  buildProviderIdentityHeaders,
  defaultProviderIdentitySettings,
  deriveOpencodeThreadIdSessionId,
  formatResolvedProviderIdentityUserAgent,
  OPENCODE_EMULATED_VERSION,
  resolveProviderIdentitySettings,
  resolveProviderIdentityWithOverride,
  type ProviderIdentitySettings,
} from '../providerIdentityRuntime';

/** opencode 会话 ID 格式：ses_ 前缀 + 12 位小写十六进制 + 14 位 [0-9A-Za-z] */
const OPENCODE_SESSION_PATTERN = /^ses_[0-9a-f]{12}[0-9A-Za-z]{14}$/;
/** opencode 请求 ID 格式：msg_ 前缀 + 12 位小写十六进制 + 14 位 [0-9A-Za-z] */
const OPENCODE_REQUEST_PATTERN = /^msg_[0-9a-f]{12}[0-9A-Za-z]{14}$/;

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

  it('defaults streamIncludeUsage to true when unset', () => {
    expect(resolveProviderIdentitySettings(undefined).streamIncludeUsage).toBe(true);
    expect(resolveProviderIdentitySettings({ preset: 'opencode' }).streamIncludeUsage).toBe(true);
  });

  it('honors streamIncludeUsage=false only for opencode preset', () => {
    expect(
      resolveProviderIdentitySettings({ preset: 'opencode', streamIncludeUsage: false })
        .streamIncludeUsage,
    ).toBe(false);
    expect(
      resolveProviderIdentitySettings({ preset: 'claude-code', streamIncludeUsage: false })
        .streamIncludeUsage,
    ).toBe(true);
    expect(
      resolveProviderIdentitySettings({ preset: 'codex', streamIncludeUsage: false })
        .streamIncludeUsage,
    ).toBe(true);
    expect(
      resolveProviderIdentitySettings({ preset: 'antigravity', streamIncludeUsage: false })
        .streamIncludeUsage,
    ).toBe(true);
    expect(
      resolveProviderIdentitySettings({ preset: 'custom', streamIncludeUsage: false })
        .streamIncludeUsage,
    ).toBe(true);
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

/** opencode 预设：OpenCode Go 网关指纹（UA + x-opencode-session） */
describe('opencode preset', () => {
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

  it('formats opencode UA with emulated version (not app version)', () => {
    const r = resolveProviderIdentitySettings({ preset: 'opencode' });
    expect(formatResolvedProviderIdentityUserAgent(r, '1.2.3')).toBe(
      `opencode/${OPENCODE_EMULATED_VERSION}`,
    );
  });
});

/** 每线程稳定会话 ID：确定性派生，重启后同线程不变 */
describe('deriveOpencodeThreadIdSessionId', () => {
  it('derives a stable ses_ id for the same threadId', () => {
    const first = deriveOpencodeThreadIdSessionId('thread-1');
    const second = deriveOpencodeThreadIdSessionId('thread-1');
    expect(first).toBe(second);
    expect(first).toMatch(OPENCODE_SESSION_PATTERN);
  });

  it('derives different ids for different threadIds', () => {
    const first = deriveOpencodeThreadIdSessionId('thread-1');
    const second = deriveOpencodeThreadIdSessionId('thread-2');
    expect(first).not.toBe(second);
    expect(second).toMatch(OPENCODE_SESSION_PATTERN);
  });
});

/** opencode 请求头构造：完整客户端指纹注入与每线程优先级 */
describe('buildProviderIdentityHeaders opencode', () => {
  it('injects full opencode fingerprint with ses_ fallback ids without explicit sessionId', () => {
    const headers = buildProviderIdentityHeaders({ preset: 'opencode' });
    expect(headers['x-opencode-session']).toMatch(OPENCODE_SESSION_PATTERN);
    expect(headers['x-opencode-request']).toMatch(OPENCODE_REQUEST_PATTERN);
    expect(headers['x-opencode-client']).toBe('cli');
    expect(headers['x-opencode-project']).toBe('global');
    expect(headers['User-Agent']).toBe(`opencode/${OPENCODE_EMULATED_VERSION}`);
    expect(headers['x-app']).toBeUndefined();
    expect(headers['x-client-app']).toBeUndefined();
    expect(headers['originator']).toBeUndefined();
  });

  it('prefers per-thread sessionId for opencode preset and derives request id from it', () => {
    const headers = buildProviderIdentityHeaders({ preset: 'opencode' }, '1.2.3', 'ses_thread-1');
    expect(headers['x-opencode-session']).toBe('ses_thread-1');
    expect(headers['x-opencode-request']).toMatch(OPENCODE_REQUEST_PATTERN);
    expect(headers['x-opencode-request']).not.toBe('ses_thread-1');
  });

  it('falls back to ses_ id when explicit sessionId is blank', () => {
    const headers = buildProviderIdentityHeaders({ preset: 'opencode' }, '1.2.3', '   ');
    expect(headers['x-opencode-session']).toMatch(OPENCODE_SESSION_PATTERN);
  });

  it('derives deterministic session/request ids per threadId, distinct across threads', () => {
    const threadSessionA = deriveOpencodeThreadIdSessionId('thread-a');
    const first = buildProviderIdentityHeaders({ preset: 'opencode' }, '1.2.3', threadSessionA);
    const second = buildProviderIdentityHeaders({ preset: 'opencode' }, '1.2.3', threadSessionA);
    const threadSessionB = deriveOpencodeThreadIdSessionId('thread-b');
    const other = buildProviderIdentityHeaders({ preset: 'opencode' }, '1.2.3', threadSessionB);
    expect(first['x-opencode-request']).toBe(second['x-opencode-request']);
    expect(first['x-opencode-request']).not.toBe(other['x-opencode-request']);
    expect(first['x-opencode-request']).toMatch(OPENCODE_REQUEST_PATTERN);
  });

  it('keeps legacy uuid session header for claude-code even with sessionId', () => {
    const headers = buildProviderIdentityHeaders({ preset: 'claude-code' }, '1.2.3', 'ses_thread-1');
    expect(headers['X-Claude-Code-Session-Id']).not.toBe('ses_thread-1');
  });

  it('does not emit opencode-only headers for claude-code preset', () => {
    const headers = buildProviderIdentityHeaders({ preset: 'claude-code' }, '1.2.3', 'ses_thread-1');
    expect(headers['x-opencode-session']).toBeUndefined();
    expect(headers['x-opencode-request']).toBeUndefined();
    expect(headers['x-opencode-client']).toBeUndefined();
    expect(headers['x-opencode-project']).toBeUndefined();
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

  it('resolves custom header names and session header name', () => {
    const r = resolveProviderIdentitySettings({
      preset: 'custom',
      appHeaderName: 'X-My-App',
      clientAppHeaderName: 'X-My-Client',
      sessionHeaderName: 'X-My-Session',
    });
    expect(r.appHeaderName).toBe('X-My-App');
    expect(r.clientAppHeaderName).toBe('X-My-Client');
    expect(r.sessionHeaderName).toBe('X-My-Session');
  });

  it('builds headers with custom names and extra headers', () => {
    const headers = buildProviderIdentityHeaders({
      preset: 'custom',
      appHeaderName: 'X-My-App',
      appHeaderValue: 'desktop',
      clientAppHeaderName: 'X-My-Client',
      clientAppValue: 'my-client',
      sessionHeaderName: 'X-My-Session',
      extraHeaders: [
        { id: 'h1', name: 'X-Custom-Auth', value: 'token' },
        { id: 'h2', name: '   ', value: 'skipped' },
      ],
    });
    expect(headers['X-My-App']).toBe('desktop');
    expect(headers['X-My-Client']).toBe('my-client');
    expect(headers['X-My-Session']).toBeTruthy();
    expect(headers['X-Custom-Auth']).toBe('token');
    expect(headers['x-app']).toBeUndefined();
    expect(headers['x-client-app']).toBeUndefined();
  });

  it('falls back to default header name when custom name has invalid chars', () => {
    const r = resolveProviderIdentitySettings({ preset: 'custom', appHeaderName: 'bad name' });
    expect(r.appHeaderName).toBe('x-app');
  });

  it('filters extra headers with blank or invalid names before sending', () => {
    const headers = buildProviderIdentityHeaders({
      preset: 'custom',
      extraHeaders: [
        { id: 'h1', name: 'bad name', value: 'x' },
        { id: 'h2', name: 'X-Ok', value: 'y' },
      ],
    });
    expect(headers['X-Ok']).toBe('y');
    expect(Object.keys(headers).some((key) => key.includes(' '))).toBe(false);
  });

  it('keeps runtime uuid session value for custom preset', () => {
    const headers = buildProviderIdentityHeaders({ preset: 'custom' });
    expect(headers['X-Yuna-Session-Id']).not.toMatch(/^ses_/);
  });
});

/** 每提供商覆盖归并：覆盖优先，inherit/缺省回退全局（与渲染层语义一致） */
describe('resolveProviderIdentityWithOverride', () => {
  it('returns global when override is missing or inherit', () => {
    expect(resolveProviderIdentityWithOverride({ preset: 'opencode' }, undefined)).toEqual({
      preset: 'opencode',
    });
    expect(resolveProviderIdentityWithOverride({ preset: 'opencode' }, { preset: 'inherit' })).toEqual({
      preset: 'opencode',
    });
  });

  it('prefers per-provider override when set', () => {
    expect(
      resolveProviderIdentityWithOverride({ preset: 'yuna-default' }, { preset: 'claude-code' }),
    ).toEqual({ preset: 'claude-code' });
  });

  it('treats preset-less override objects as inherit (renderer parity)', () => {
    expect(
      resolveProviderIdentityWithOverride({ preset: 'yuna-default' }, { userAgentProduct: 'my-agent' }),
    ).toEqual({ preset: 'yuna-default' });
  });

  it('returns undefined when neither global nor override exists', () => {
    expect(resolveProviderIdentityWithOverride(undefined, undefined)).toBeUndefined();
  });
});

/** providerIdentity 类型仅测试引用（避免 no-undef） */
describe('providerIdentity types', () => {
  it('accepts partial raw settings', () => {
    const raw: ProviderIdentitySettings = { preset: 'custom' };
    expect(raw.preset).toBe('custom');
  });
});
