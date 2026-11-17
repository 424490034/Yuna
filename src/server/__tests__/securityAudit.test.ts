/**
 * @jest-environment node
 */
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

describe('生产依赖审计摘要', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'yuna-security-audit-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('汇总 critical/high 并写入归档', async () => {
    const input = path.join(root, 'audit.json');
    const output = path.join(root, 'out');
    await writeFile(
      input,
      JSON.stringify({
        advisories: {
          '1': {
            severity: 'critical',
            module_name: 'demo-critical',
            title: 'critical issue',
            patched_versions: '>=2.0.0',
            findings: [{ paths: ['.>demo-critical'] }],
          },
          '2': {
            severity: 'high',
            module_name: 'demo-high',
            title: 'high issue',
            patched_versions: '>=1.1.0',
            findings: [{ paths: ['.>demo>demo-high'] }],
          },
          '3': {
            severity: 'low',
            module_name: 'demo-low',
            title: 'low issue',
            patched_versions: '>=1.0.1',
            findings: [],
          },
        },
        metadata: {
          vulnerabilities: { critical: 1, high: 1, moderate: 2, low: 3 },
        },
      }),
      'utf8',
    );
    const script = path.join(process.cwd(), 'scripts/security-audit.mjs');
    let exitCode = 0;
    try {
      execFileSync(
        process.execPath,
        [script, '--input', input, '--out-dir', output],
        { stdio: 'pipe' },
      );
    } catch (error) {
      exitCode =
        typeof error === 'object' && error !== null && 'status' in error
          ? Number(error.status)
          : 0;
    }
    expect(exitCode).toBe(1);
    const summary = await readFile(
      path.join(output, 'audit-summary.md'),
      'utf8',
    );
    expect(summary).toContain('critical: 1');
    expect(summary).toContain('demo-critical');
    expect(summary).toContain('demo-high');
    expect(summary).not.toContain('demo-low');
    expect(await readFile(path.join(output, 'audit.json'), 'utf8')).toContain(
      'demo-critical',
    );
  });
});
