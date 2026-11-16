#!/usr/bin/env node

/**
 * 校验下载中心发布物料清单：检查文件存在性并输出真实 SHA-256。
 * 只读取实际文件，不生成、不补写任何发布产物或校验和。
 *
 * 用法：
 *   node scripts/verify-download-release.mjs --manifest release-manifest.json
 *   node scripts/verify-download-release.mjs --manifest release-manifest.json --root .
 *   node scripts/verify-download-release.mjs --manifest release-manifest.json --json
 */

import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

// 帮助文本
const HELP_TEXT = `
校验下载中心发布物料清单中的文件存在性与 SHA-256。

用法：
  node scripts/verify-download-release.mjs --manifest <清单路径> [--root <解析根目录>] [--json]
  node scripts/verify-download-release.mjs <清单路径> [--root <解析根目录>] [--json]

参数：
  --manifest <路径>  物料清单 JSON 路径
  --root <目录>      相对路径的解析根目录，默认清单文件所在目录
  --json             仅输出 JSON 结果
  --help, -h         显示本帮助

清单格式：
  {
    "files": [
      { "path": "release/build/Yuna_Setup_0.0.3.exe", "sha256": "<可选，64 位十六进制>" }
    ]
  }

说明：
  - 清单也可直接使用数组作为根节点。
  - 条目可写字符串路径，或写 { path, sha256 } 对象。
  - sha256 为期望值时执行比对；省略时只输出实际哈希。
  - 文件缺失、不是普通文件或哈希不匹配时退出码为 1。
  - 参数或清单格式错误时退出码为 2。
  - 本脚本不生成清单、不写入任何文件。

示例：
  node scripts/verify-download-release.mjs --manifest release-manifest.json
  node scripts/verify-download-release.mjs release-manifest.json --json
`;

/**
 * 输出帮助文本
 */
function printHelp() {
  console.log(HELP_TEXT.trim());
}

/**
 * 读取清单文件并解析 JSON
 * @param {string} manifestPath 清单路径
 * @returns {unknown} 解析结果
 */
function readManifest(manifestPath) {
  // 读取清单原文，解析失败时抛出可读错误
  const content = readFileSync(manifestPath, 'utf8');
  try {
    return JSON.parse(content);
  } catch {
    throw new Error(`清单不是合法 JSON：${manifestPath}`);
  }
}

/**
 * 归一化清单条目
 * @param {unknown} manifest 清单解析结果
 * @returns {Array<{ path: string, sha256: string | null }>} 归一化条目
 */
function normalizeEntries(manifest) {
  // 兼容数组根节点与 { files: [] } 两种写法
  const list = Array.isArray(manifest)
    ? manifest
    : manifest && typeof manifest === 'object' && Array.isArray(manifest.files)
      ? manifest.files
      : null;

  if (!list || list.length === 0) {
    throw new Error('清单必须包含非空 files 数组');
  }

  return list.map((item, index) => {
    // 字符串条目只校验存在性并输出哈希
    if (typeof item === 'string') {
      if (!item.trim()) throw new Error(`第 ${index + 1} 项路径为空`);
      return { path: item.trim(), sha256: null };
    }

    if (!item || typeof item !== 'object' || typeof item.path !== 'string' || !item.path.trim()) {
      throw new Error(`第 ${index + 1} 项缺少有效 path`);
    }

    // 期望哈希必须是 64 位十六进制
    let expected = null;
    if (typeof item.sha256 === 'string' && item.sha256.trim()) {
      expected = item.sha256.trim().toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(expected)) {
        throw new Error(`第 ${index + 1} 项 sha256 不是 64 位十六进制`);
      }
    }

    return { path: item.path.trim(), sha256: expected };
  });
}

/**
 * 计算文件 SHA-256
 * @param {string} filePath 文件路径
 * @returns {Promise<string>} 十六进制摘要
 */
function hashFile(filePath) {
  // 流式计算，避免一次性读入大体积安装包
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolvePromise(hash.digest('hex')));
  });
}

/**
 * 解析命令行参数
 * @param {string[]} argv 参数列表
 * @returns {{ manifestPath: string, root: string, json: boolean }} 解析结果
 */
