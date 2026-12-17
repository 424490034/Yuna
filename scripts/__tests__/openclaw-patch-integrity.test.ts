import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import patchIntegrity from '../openclaw-patch-integrity.cjs';

const { readPatchedDependencies, readPatchTargetFiles, parsePkgNameFromPatchPath, verifyPatchesApplied } =
  patchIntegrity as {
    readPatchedDependencies: (rootDir: string) => Record<string, string>;
    readPatchTargetFiles: (patchAbsPath: string) => string[];
    parsePkgNameFromPatchPath: (patchRelPath: string) => string | null;
    verifyPatchesApplied: (rootDir: string) => { ok: boolean; failures: Array<{ pkg: string; reason: string }> };
  };

/** 创建临时沙箱目录 */
function createSandbox(): string {
  const dir = join(tmpdir(), `patch-integrity-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** 写入最小 package.json（含 pnpm.patchedDependencies） */
function writePackageJson(rootDir: string, patched: Record<string, string>): void {
  writeFileSync(
    join(rootDir, 'package.json'),
    JSON.stringify({ name: 'sandbox', version: '0.0.0', pnpm: { patchedDependencies: patched } }, null, 2),
    'utf-8',
  );
}

describe('openclaw-patch-integrity', () => {
  // 当前用例的沙箱目录列表，afterEach 统一清理
  let sandboxes: string[] = [];

  beforeEach(() => {
    sandboxes = [];
  });

  afterEach(() => {
    for (const dir of sandboxes) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // 忽略清理失败
      }
    }
  });

  it('readPatchedDependencies 解析 pnpm.patchedDependencies', () => {
    const sandbox = createSandbox();
    sandboxes.push(sandbox);
    writePackageJson(sandbox, { 'foo@1.0.0': 'patches/foo.patch' });
    expect(readPatchedDependencies(sandbox)).toEqual({ 'foo@1.0.0': 'patches/foo.patch' });
  });

  it('readPatchedDependencies 缺失字段时返回空对象', () => {
    const sandbox = createSandbox();
    sandboxes.push(sandbox);
    writeFileSync(join(sandbox, 'package.json'), JSON.stringify({ name: 'x' }), 'utf-8');
    expect(readPatchedDependencies(sandbox)).toEqual({});
  });

  it('readPatchTargetFiles 提取 diff 头声明的目标文件', () => {
    const sandbox = createSandbox();
    sandboxes.push(sandbox);
    const patchPath = join(sandbox, 'demo.patch');
    writeFileSync(
      patchPath,
      'diff --git a/lib/index.js b/lib/index.js\n--- a/lib/index.js\n+++ b/lib/index.js\n@@ -1 +1 @@\n-a\n+b\n',
      'utf-8',
    );
    expect(readPatchTargetFiles(patchPath)).toEqual(['lib/index.js']);
  });

  it('readPatchTargetFiles 支持无 diff --git 头的 pnpm 补丁（仅 ---/+++ 头）', () => {
    const sandbox = createSandbox();
    sandboxes.push(sandbox);
    const patchPath = join(sandbox, 'pnpm-format.patch');
    writeFileSync(
      patchPath,
      [
        '===================================================================',
        '--- a/lib/index.js',
        '+++ b/lib/index.js',
        '@@ -1 +1 @@',
        '-a',
        '+b',
        '===================================================================',
        '--- a/lib/types/types.d.ts',
        '+++ b/lib/types/types.d.ts',
        '@@ -1 +1 @@',
        '-c',
        '+d',
        '',
      ].join('\n'),
      'utf-8',
    );
    expect(readPatchTargetFiles(patchPath)).toEqual(['lib/index.js', 'lib/types/types.d.ts']);
  });

  it('parsePkgNameFromPatchPath 支持 scoped 包命名', () => {
    expect(parsePkgNameFromPatchPath('patches/@deepseek-ai__dsh-sdk-client@0.1.2-rc.1.patch')).toBe(
      '@deepseek-ai/dsh-sdk-client@0.1.2-rc.1',
    );
    expect(parsePkgNameFromPatchPath('patches/openclaw@2026.7.1-2.patch')).toBe('openclaw@2026.7.1-2');
    expect(parsePkgNameFromPatchPath('patches/.patch')).toBeNull();
  });

  it('verifyPatchesApplied 无补丁声明时直接通过', () => {
    const sandbox = createSandbox();
    sandboxes.push(sandbox);
    writePackageJson(sandbox, {});
    expect(verifyPatchesApplied(sandbox).ok).toBe(true);
  });

  it('verifyPatchesApplied 补丁文件缺失时报错', () => {
    const sandbox = createSandbox();
    sandboxes.push(sandbox);
    writePackageJson(sandbox, { 'openclaw@1.0.0': 'patches/missing.patch' });
    const result = verifyPatchesApplied(sandbox);
    expect(result.ok).toBe(false);
    expect(result.failures[0].reason).toContain('缺失');
  });

  it('verifyPatchesApplied 目标包目录缺失时报错（依赖未安装）', () => {
    const sandbox = createSandbox();
    sandboxes.push(sandbox);
    writePackageJson(sandbox, { 'openclaw@1.0.0': 'patches/openclaw@1.0.0.patch' });
    mkdirSync(join(sandbox, 'patches'), { recursive: true });
    writeFileSync(
      join(sandbox, 'patches', 'openclaw@1.0.0.patch'),
      'diff --git a/dist/x.js b/dist/x.js\n--- a/dist/x.js\n+++ b/dist/x.js\n@@ -1 +1 @@\n-a\n+b\n',
      'utf-8',
    );
    const result = verifyPatchesApplied(sandbox);
    expect(result.ok).toBe(false);
    expect(result.failures[0].pkg).toBe('openclaw@1.0.0');
  });

  it('verifyPatchesApplied 真实场景：补丁已应用时通过', () => {
    const sandbox = createSandbox();
    sandboxes.push(sandbox);
    if (process.platform === 'win32') {
      // Windows 下 git 需要 sandbox 位于安全目录；非 Windows 环境跳过该用例场景限制
    }
    writePackageJson(sandbox, { 'demo@1.0.0': 'patches/demo@1.0.0.patch' });
    mkdirSync(join(sandbox, 'patches'), { recursive: true });
    mkdirSync(join(sandbox, 'node_modules', 'demo'), { recursive: true });
    writeFileSync(
      join(sandbox, 'patches', 'demo@1.0.0.patch'),
      'diff --git a/lib.js b/lib.js\n--- a/lib.js\n+++ b/lib.js\n@@ -1 +1 @@\n-old\n+new\n',
      'utf-8',
    );
    writeFileSync(join(sandbox, 'node_modules', 'demo', 'lib.js'), 'new\n', 'utf-8');
    const result = verifyPatchesApplied(sandbox);
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
  });

  it('verifyPatchesApplied 真实场景：补丁未应用时报错', () => {
    const sandbox = createSandbox();
    sandboxes.push(sandbox);
    writePackageJson(sandbox, { 'demo@1.0.0': 'patches/demo@1.0.0.patch' });
    mkdirSync(join(sandbox, 'patches'), { recursive: true });
    mkdirSync(join(sandbox, 'node_modules', 'demo'), { recursive: true });
    writeFileSync(
      join(sandbox, 'patches', 'demo@1.0.0.patch'),
      'diff --git a/lib.js b/lib.js\n--- a/lib.js\n+++ b/lib.js\n@@ -1 +1 @@\n-old\n+new\n',
      'utf-8',
    );
    // 目标文件保持原始内容（未打补丁）
    writeFileSync(join(sandbox, 'node_modules', 'demo', 'lib.js'), 'old\n', 'utf-8');
    const result = verifyPatchesApplied(sandbox);
    expect(result.ok).toBe(false);
    expect(result.failures[0].pkg).toBe('demo@1.0.0');
    expect(result.failures[0].reason).toContain('未应用');
  });
});
