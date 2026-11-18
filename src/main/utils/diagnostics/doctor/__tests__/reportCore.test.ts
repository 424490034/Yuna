// info 诊断报告导出测试：local_only 证据过滤、字符串凭据脱敏、Markdown 可交付

import type { DoctorReport } from '../../../../../shared/types/doctor';
import { formatDoctorReportMarkdown, sanitizeDoctorReport } from '../reportCore';

// info 构造含敏感信息的报告
function sampleReport(): DoctorReport {
  return {
    schemaVersion: 1,
    runId: 'run-1',
    tier: 'quick',
    selectedCheckIds: ['runtime-dependencies'],
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:01.000Z',
    expiresAt: '2026-01-01T00:10:01.000Z',
    basics: { version: '1.0.0', platform: 'win32', arch: 'x64' },
    summary: { pass: 0, warn: 1, fail: 0, skip: 0, error: 0 },
    results: [
      {
        id: 'runtime-dependencies',
        status: 'warn',
        attribution: 'app-bug',
        durationMs: 5,
        detail: {
          variant: 'missing-modules',
          params: { count: 1, probe: 'sk-abcdefghijklmnopqrstuvwxyz012345' },
        },
        actions: [],
        evidence: [
          { key: 'module', value: 'better-sqlite3', dataClass: 'public' },
          { key: 'localPath', value: 'C:/Users/secret/project', dataClass: 'local_only' },
        ],
      },
    ],
  };
}

describe('sanitizeDoctorReport', () => {
  it('过滤 local_only 证据并脱敏字符串凭据', () => {
    const sanitized = sanitizeDoctorReport(sampleReport());
    const result = sanitized.results[0];
    expect(result.evidence).toEqual([{ key: 'module', value: 'better-sqlite3', dataClass: 'public' }]);
    if (result.status !== 'warn') throw new Error('status should be warn');
    expect(String(result.detail.params?.probe)).not.toContain('sk-abcdefghijklmnopqrstuvwxyz012345');
  });

  it('Markdown 包含报告标识与状态且不含原始凭据', () => {
    const markdown = formatDoctorReportMarkdown(sanitizeDoctorReport(sampleReport()));
    expect(markdown).toContain('run-1');
    expect(markdown).toContain('runtime-dependencies');
    expect(markdown).toContain('warn');
    expect(markdown).not.toContain('sk-abcdefghijklmnopqrstuvwxyz012345');
    expect(markdown).not.toContain('C:/Users/secret/project');
  });
});
