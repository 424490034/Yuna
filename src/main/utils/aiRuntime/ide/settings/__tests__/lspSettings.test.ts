// info yuna settings lsp 段测试：默认值、白名单校验、servers 形状校验、覆盖合并

import {
  resolveYunaLspSettings,
  YUNA_LSP_DEFAULTS,
  validateYunaLspServerEntry,
} from '../lspSettings';

describe('YUNA_LSP_DEFAULTS', () => {
  it('默认值与内核 LSP 配置缺省一致', () => {
    expect(YUNA_LSP_DEFAULTS).toEqual({
      enabled: true,
      lazy: true,
      shared: true,
      formatOnWrite: false,
      diagnosticsOnWrite: true,
      diagnosticsOnEdit: false,
      diagnosticsDeduplicate: true,
      workspaceDiagnostics: true,
      requestTimeout: 10,
      servers: {},
    });
  });
});

describe('resolveYunaLspSettings', () => {
  it('无覆盖时返回默认值', () => {
    expect(resolveYunaLspSettings(undefined)).toEqual(YUNA_LSP_DEFAULTS);
  });

  it('部分覆盖合并（未覆盖字段保留默认）', () => {
    const resolved = resolveYunaLspSettings({ enabled: false, requestTimeout: 30 });
    expect(resolved.enabled).toBe(false);
    expect(resolved.requestTimeout).toBe(30);
    expect(resolved.lazy).toBe(true);
    expect(resolved.servers).toEqual({});
  });

  it('requestTimeout 非白名单值回落默认', () => {
    const resolved = resolveYunaLspSettings({ requestTimeout: 25 });
    expect(resolved.requestTimeout).toBe(10);
  });

  it('servers 缺 command 的条目剔除', () => {
    const resolved = resolveYunaLspSettings({
      servers: {
        good: { command: 'gopls', args: ['serve'], fileTypes: ['go'] },
        bad: { fileTypes: ['py'] },
      },
    });
    expect(Object.keys(resolved.servers)).toEqual(['good']);
  });

  it('servers fileTypes/rootMarkers 非数组时归一为数组', () => {
    const resolved = resolveYunaLspSettings({
      servers: {
        odd: { command: 'x', fileTypes: 'go' as unknown as string[] },
      },
    });
    expect(resolved.servers.odd.fileTypes).toEqual([]);
  });
});

describe('validateYunaLspServerEntry', () => {
  it('command 必填', () => {
    expect(validateYunaLspServerEntry({ command: 'gopls' })).toBe(true);
    expect(validateYunaLspServerEntry({})).toBe(false);
    expect(validateYunaLspServerEntry({ command: 42 })).toBe(false);
  });
});