function parseArgs(argv) {
  // 默认值
  const options = { manifestPath: '', root: process.cwd(), json: false };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '--json') {
      options.json = true;
      continue;
    }

    if (arg === '--manifest') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--manifest 缺少路径');
      options.manifestPath = value;
      index += 1;
      continue;
    }

    if (arg === '--root') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--root 缺少目录');
      options.root = resolve(value);
      index += 1;
      continue;
    }

    if (arg.startsWith('-')) {
      throw new Error(`未知参数：${arg}`);
    }

    // 首个位置参数作为清单路径
    if (!options.manifestPath) {
      options.manifestPath = arg;
      continue;
    }

    throw new Error(`多余参数：${arg}`);
  }

  if (!options.manifestPath) {
    throw new Error('缺少 --manifest <清单路径>');
  }

  return options;
}

/**
 * 校验全部条目
 * @param {Array<{ path: string, sha256: string | null }>} entries 归一化条目
 * @param {string} root 解析根目录
 * @returns {Promise<Array<object>>} 逐项结果
 */
async function verifyEntries(entries, root) {
  // 逐项检查并记录状态
  const results = [];

  for (const entry of entries) {
    // 绝对路径直接使用，相对路径按解析根目录解析
    const resolvedPath = isAbsolute(entry.path) ? entry.path : resolve(root, entry.path);
    const item = {
      path: entry.path,
      resolvedPath,
      expectedSha256: entry.sha256,
      exists: false,
      sha256: null,
      status: 'missing',
      error: null,
    };

    try {
      item.sha256 = await hashFile(resolvedPath);
      item.exists = true;
      item.status = entry.sha256 && entry.sha256 !== item.sha256 ? 'mismatch' : 'ok';
    } catch (error) {
      // 目录、权限不足与不存在统一记为 missing，并保留原因
      item.error = error && typeof error === 'object' && 'code' in error ? String(error.code) : String(error);
    }

    results.push(item);
  }

  return results;
}

/**
 * 输出人类可读结果
 * @param {Array<object>} results 逐项结果
 */
function printHuman(results) {
  // 每项输出状态、实际哈希与路径
  for (const item of results) {
    if (item.status === 'ok') {
      console.log(`[OK]       ${item.sha256}  ${item.path}`);
      continue;
    }

    if (item.status === 'mismatch') {
      console.log(`[MISMATCH] expected=${item.expectedSha256} actual=${item.sha256}  ${item.path}`);
      continue;
    }

    const reason = item.error ? ` (${item.error})` : '';
    console.log(`[MISSING]  ${item.path}${reason}`);
  }

  const okCount = results.filter((item) => item.status === 'ok').length;
  const mismatchCount = results.filter((item) => item.status === 'mismatch').length;
  const missingCount = results.filter((item) => item.status === 'missing').length;
  console.log('');
  console.log(`共 ${results.length} 项：通过 ${okCount}，缺失 ${missingCount}，不匹配 ${mismatchCount}`);
}

/**
 * 主流程
 * @returns {Promise<number>} 退出码
 */
async function main() {
  const argv = process.argv.slice(2);

  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    return 0;
  }

  let options;
  let entries;
  try {
    options = parseArgs(argv);
    const manifestPath = resolve(options.manifestPath);
    // 清单默认按自身所在目录解析相对路径，避免依赖调用位置
    if (!argv.includes('--root')) {
      options.root = dirname(manifestPath);
    }
    entries = normalizeEntries(readManifest(manifestPath));
  } catch (error) {
    console.error(`[verify-download-release] ${error.message}`);
    console.error('使用 --help 查看用法。');
    return 2;
  }

  const results = await verifyEntries(entries, options.root);
  const okCount = results.filter((item) => item.status === 'ok').length;
  const mismatchCount = results.filter((item) => item.status === 'mismatch').length;
  const missingCount = results.filter((item) => item.status === 'missing').length;

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          ok: missingCount === 0 && mismatchCount === 0,
          total: results.length,
          okCount,
          missingCount,
          mismatchCount,
          root: options.root,
          files: results,
        },
        null,
        2,
      ),
    );
  } else {
    printHuman(results);
  }

  return missingCount === 0 && mismatchCount === 0 ? 0 : 1;
}

main()
  .then((code) => {
    // 通过退出码表达校验结果
    process.exitCode = code;
  })
  .catch((error) => {
    // 未预期异常统一退出 2
    console.error(`[verify-download-release] ${error.message}`);
    process.exitCode = 2;
  });
