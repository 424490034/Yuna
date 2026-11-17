#!/usr/bin/env node

/**
 * 扫描发布产物并生成带 SHA-256 的物料清单。
 * 用法：node scripts/generate-release-manifest.mjs [文件或目录...] --out release-manifest.json
 */

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** 帮助文本 */
const HELP = `生成下载中心发布物料清单。

用法：
  node scripts/generate-release-manifest.mjs <文件或目录...> [--out <清单>] [--json]

参数：
  --out <路径>   清单输出路径，默认 release-manifest.json
  --json         仅输出 JSON 结果
  --help, -h     显示帮助

说明：
  - 目录会递归扫描普通文件；输出清单自身不会被包含。
  - 清单条目路径相对于当前工作目录。
  - SHA-256 由实际文件内容计算。`;

/**
 * 解析参数
 * @param {string[]} argv 参数
 * @returns {{ targets: string[], out: string, json: boolean }} 参数
 */
const parseArgs = (argv) => {
  const targets = [];
  const result = { targets, out: 'release-manifest.json', json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === '--help' || item === '-h') {
      process.stdout.write(`${HELP}\n`);
      process.exit(0);
    }
    if (item === '--json') {
      result.json = true;
      continue;
    }
    if (item === '--out') {
      const value = argv[++index];
      if (!value) {
        throw new Error('--out 需要路径');
      }
      result.out = value;
      continue;
    }
    if (item.startsWith('-')) {
      throw new Error(`未知参数：${item}`);
    }
    targets.push(item);
  }
  if (targets.length === 0) {
    throw new Error('至少需要一个文件或目录');
  }
  return result;
};

/**
 * 递归收集文件
 * @param {string} target 目标路径
 * @param {Set<string>} files 结果集合
 * @returns {Promise<void>}
 */
const collectFiles = async (target, files) => {
  const absolute = path.resolve(target);
  const info = await stat(absolute);
  if (info.isFile()) {
    files.add(absolute);
    return;
  }
  if (!info.isDirectory()) {
    return;
  }
  const entries = await readdir(absolute, { withFileTypes: true });
  for (const entry of entries) {
    await collectFiles(path.join(absolute, entry.name), files);
  }
};

/**
 * 计算文件 SHA-256
 * @param {string} file 文件路径
 * @returns {Promise<{ sha256: string, bytes: number }>} 摘要与大小
 */
const hashFile = (file) =>
  new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    let bytes = 0;
    const stream = createReadStream(file);
    stream.on('data', (chunk) => {
      bytes += chunk.length;
      hash.update(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => resolve({ sha256: hash.digest('hex'), bytes }));
  });

/**
 * 主流程
 */
const main = async () => {
  const options = parseArgs(process.argv.slice(2));
  const outPath = path.resolve(options.out);
  const files = new Set();
  for (const target of options.targets) {
    await collectFiles(target, files);
  }
  files.delete(outPath);
  const entries = [];
  for (const file of Array.from(files).sort()) {
    const digest = await hashFile(file);
    entries.push({
      path: path.relative(process.cwd(), file).split(path.sep).join('/'),
      sha256: digest.sha256,
      bytes: digest.bytes,
    });
  }
  const manifest = { generatedAt: new Date().toISOString(), files: entries };
  await mkdir(path.dirname(outPath), { recursive: true });
  const temporary = `${outPath}.tmp`;
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  await rename(temporary, outPath);
  if (options.json) {
    process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
    return;
  }
  process.stdout.write(
    `已生成 ${outPath}，包含 ${entries.length} 个文件\n`,
  );
  entries.forEach((entry) => {
    process.stdout.write(`${entry.sha256}  ${entry.path}\n`);
  });
};

void main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
