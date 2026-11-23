/**
 * @jest-environment node
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** 清单结构 */
interface ReleaseManifest {
  files: Array<{ path: string; sha256: string; bytes: number }>;
}

describe('发布物料清单生成', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'yuna-release-manifest-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('生成清单并通过校验脚本', async () => {
    await mkdir(path.join(root, 'artifacts'), { recursive: true });
    await writeFile(path.join(root, 'artifacts', 'app.bin'), 'abc', 'utf8');
    await writeFile(path.join(root, 'legal.txt'), 'license', 'utf8');
    const generator = path.join(
      process.cwd(),
      'scripts/generate-release-manifest.mjs',
    );
    const verifier = path.join(
      process.cwd(),
      'scripts/verify-download-release.mjs',
    );
    execFileSync(
      process.execPath,
      [generator, 'artifacts', 'legal.txt', '--out', 'manifest.json'],
      { cwd: root },
    );
    const manifest = JSON.parse(
      await readFile(path.join(root, 'manifest.json'), 'utf8'),
    ) as ReleaseManifest;
    expect(manifest.files.map((item) => item.path)).toEqual([
      'artifacts/app.bin',
      'legal.txt',
    ]);
    expect(manifest.files[0]?.bytes).toBe(3);
    execFileSync(
      process.execPath,
      [verifier, '--manifest', 'manifest.json'],
      { cwd: root },
    );
    await writeFile(path.join(root, 'artifacts', 'app.bin'), 'changed', 'utf8');
    expect(() =>
      execFileSync(
        process.execPath,
        [verifier, '--manifest', 'manifest.json'],
        { cwd: root, stdio: 'pipe' },
      ),
    ).toThrow();
  });
});
