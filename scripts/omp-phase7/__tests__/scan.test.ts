import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanUnit } from '../scan';
import type { Phase7Unit } from '../types';

/** 创建临时目录。 */
function createTempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'omp-phase7-scan-'));
}

/** 写入测试文件。 */
function writeFile(root: string, relativePath: string, content: string): void {
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

/** 构造测试单元。 */
function createUnit(overrides: Partial<Phase7Unit> = {}): Phase7Unit {
  return {
    id: 'remaining:test',
    kind: 'remaining',
    title: 'test',
    domain: 'core',
    upstreamPath: 'upstream/dir',
    localCandidates: ['src/a.ts'],
    evidencePaths: ['docs/e.md'],
    status: 'planned',
    ...overrides,
  };
}

describe('scanUnit', () => {
  let root = '';

  afterEach(() => {
    if (root) {
      fs.rmSync(root, { recursive: true, force: true });
      root = '';
    }
  });

  it('识别存在的本仓候选和非空证据', () => {
    root = createTempRoot();
    writeFile(root, 'src/a.ts', 'export {};');
    writeFile(root, 'docs/e.md', '# evidence');
    const result = scanUnit({ root, unit: createUnit() });
    expect(result.localFound).toEqual(['src/a.ts']);
    expect(result.localMissing).toEqual([]);
    expect(result.evidenceOk).toEqual(['docs/e.md']);
    expect(result.evidenceMissing).toEqual([]);
    expect(result.evidenceEmpty).toEqual([]);
  });

  it('识别缺失候选、缺失证据和空证据', () => {
    root = createTempRoot();
    writeFile(root, 'docs/empty.md', '');
    const result = scanUnit({
      root,
      unit: createUnit({
        localCandidates: ['src/missing.ts'],
        evidencePaths: ['docs/missing.md', 'docs/empty.md'],
      }),
    });
    expect(result.localMissing).toEqual(['src/missing.ts']);
    expect(result.evidenceMissing).toEqual(['docs/missing.md']);
    expect(result.evidenceEmpty).toEqual(['docs/empty.md']);
  });

  it('参考根缺失时标记未验证且不抛异常', () => {
    root = createTempRoot();
    const result = scanUnit({ root, unit: createUnit(), referenceRoot: path.join(root, 'missing') });
    expect(result.upstreamVerified).toBe(false);
    expect(result.upstreamFileCount).toBe(0);
    expect(result.warnings).toContain('upstream-missing');
  });

  it('参考根存在时统计文件和字节数', () => {
    root = createTempRoot();
    writeFile(root, 'upstream/dir/a.ts', '12345');
    writeFile(root, 'upstream/dir/nested/b.ts', '123');
    const result = scanUnit({ root, unit: createUnit(), referenceRoot: root });
    expect(result.upstreamVerified).toBe(true);
    expect(result.upstreamFileCount).toBe(2);
    expect(result.upstreamBytes).toBe(8);
  });

  it('结果路径统一为正斜杠且不包含绝对路径', () => {
    root = createTempRoot();
    writeFile(root, 'src/a.ts', 'x');
    writeFile(root, 'docs/e.md', 'x');
    const result = scanUnit({ root, unit: createUnit() });
    expect(result.localFound[0]).not.toContain('\\');
    expect(result.evidenceOk[0]).not.toContain('\\');
    expect(result.localFound[0]).not.toContain(root);
  });
});
