// info 对 git 变更文件（含未跟踪文件）执行 eslint，用于日常快速校验（跨平台：Windows PowerShell / macOS / Linux）

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 收集 git 变更文件：已跟踪修改（相对 HEAD）+ 未跟踪新文件（排除 .gitignore 忽略项）
function getChangedFiles() {
  // info 排除已删除文件（D）：ESLint 无法匹配已不存在的路径，否则整个校验以 pattern 报错中断
  const tracked = execFileSync('git', ['diff', '--name-only', '--diff-filter=ACMR', 'HEAD'], {
    cwd: root,
  })
    .toString()
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {
    cwd: root,
  })
    .toString()
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const extRe = /\.(js|jsx|ts|tsx)$/;
  // info 再按磁盘存在性兜底：重命名会同时列出旧路径与新路径，旧路径同样不应交给 ESLint
  return [...tracked, ...untracked].filter((f) => extRe.test(f) && fs.existsSync(path.join(root, f)));
}

const files = getChangedFiles();
if (files.length === 0) {
  console.log('lint:changed - 无变更的 js/jsx/ts/tsx 文件');
  process.exit(0);
}

// 复用 lint 脚本的内存配置执行 eslint（路径含空格时逐个传入，规避参数拼接问题）
const eslintBin = path.join(root, 'node_modules', 'eslint', 'bin', 'eslint.js');

// info 单批文件数上限：大合并可产生数百个变更文件，一次性传参会超出 Windows 命令行长度上限
const BATCH_SIZE = 120;

/**
 * 执行单批 ESLint 校验
 * @param {string[]} batchFiles 本批文件路径
 * @returns {number} 退出码（非 0 表示失败）
 */
function runBatch(batchFiles) {
  const args = [
    '--max-old-space-size=4096',
    eslintBin,
    ...batchFiles,
    '--cache',
    '--cache-location',
    path.join('node_modules', '.cache', 'eslint'),
  ];
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'development' },
  });
  // info 进程启动失败（如参数超长）没有任何输出，显式提示避免静默失败
  if (result.error) {
    console.error(`lint:changed - ESLint 启动失败: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

let exitCode = 0;
for (let index = 0; index < files.length; index += BATCH_SIZE) {
  const batchExit = runBatch(files.slice(index, index + BATCH_SIZE));
  if (batchExit !== 0) {
    exitCode = batchExit;
  }
}
process.exit(exitCode);