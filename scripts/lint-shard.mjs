#!/usr/bin/env node
/**
 * lint-shard.mjs
 * 全量 ESLint 分片执行器：按源码体量把仓库目录切成若干单元并合并成分片，
 * 每个分片独立 ESLint 进程、独立堆上限与缓存文件，限制并发数执行，
 * 避免单进程扫全仓时堆峰值顶到 8GB 把机器拖入换页。
 * 用法：node scripts/lint-shard.mjs [--dry-run]
 * 环境变量：LINT_SHARDS（分片数，默认 4）、LINT_CONCURRENCY（并发分片数，默认 2）、LINT_HEAP_MB（单分片堆上限 MB，默认 3072）
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓库根目录 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 参与 ESLint 的源码后缀 */
const LINT_EXTS = new Set(['.js', '.jsx', '.ts', '.tsx']);

/** 明确被忽略、不参与遍历的目录名（与 .eslintignore 及 ignorePatterns 对应） */
const SKIPPED_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-electron',
  'build',
  'release',
  'coverage',
  'vendor',
  'ci',
  'migrations',
  'scripts',
  'rust',
  'logs',
]);

/** 单单元最大源码文件数，超过则继续按子目录拆分 */
const UNIT_MAX_FILES = 1200;

/** 单分片超时（毫秒），超时强杀避免无输出挂起 */
const SHARD_TIMEOUT_MS = 30 * 60 * 1000;

/** 解析正整数环境变量，缺失或非法回退默认值 */
function readPositiveInt(name, fallback) {
  const value = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** 判断目录是否需要跳过：以点开头的隐藏目录跳过，.erb 例外参与 */
function isSkippedDir(name) {
  if (name === '.erb') return false;
  return name.startsWith('.') || SKIPPED_DIRS.has(name);
}

/** 判断文件名是否属于可 lint 的源码后缀（隐藏文件不参与，与 ESLint 默认忽略一致） */
function isLintableFile(name) {
  if (name.startsWith('.')) return false;
  return LINT_EXTS.has(path.extname(name));
}

/** 统计目录内可 lint 的源码文件数（递归，跳过被忽略目录） */
function countFiles(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let total = 0;
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!isSkippedDir(entry.name)) total += countFiles(path.join(dir, entry.name));
    } else if (entry.isFile() && isLintableFile(entry.name)) {
      total += 1;
    }
  }
  return total;
}

/**
 * 收集分片单元：目录内源码数不超过阈值则整目录作为一个单元，
 * 超过则下沉到子目录继续拆分，保持每个单元体量可控。
 * @param {string} dirAbs 目录绝对路径
 * @param {string} rel 相对仓库根的路径（用于传给 ESLint）
 * @returns {{ paths: string[], count: number }[]} 单元列表
 */
function collectUnits(dirAbs, rel) {
  const count = countFiles(dirAbs);
  if (count === 0) return [];
  if (count <= UNIT_MAX_FILES) return [{ paths: [rel], count }];
  const units = [];
  for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    if (!entry.isDirectory() || isSkippedDir(entry.name)) continue;
    units.push(...collectUnits(path.join(dirAbs, entry.name), rel + '/' + entry.name));
  }
  return units;
}

/** 把单元按文件数从大到小贪心分配到各分片，尽量均衡每个分片的体量 */
function distribute(units, shardCount) {
  const shards = Array.from({ length: shardCount }, () => ({ paths: [], count: 0 }));
  const ordered = [...units].sort((left, right) => right.count - left.count);
  for (const unit of ordered) {
    let target = shards[0];
    for (const shard of shards) {
      if (shard.count < target.count) target = shard;
    }
    target.paths.push(...unit.paths);
    target.count += unit.count;
  }
  return shards.filter((shard) => shard.paths.length > 0);
}

