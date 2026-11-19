// info 诊断包导出测试：复用调试包归档，装入脱敏报告并产出 tar.gz

import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as tar from 'tar';

import type { DoctorReport } from '../../../../../shared/types/doctor';
import { exportDoctorDiagnosticBundle } from '../diagnosticBundle';

// info 构造导出用报告
function sampleReport(): DoctorReport {
  return {
    schemaVersion: 1,
    runId: 'run-export',
    tier: 'quick',
    selectedCheckIds: ['network-online'],
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:01.000Z',
    expiresAt: '2026-01-01T00:10:01.000Z',
    basics: { version: '1.0.0', platform: 'win32', arch: 'x64' },
    summary: { pass: 0, warn: 1, fail: 0, skip: 0, error: 1 },
    results: [
      {
        id: 'network-online',
        status: 'warn',
        attribution: 'transient',
        durationMs: 1,
        detail: { variant: 'offline' },
        actions: [],
        evidence: [
          { key: 'resolvedCount', value: 0, dataClass: 'public' },
          { key: 'proxy', value: 'http://user:pass@proxy.local', dataClass: 'local_only' },
        ],
      },
      { id: 'logs-recent-findings', status: 'error', message: 'boom sk-abcdefghijklmnopqrstuvwxyz012345', durationMs: 1 },
    ],
  };
}

describe('exportDoctorDiagnosticBundle', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'doctor-bundle-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('归档包含脱敏报告文件且不携带本地证据', async () => {
    const result = await exportDoctorDiagnosticBundle({
      report: sampleReport(),
      dir: root,
      now: () => 1_700_000_000_000,
    });
    expect(result.path).toBeTruthy();
    expect(result.degraded).toBe(false);
    const entries: string[] = [];
    await tar.t({ file: result.path as string, onReadEntry: (entry) => entries.push(entry.path) });
    expect(entries).toEqual(
      expect.arrayContaining(['env.json', 'system.json', 'debug-bundle.json', 'doctor-report.json', 'doctor-report.md']),
    );

    const extractDir = path.join(root, 'extracted');
    await mkdir(extractDir, { recursive: true });
    await tar.x({ file: result.path as string, cwd: extractDir });
    const reportText = await readFile(path.join(extractDir, 'doctor-report.json'), 'utf8');
    expect(reportText).not.toContain('proxy.local');
    expect(reportText).not.toContain('sk-abcdefghijklmnopqrstuvwxyz012345');
    expect(reportText).toContain('network-online');
    const markdown = await readFile(path.join(extractDir, 'doctor-report.md'), 'utf8');
    expect(markdown).toContain('run-export');
  });
});
