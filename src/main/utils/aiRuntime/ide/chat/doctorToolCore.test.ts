import type { DoctorReport, DoctorRunResult } from '../../../../../shared/types/doctor';
import { runDoctorTool } from './doctorToolCore';

/** 构造最小诊断报告 */
function makeReport(): DoctorReport {
  return {
    schemaVersion: 1,
    runId: 'run-test',
    tier: 'quick',
    selectedCheckIds: ['runtime-node-version'],
    startedAt: '2026-11-19T00:00:00.000Z',
    finishedAt: '2026-11-19T00:00:01.000Z',
    expiresAt: '2026-11-19T00:10:00.000Z',
    basics: { version: '0.0.3', platform: 'win32', arch: 'x64' },
    results: [
      { id: 'runtime-node-version', status: 'pass', durationMs: 5 },
      {
        id: 'lsp-servers-health',
        status: 'warn',
        attribution: 'user-fixable',
        detail: { variant: 'disabled' },
        actions: [],
        durationMs: 3,
        evidence: [{ key: 'servers', value: 0, dataClass: 'public' }],
      },
    ],
    summary: { pass: 1, warn: 1, fail: 0, skip: 0, error: 0 },
  };
}

describe('runDoctorTool', () => {
  it('完成时返回脱敏 Markdown 报告', async () => {
    const run = async (): Promise<DoctorRunResult> => ({ status: 'completed', report: makeReport() });
    const output = await runDoctorTool({ tier: 'quick' }, { run });
    expect(output).toContain('pass=1');
    expect(output).toContain('warn=1');
    expect(output).toContain('lsp-servers-health');
  });

  it('运行中时返回可读的运行提示', async () => {
    const run = async (): Promise<DoctorRunResult> => ({ status: 'busy', runId: 'run-busy' });
    await expect(runDoctorTool({ tier: 'live' }, { run })).resolves.toContain('run-busy');
  });

  it('取消时返回取消说明', async () => {
    const run = async (): Promise<DoctorRunResult> => ({ status: 'canceled', runId: 'run-canceled' });
    await expect(runDoctorTool({ tier: 'quick' }, { run })).resolves.toContain('取消');
  });
});
