// 引擎版本单一来源测试：派生常量与唯一版本清单一致，缺失/非法版本 fail-loud
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ENGINE_PACKAGE_NAME,
  EXPECTED_ENGINE_VERSION,
} from '../../src/main/utils/ai/tools/ide/engineVersion.generated';

/** 版本来源清单相对仓库根路径 */
const POC_MANIFEST = path.join('build', 'ide-tool-poc', 'package.json');

/** 版本派生 helper 路径 */
const HELPER_PATH = path.join(process.cwd(), 'scripts', 'lib', 'engine-version.mjs');

/** helper 调用结果 */
interface HelperResult {
  ok: boolean;
  version?: string | null;
  error?: string;
}

/** 通过子进程调用派生 helper（避免 Jest 直接解析 .mjs） */
function runHelper(mode: 'read' | 'resolve', root: string): HelperResult {
  const script = [
    "import { pathToFileURL } from 'node:url';",
    'const mod = await import(pathToFileURL(process.env.ENGINE_HELPER).href);',
    'const root = process.env.ENGINE_ROOT;',
    "try {",
    "  const version = process.env.ENGINE_MODE === 'resolve' ? mod.resolveEngineVersion(root) : mod.readPocEngineVersion(root);",
    "  console.log(JSON.stringify({ ok: true, version }));",
    '} catch (error) {',
    "  console.log(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));",
    '}',
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      ...process.env,
      ENGINE_HELPER: HELPER_PATH,
      ENGINE_MODE: mode,
      ENGINE_ROOT: root,
    },
  });
  const line = (result.stdout ?? '').trim().split(/\r?\n/).pop() ?? '';
  return JSON.parse(line) as HelperResult;
}

/** 创建带版本清单的临时仓库根 */
function createRoot(version: string | null): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'yuna-engine-version-src-'));
  if (version !== null) {
    const manifestPath = path.join(root, POC_MANIFEST);
    mkdirSync(path.dirname(manifestPath), { recursive: true });
    writeFileSync(
      manifestPath,
      `${JSON.stringify({ dependencies: { [ENGINE_PACKAGE_NAME]: version } }, null, 2)}\n`,
      'utf8',
    );
  }
  return root;
}

describe('引擎版本单一来源', () => {
  const tempRoots: string[] = [];

  afterEach(() => {
    let root = tempRoots.pop();
    while (root) {
      rmSync(root, { recursive: true, force: true });
      root = tempRoots.pop();
    }
  });

  it('派生常量与 build/ide-tool-poc 版本清单一致', () => {
    const manifest = JSON.parse(
      readFileSync(path.join(process.cwd(), POC_MANIFEST), 'utf8'),
    ) as { dependencies?: Record<string, string> };
    expect(EXPECTED_ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.dependencies?.[ENGINE_PACKAGE_NAME]).toBe(EXPECTED_ENGINE_VERSION);
  });

  it('helper 从版本清单解析精确版本', () => {
    const root = createRoot('19.4.0');
    tempRoots.push(root);
    expect(runHelper('read', root)).toEqual({ ok: true, version: '19.4.0' });
    expect(runHelper('resolve', root)).toEqual({ ok: true, version: '19.4.0' });
  });

  it('版本清单缺失时 resolve fail-loud 并给出可操作提示', () => {
    const root = createRoot(null);
    tempRoots.push(root);
    const result = runHelper('resolve', root);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('build/ide-tool-poc/package.json');
    expect(result.error).toContain('精确版本');
  });

  it('范围版本等非精确写法被拒绝', () => {
    const root = createRoot('^19.4.0');
    tempRoots.push(root);
    expect(runHelper('read', root)).toEqual({ ok: true, version: null });
    expect(runHelper('resolve', root).ok).toBe(false);
  });
});
