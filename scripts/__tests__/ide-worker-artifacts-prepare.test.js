// IDE 工具 worker 开发产物准备核心用例：覆盖指纹漂移、stamp 就绪与 vendor 版本校验。
const {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const {
  IDE_WORKER_ALIAS_NATIVE_MANIFEST,
  IDE_WORKER_ARTIFACTS_STAMP,
  IDE_WORKER_DIST_ENTRY,
  IDE_WORKER_ENGINE_VERSION,
  IDE_WORKER_INTERNAL_NATIVE_MANIFEST,
  computeIdeWorkerFingerprint,
  ensureIdeWorkerRuntimeDependencies,
  inspectIdeWorkerArtifacts,
  writeIdeWorkerArtifactsStamp,
} = require('../ide-worker-artifacts-prepare.cjs');

// 在指定根目录写入文件
function writeFile(root, relative, content) {
  const target = join(root, relative);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

// 构造最小 worker 产物夹具
function buildFixture(root) {
  writeFile(root, join('src', 'main', 'utils', 'ai', 'worker', 'ideToolWorker.ts'), 'export {};\n');
  writeFile(root, join('src', 'main', 'utils', 'aiRuntime', 'ide', 'browser', 'v2', 'a.ts'), 'export {};\n');
  writeFile(root, join('scripts', 'bundle-ide-tool.mjs'), '// bundle\n');
  writeFile(root, join('build', 'ide-tool-poc', 'package.json'), '{"dependencies":{}}\n');
  writeFile(root, join('build', 'ide', 'dist', 'ide-tool-worker.js'), '// worker\n');
  writeFile(root, IDE_WORKER_ENGINE_VERSION, '{"version":"19.5.1"}\n');
  writeFile(root, IDE_WORKER_INTERNAL_NATIVE_MANIFEST, '{"version":"19.5.1"}\n');
  writeFile(root, IDE_WORKER_ALIAS_NATIVE_MANIFEST, '{"version":"19.5.1"}\n');
  writeFile(
    root,
    join('build', 'ide', 'node_modules', '@yuna-platform', 'ide-natives', 'package.json'),
    '{"name":"@yuna-platform/ide-natives","version":"19.5.1"}\n',
  );
  writeFile(
    root,
    join('build', 'ide', 'node_modules', '@oh-my-pi', 'pi-natives', 'package.json'),
    '{"name":"@oh-my-pi/pi-natives","version":"19.5.1"}\n',
  );
  writeFile(
    root,
    join('build', 'ide', 'node_modules', '@oh-my-pi', 'pi-natives', 'path.js'),
    "export * from '@yuna-platform/ide-natives/path';\n",
  );
}

describe('IDE worker 开发产物准备检查', () => {
  it('产物齐全且 stamp 匹配时判定就绪', () => {
    const root = mkdtempSync(join(tmpdir(), 'ide-worker-prepare-'));
    try {
      buildFixture(root);
      const fingerprint = computeIdeWorkerFingerprint(root, '19.5.1', 'win32', 'x64');
      const before = inspectIdeWorkerArtifacts(root, '19.5.1', fingerprint);
      expect(before.ready).toBe(false);
      expect(before.issues.map((issue) => issue.code)).toContain('missing-stamp');

      writeIdeWorkerArtifactsStamp(root, '19.5.1', fingerprint);
      const after = inspectIdeWorkerArtifacts(root, '19.5.1', fingerprint);
      expect(after.issues).toEqual([]);
      expect(after.ready).toBe(true);
      expect(IDE_WORKER_DIST_ENTRY).toContain('ide-tool-worker.js');
      expect(IDE_WORKER_ARTIFACTS_STAMP).toContain('.ide-worker-artifacts.json');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('源码变化或引擎版本变化会令指纹与 stamp 失效', () => {
    const root = mkdtempSync(join(tmpdir(), 'ide-worker-prepare-'));
    try {
      buildFixture(root);
      const first = computeIdeWorkerFingerprint(root, '19.5.1', 'win32', 'x64');
      writeIdeWorkerArtifactsStamp(root, '19.5.1', first);
      expect(inspectIdeWorkerArtifacts(root, '19.5.1', first).ready).toBe(true);

      writeFile(root, join('src', 'main', 'utils', 'ai', 'worker', 'ideToolWorker.ts'), 'export const x = 1;\n');
      const second = computeIdeWorkerFingerprint(root, '19.5.1', 'win32', 'x64');
      expect(second).not.toBe(first);
      expect(inspectIdeWorkerArtifacts(root, '19.5.1', second).issues.map((issue) => issue.code)).toContain(
        'stale-stamp',
      );

      const versionChanged = inspectIdeWorkerArtifacts(root, '19.6.0', first);
      const codes = versionChanged.issues.map((issue) => issue.code);
      expect(codes).toContain('engine-version-mismatch');
      expect(codes).toContain('stale-stamp');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('vendor 缺失或别名版本不一致时判定未就绪', () => {
    const root = mkdtempSync(join(tmpdir(), 'ide-worker-prepare-'));
    try {
      buildFixture(root);
      writeFile(root, IDE_WORKER_ALIAS_NATIVE_MANIFEST, '{"version":"19.5.0"}\n');
      const fingerprint = computeIdeWorkerFingerprint(root, '19.5.1', 'win32', 'x64');
      writeIdeWorkerArtifactsStamp(root, '19.5.1', fingerprint);
      const result = inspectIdeWorkerArtifacts(root, '19.5.1', fingerprint);
      expect(result.ready).toBe(false);
      expect(result.issues.map((issue) => issue.code)).toContain('vendor-version-mismatch');

      rmSync(join(root, IDE_WORKER_INTERNAL_NATIVE_MANIFEST));
      const missing = inspectIdeWorkerArtifacts(root, '19.5.1', fingerprint);
      expect(missing.issues.map((issue) => issue.code)).toContain('missing-vendor');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('运行期依赖缺失时判定未就绪且可从 vendor 同步恢复', () => {
    const root = mkdtempSync(join(tmpdir(), 'ide-worker-prepare-'));
    try {
      buildFixture(root);
      writeFile(
        root,
        join('build', 'ide', 'vendor', '@yuna-platform', 'ide-natives', 'package.json'),
        '{"name":"@yuna-platform/ide-natives","version":"19.5.1"}\n',
      );
      writeFile(
        root,
        join('build', 'ide', 'vendor', '@oh-my-pi', 'pi-natives', 'package.json'),
        '{"name":"@oh-my-pi/pi-natives","version":"19.5.1"}\n',
      );
      writeFile(
        root,
        join('build', 'ide', 'vendor', '@oh-my-pi', 'pi-natives', 'path.js'),
        "export * from '@yuna-platform/ide-natives/path';\n",
      );
      rmSync(join(root, 'build', 'ide', 'node_modules'), { recursive: true, force: true });
      const fingerprint = computeIdeWorkerFingerprint(root, '19.5.1', 'win32', 'x64');
      writeIdeWorkerArtifactsStamp(root, '19.5.1', fingerprint);

      const missing = inspectIdeWorkerArtifacts(root, '19.5.1', fingerprint);
      expect(missing.ready).toBe(false);
      expect(missing.issues.map((issue) => issue.code)).toContain('missing-runtime-dependencies');

      expect(ensureIdeWorkerRuntimeDependencies(root)).toBe(true);
      expect(existsSync(join(root, 'build', 'ide', 'node_modules', '@oh-my-pi', 'pi-natives', 'path.js'))).toBe(
        true,
      );
      expect(inspectIdeWorkerArtifacts(root, '19.5.1', fingerprint).ready).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