/** 汇总仓库内的分片单元（仅遍历根级目录，根级源码文件均被忽略或后缀不在范围内） */
function collectAllUnits() {
  const units = [];
  for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory() || isSkippedDir(entry.name)) continue;
    units.push(...collectUnits(path.join(ROOT, entry.name), entry.name));
  }
  return units;
}

/** 以独立子进程执行单个分片的 ESLint，返回退出码与完整输出 */
function runShard(shard, index, heapMb) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (code, output) => {
      if (settled) return;
      settled = true;
      resolve({ code, output, count: shard.count });
    };
    const eslintBin = path.join(ROOT, 'node_modules', 'eslint', 'bin', 'eslint.js');
    const cacheFile = path.join('node_modules', '.cache', 'eslint-shards', 'shard-' + index + '.eslintcache');
    const args = [
      '--max-old-space-size=' + heapMb,
      eslintBin,
      ...shard.paths,
      '--ext',
      '.js,.jsx,.ts,.tsx',
      '--no-error-on-unmatched-pattern',
      '--cache',
      '--cache-location',
      cacheFile,
    ];
    const child = spawn(process.execPath, args, {
      cwd: ROOT,
      env: { ...process.env, NODE_ENV: 'development' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const append = (chunk) => {
      output += chunk.toString();
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const timer = setTimeout(() => {
      output += '\n[shard ' + index + '] 超过 ' + SHARD_TIMEOUT_MS + 'ms 未结束，已强制终止\n';
      child.kill('SIGKILL');
    }, SHARD_TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(timer);
      finish(1, output + '\n[shard ' + index + '] 启动失败: ' + error.message);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      finish(code ?? 1, output);
    });
  });
}

/** 固定宽度工作池：并发执行全部分片并汇总失败输出 */
async function runPool(shards, concurrency, heapMb) {
  const queue = shards.map((shard, index) => ({ shard, index }));
  const outcomes = [];
  const worker = async () => {
    for (;;) {
      const item = queue.shift();
      if (!item) return;
      const startedAt = Date.now();
      const result = await runShard(item.shard, item.index, heapMb);
      const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
      const tag = result.code === 0 ? '[lint-shard] ✓' : '[lint-shard] ✗';
      process.stdout.write(tag + ' 分片 ' + item.index + '（' + result.count + ' 个文件，' + seconds + 's，退出码 ' + result.code + '）\n');
      outcomes.push(result);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, shards.length) }, () => worker()));
  return outcomes;
}

/** 主流程：收集单元 → 分配分片 → 限并发执行 → 失败分片回放输出 → 设置退出码 */
async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const shardCount = readPositiveInt('LINT_SHARDS', 4);
  const concurrency = readPositiveInt('LINT_CONCURRENCY', 2);
  const heapMb = readPositiveInt('LINT_HEAP_MB', 3072);
  const units = collectAllUnits();
  const shards = distribute(units, shardCount);
  const totalFiles = units.reduce((sum, unit) => sum + unit.count, 0);
  process.stdout.write(
    '[lint-shard] 共 ' + totalFiles + ' 个源码文件，拆为 ' + shards.length + ' 个分片；并发 ' + concurrency + '，单分片堆上限 ' + heapMb + 'MB\n',
  );
  if (dryRun) {
    for (const shard of shards) process.stdout.write('  · ' + shard.count + ' 个文件：' + shard.paths.join(' ') + '\n');
    return;
  }
  const outcomes = await runPool(shards, concurrency, heapMb);
  let failed = 0;
  for (const outcome of outcomes) {
    if (outcome.code === 0) continue;
    failed += 1;
    process.stdout.write('\n━━━ lint-shard 分片失败输出 ━━━\n' + outcome.output + '\n');
  }
  if (failed > 0) {
    process.stdout.write('[lint-shard] ' + failed + '/' + outcomes.length + ' 个分片失败\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write('[lint-shard] 全部 ' + outcomes.length + ' 个分片通过\n');
}

main().catch((error) => {
  process.stderr.write('[lint-shard] 执行失败：' + String(error) + '\n');
  process.exitCode = 1;
});
