import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  collectModuleSpecifiers,
  resolveGuardedElectronFile,
} from '../check-headless-runtime-manifest.mjs';

/** 仓库根目录 */
const REPO_ROOT = process.cwd();

/** 校验脚本路径 */
const SCRIPT = path.join(REPO_ROOT, 'scripts/check-headless-runtime-manifest.mjs');

/** 受守卫保护的 Electron 加载源码 */
const GUARDED_ELECTRON_SOURCE = [
  "const loadModule = (0, node_module_1.createRequire)(__filename);",
  'const getRuntime = () => {',
  '  if (!process.versions.electron) {',
  '    return {};',
  '  }',
  "  return loadModule('electron');",
  '};',
  '',
].join('\n');

/**
 * 创建编译产物夹具
 * @param {Record<string, string>} files 文件内容
 * @returns {Promise<string>} 临时目录
 */
const createDist = async (files) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'yuna-headless-runtime-'));
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, 'utf8');
  }
  return root;
};

/**
 * 运行校验脚本
 * @param {string} dist 编译产物目录
 * @returns {{ status: number, stdout: string, stderr: string }} 执行结果
 */
const runChecker = (dist) => {
  const result = spawnSync(process.execPath, [SCRIPT, '--dist', dist], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
};

test('模块引用收集识别 createRequire、requireFromHere 与动态 import', () => {
  const source = [
    "const loadModule = (0, node_module_1.createRequire)(__filename);",
    "loadModule('better-sqlite3');",
    'const requireFromHere = createRequire(__filename);',
    "requireFromHere('lodash');",
    "requireFromHere.resolve('tar/package.json');",
    "import('express');",
    "require('ws');",
  ].join('\n');
  const specifiers = collectModuleSpecifiers(source);
  assert.equal(specifiers.has('better-sqlite3'), true);
  assert.equal(specifiers.has('lodash'), true);
  assert.equal(specifiers.has('tar/package.json'), true);
  assert.equal(specifiers.has('express'), true);
  assert.equal(specifiers.has('ws'), true);
});

test('自定义 --dist 使用对应 Electron 守卫路径', () => {
  const dist = path.join(os.tmpdir(), 'yuna-custom-dist');
  assert.equal(
    resolveGuardedElectronFile(dist),
    path.join(dist, 'main', 'utils', 'electronRuntime.js'),
  );
});

test('自定义 --dist 通过受守卫保护的 Electron 检查', async () => {
  const dist = await createDist({
    'main/utils/electronRuntime.js': GUARDED_ELECTRON_SOURCE,
    'server/index.js': "require('lodash');\n",
  });
  try {
    const result = runChecker(dist);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /校验通过/);
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});

test('识别 requireFromHere 与动态 import 的缺失运行时依赖', async () => {
  const dist = await createDist({
    'server/index.js': [
      'const { createRequire } = require("node:module");',
      'const requireFromHere = createRequire(__filename);',
      'requireFromHere("missing-from-here-package");',
      'import("missing-dynamic-package");',
      '',
    ].join('\n'),
  });
  try {
    const result = runChecker(dist);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing-from-here-package/);
    assert.match(result.stderr, /missing-dynamic-package/);
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});

test('better-sqlite3 作为可选运行时依赖不要求清单声明', async () => {
  const dist = await createDist({
    'server/sqlite.js': [
      'const { createRequire } = require("node:module");',
      'const requireFromHere = createRequire(__filename);',
      'const candidate = () => requireFromHere("better-sqlite3");',
      '',
    ].join('\n'),
  });
  try {
    const result = runChecker(dist);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /better-sqlite3/);
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});
