// info 主进程 lsp 工具映射层测试：14 action 枚举、只读集合、schema 校验、超时解析

import {
  isLspAction,
  LSP_ACTION_ENUM,
  LSP_ACTIONS_READONLY,
  resolveLspActionTimeoutMs,
} from '../lspToolMapping';

describe('LSP_ACTION_ENUM 完整性', () => {
  it('包含 omp lspSchema 全部 14 action', () => {
    expect([...LSP_ACTION_ENUM]).toEqual([
      'diagnostics',
      'definition',
      'references',
      'hover',
      'symbols',
      'rename',
      'rename_file',
      'code_actions',
      'type_definition',
      'implementation',
      'status',
      'reload',
      'capabilities',
      'request',
    ]);
  });

  it('isLspAction 守卫收窄', () => {
    expect(isLspAction('diagnostics')).toBe(true);
    expect(isLspAction('request')).toBe(true);
    expect(isLspAction('bogus')).toBe(false);
    expect(isLspAction(42)).toBe(false);
  });
});

describe('LSP_ACTIONS_READONLY 与 omp 对齐', () => {
  it('只读集合为 omp LSP_READONLY_ACTIONS 同款 9 项', () => {
    expect([...LSP_ACTIONS_READONLY].sort()).toEqual(
      [
        'diagnostics',
        'definition',
        'type_definition',
        'implementation',
        'references',
        'hover',
        'symbols',
        'status',
        'capabilities',
      ].sort(),
    );
  });

  it('写 action（rename 等）不在只读集合', () => {
    expect(LSP_ACTIONS_READONLY.has('rename')).toBe(false);
    expect(LSP_ACTIONS_READONLY.has('rename_file')).toBe(false);
    expect(LSP_ACTIONS_READONLY.has('code_actions')).toBe(false);
    expect(LSP_ACTIONS_READONLY.has('request')).toBe(false);
    expect(LSP_ACTIONS_READONLY.has('reload')).toBe(false);
  });
});

describe('resolveLspActionTimeoutMs', () => {
  it('无 timeout 时返回默认 60s', () => {
    expect(resolveLspActionTimeoutMs(undefined)).toBe(60_000);
  });

  it('timeout（秒）转毫秒并钳制在 5s-300s', () => {
    expect(resolveLspActionTimeoutMs(30)).toBe(30_000);
    expect(resolveLspActionTimeoutMs(1)).toBe(5_000);
    expect(resolveLspActionTimeoutMs(999)).toBe(300_000);
  });
});
