/**
 * 结构化清单与文本双通道单测（CL3）
 * 覆盖：清单构建/JSON 序列化、文本渲染、检查器失败诊断生成条件
 */
import {
  buildCleanseManifest,
  checkerFailureDiagnostic,
  formatCleanseManifestText,
} from '../manifestCore';
import type { CleanseCheckResult } from '../manifestCore';

/** 构造检查器结果 */
function makeCheck(partial: Partial<CleanseCheckResult> = {}): CleanseCheckResult {
  return {
    id: 'jsts:tsc:.',
    label: 'tsc',
    language: 'TypeScript',
    root: '.',
    command: 'tsc --noEmit',
    exitCode: 0,
    diagnostics: [],
    ...partial,
  };
}

describe('buildCleanseManifest / 结构化通道', () => {
  it('清单含 schema、检查器结果、缺失与诊断，且可 JSON 往返', () => {
    const manifest = buildCleanseManifest({
      checks: [
        makeCheck({
          diagnostics: [{ checker: 'tsc', file: 'src/a.ts', line: 1, severity: 'error', message: 'boom' }],
        }),
      ],
      skipped: [{ label: 'cargo clippy (.)', language: 'Rust', reason: 'executable not found: cargo' }],
      diagnostics: [{ checker: 'tsc', file: 'src/a.ts', line: 1, severity: 'error', message: 'boom' }],
    });
    expect(manifest.schema).toBe('cleanse-manifest');
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.checks).toHaveLength(1);
    expect(manifest.skipped).toHaveLength(1);
    const parsed = JSON.parse(JSON.stringify(manifest)) as { schema?: string; checks?: unknown[] };
    expect(parsed.schema).toBe('cleanse-manifest');
    expect(parsed.checks).toHaveLength(1);
  });
});

describe('formatCleanseManifestText / 文本通道', () => {
  it('文本含检查器执行结论、失败标记与缺失提示', () => {
    const manifest = buildCleanseManifest({
      checks: [
        makeCheck({ label: 'tsc', exitCode: 0 }),
        makeCheck({ id: 'dotnet:dotnet-build:.', label: 'dotnet build', language: '.NET', exitCode: 1 }),
      ],
      skipped: [{ label: 'cargo clippy (.)', language: 'Rust', reason: 'executable not found: cargo' }],
      diagnostics: [],
    });
    const text = formatCleanseManifestText(manifest);
    expect(text).toContain('tsc');
    expect(text).toContain('dotnet build');
    expect(text).toContain('退出码 1');
    expect(text).toContain('cargo clippy (.)');
    expect(text).toContain('executable not found: cargo');
  });
});

describe('checkerFailureDiagnostic', () => {
  it('非零退出且无解析诊断时生成可诊断失败条目', () => {
    const diagnostic = checkerFailureDiagnostic({
      checker: 'dotnet build',
      exitCode: 1,
      output: 'MSB1003: no project file',
    });
    expect(diagnostic.severity).toBe('error');
    expect(diagnostic.checker).toBe('dotnet build');
    expect(diagnostic.message).toContain('退出码 1');
    expect(diagnostic.message).toContain('MSB1003');
  });

  it('启动失败（退出码未知）同样可诊断', () => {
    const diagnostic = checkerFailureDiagnostic({ checker: 'gradle', exitCode: null, output: 'spawn ENOENT' });
    expect(diagnostic.message).toContain('启动失败');
    expect(diagnostic.message).toContain('spawn ENOENT');
  });
});
