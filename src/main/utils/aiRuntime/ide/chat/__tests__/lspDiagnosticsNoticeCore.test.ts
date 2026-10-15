/**
 * lspDiagnosticsNoticeCore 测试 — 诊断过滤、限量与提示段格式
 */
import {
  formatLspDiagnosticsNotice,
  formatLspDiagnosticsNoticeIfReady,
  MAX_LSP_DIAGNOSTICS_NOTICE,
} from '../lspDiagnosticsNoticeCore';

const diag = (overrides: Partial<Parameters<typeof formatLspDiagnosticsNotice>[1][number]> = {}) => ({
  line: 3,
  character: 7,
  message: "Cannot find name 'foo'.",
  severity: 'error' as const,
  ...overrides,
});

describe('formatLspDiagnosticsNotice', () => {
  it('空诊断 / 仅 information → null', () => {
    expect(formatLspDiagnosticsNotice('a.ts', [])).toBeNull();
    expect(
      formatLspDiagnosticsNotice('a.ts', [diag({ severity: 'information' })]),
    ).toBeNull();
  });

  it('error/warning 回注且带行列与代码', () => {
    const notice = formatLspDiagnosticsNotice('src/a.ts', [
      diag(),
      diag({ line: 9, character: 1, severity: 'warning', code: 6133, message: "'x' is declared but never used." }),
    ]);
    expect(notice).toContain('[lsp diagnostics detected after edit in src/a.ts');
    expect(notice).toContain('- src/a.ts:3:7 - error: Cannot find name');
    expect(notice).toContain('- src/a.ts:9:1 - warning TS6133:');
  });

  it('超过上限限量并附省略行', () => {
    const many = Array.from({ length: MAX_LSP_DIAGNOSTICS_NOTICE + 3 }, (_, i) =>
      diag({ line: i + 1 }),
    );
    const notice = formatLspDiagnosticsNotice('a.ts', many) as string;
    expect(notice).toContain(`and ${3} more diagnostic(s) omitted`);
    expect(notice.split('\n')).toHaveLength(MAX_LSP_DIAGNOSTICS_NOTICE + 2);
  });
});

describe('formatLspDiagnosticsNoticeIfReady', () => {
  it('工程上下文就绪 → 与基础回注一致', () => {
    expect(
      formatLspDiagnosticsNoticeIfReady('a.ts', [diag()], {
        workspaceOpen: true,
        configLoaded: true,
        documentSynced: true,
      }),
    ).toBe(formatLspDiagnosticsNotice('a.ts', [diag()]));
  });

  it('tsconfig 未加载 → 静默（返回 null）', () => {
    expect(
      formatLspDiagnosticsNoticeIfReady('a.ts', [diag()], {
        workspaceOpen: true,
        configLoaded: false,
        documentSynced: true,
      }),
    ).toBeNull();
  });

  it('未打开工作区 → 静默（返回 null）', () => {
    expect(
      formatLspDiagnosticsNoticeIfReady('a.ts', [diag()], {
        workspaceOpen: false,
        configLoaded: true,
        documentSynced: true,
      }),
    ).toBeNull();
  });

  it('文档未同步 → 静默（返回 null）', () => {
    expect(
      formatLspDiagnosticsNoticeIfReady('a.ts', [diag()], {
        workspaceOpen: true,
        configLoaded: true,
        documentSynced: false,
      }),
    ).toBeNull();
  });
});
