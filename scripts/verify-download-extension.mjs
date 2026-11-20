#!/usr/bin/env node

/**
 * 扩展打包与加载校验：
 * - 连续两次打包到独立临时目录
 * - 比较 zip 字节、SHA-256、版本与固定扩展 ID
 * - 校验解压目录可直接加载且不含源清单、测试文件或文档
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PACKAGE_ROOT_FILES,
  ROOT,
  listFiles,
  readJson,
} from './lib/download-extension-files.mjs';
import {
  assertManifestIdentity,
  readExtensionIdentity,
  resolveManifestExtensionId,
} from './lib/download-extension-identity.mjs';

// 打包脚本路径
const PACKAGE_SCRIPT = path.join(ROOT, 'scripts/package-download-extension.mjs');

// 浏览器形态与清单映射
const FLAVORS = [
  { key: 'chrome', manifest: 'manifest.chrome.json' },
  { key: 'edge', manifest: 'manifest.chrome.json' },
  { key: 'firefox', manifest: 'manifest.firefox.json' },
];

// 允许出现在包根级的文件
const ROOT_FILES = new Set([...PACKAGE_ROOT_FILES, 'manifest.json']);

/**
 * 抛出可读错误
 * @param {string} message 错误信息
 * @returns {never}
 */
function fail(message) {
  throw new Error(message);
}

/**
 * 计算文件 SHA-256
 * @param {string} filePath 文件路径
 * @returns {string}
 */
function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

/**
 * 运行一次打包
 * @param {string} outputDir 输出目录
 * @returns {void}
 */
function runPackaging(outputDir) {
  const result = spawnSync(process.execPath, [PACKAGE_SCRIPT], {
    cwd: ROOT,
    env: { ...process.env, YUNA_EXTENSION_OUTPUT_DIR: outputDir },
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    fail(`打包失败（退出码 ${result.status ?? 'unknown'}）`);
  }
}

/**
 * 校验包根级文件与目录清单
 * @param {string} packageDir 扩展目录
 * @param {string} flavor 浏览器形态
 * @returns {string[]} 文件清单
 */
function assertCleanPackage(packageDir, flavor) {
  const files = listFiles(packageDir);
  const roots = new Set(files.map((file) => file.split('/')[0]));
  for (const name of roots) {
    if (!ROOT_FILES.has(name) && !['icons', 'src', 'shared', 'vendor'].includes(name)) {
      fail(`${flavor} 包含非预期根级条目：${name}`);
    }
  }
  for (const forbidden of [
    'manifest.chrome.json',
    'manifest.firefox.json',
    'README.md',
    'RELEASE.md',
    'INSTALL.md',
    'INSTALL.template.md',
  ]) {
    if (files.includes(forbidden)) {
      fail(`${flavor} 包含源文件或文档：${forbidden}`);
    }
  }
  if (files.some((file) => /\.(test|spec)\./.test(file))) {
    fail(`${flavor} 包含测试文件`);
  }
  const entries = readdirSync(packageDir).sort();
  const expectedEntries = [...ROOT_FILES, 'icons', 'shared', 'src', 'vendor'].sort();
  if (entries.join('\n') !== expectedEntries.join('\n')) {
    fail(`${flavor} 根目录条目不符合干净加载要求：${entries.join(', ')}`);
  }
  return files;
}

/**
 * 读取并校验固定扩展 ID
 * @param {string} packageDir 扩展目录
 * @param {string} flavor 浏览器形态
 * @param {Record<string, string>} identity 登记身份
 * @returns {string}
 */
function assertPackageIdentity(packageDir, flavor, identity) {
  const manifest = readJson(path.join(packageDir, 'manifest.json'));
  const sidecar = readJson(path.join(packageDir, 'extension-id.json'));
  const expected = resolveManifestExtensionId(flavor, manifest);
  assertManifestIdentity({ flavor, manifest, identity });
  if (sidecar.extensionId !== expected) {
    fail(`${flavor} extension-id.json 与清单固定 ID 不一致`);
  }
  return expected;
}

/**
 * 比较两次打包结果
 * @param {string} firstDir 第一次输出目录
 * @param {string} secondDir 第二次输出目录
 * @param {Record<string, string>} identity 登记身份
 * @returns {Array<{ flavor: string; sha256: string; extensionId: string }>}
 */
function compareOutputs(firstDir, secondDir, identity) {
  const first = readJson(path.join(firstDir, 'build-report.json'));
  const second = readJson(path.join(secondDir, 'build-report.json'));
  if (first.version !== second.version) {
    fail('两次打包版本不一致');
  }
  const summary = [];
  for (const flavor of FLAVORS) {
    const left = first.packages.find((item) => item.flavor === flavor.key);
    const right = second.packages.find((item) => item.flavor === flavor.key);
    if (!left || !right) {
      fail(`缺少 ${flavor.key} 打包结果`);
    }
    if (left.sha256 !== right.sha256 || left.zip !== right.zip) {
      fail(`${flavor.key} 两次打包 SHA-256 不一致`);
    }
    if (left.files.join('\n') !== right.files.join('\n')) {
      fail(`${flavor.key} 两次打包文件清单不一致`);
    }
    if (sha256File(path.join(firstDir, left.zip)) !== left.sha256) {
      fail(`${flavor.key} zip 实际 SHA-256 与报告不一致`);
    }
    if (sha256File(path.join(firstDir, left.zip)) !== sha256File(path.join(secondDir, right.zip))) {
      fail(`${flavor.key} zip 字节不可复现`);
    }
    const firstPackage = path.join(firstDir, flavor.key);
    assertCleanPackage(firstPackage, flavor.key);
    const extensionId = assertPackageIdentity(firstPackage, flavor.key, identity);
    if (extensionId !== left.extensionId) {
      fail(`${flavor.key} 报告扩展 ID 与清单不一致`);
    }
    summary.push({ flavor: flavor.key, sha256: left.sha256, extensionId });
  }
  const firstSums = readFileSync(path.join(firstDir, 'SHA256SUMS.txt'), 'utf8');
  const secondSums = readFileSync(path.join(secondDir, 'SHA256SUMS.txt'), 'utf8');
  if (firstSums !== secondSums) {
    fail('两次打包 SHA256SUMS.txt 不一致');
  }
  return summary;
}

/**
 * 入口
 * @returns {void}
 */
function main() {
  const identity = readExtensionIdentity();
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'yuna-extension-verify-'));
  const firstDir = path.join(tempRoot, 'first');
  const secondDir = path.join(tempRoot, 'second');
  try {
    runPackaging(firstDir);
    runPackaging(secondDir);
    const summary = compareOutputs(firstDir, secondDir, identity);
    process.stdout.write('[verify-extension] 可复现打包与干净加载目录校验通过\n');
    for (const item of summary) {
      process.stdout.write(
        `  ${item.flavor}: id=${item.extensionId} sha256=${item.sha256}\n`,
      );
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`[verify-extension] 失败：${message}\n`);
  process.exitCode = 1;
}
