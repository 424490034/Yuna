/**
 * 变更完成度仪表盘脚本
 *
 * Pulse CI 集成：项目专属的完成度统计工具，与 `pulse status` 互补。
 * `pulse status` 展示活跃变更的实时状态，本脚本展示全局完成度宏观视图。
 *
 * 扫描全部 openspec/changes/ 下的变更目录，输出各变更的完成度统计表。
 * 仅输出报告，不修改任何文件。
 *
 * 用法：
 *   pnpm run docs:dashboard
 *
 * 完成度判定依据「tasks.md」中的状态标记（✅/🔄/📋/⛔ 等）。
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/* 项目根目录 */
const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const DOCS_DIR = join(ROOT, 'openspec', 'changes');

/* 技术债标准命名 */
const TECH_DEBT_FILE = 'tech-debt.md';

/* 状态标记正则（按优先级匹配，首个命中即生效） */
const STATUS_PATTERNS = [
  { key: 'done', label: '已完成', regex: /✅|已完成|done|complete/i, emoji: '✅' },
  { key: 'doing', label: '开发中', regex: /🔄|开发中|进行中|in progress|doing/i, emoji: '🔄' },
  { key: 'todo', label: '待开始', regex: /📋|待开始|未开始|todo|pending/i, emoji: '📋' },
  { key: 'blocked', label: '阻塞', regex: /⛔|阻塞|blocked|block/i, emoji: '⛔' },
];

/* 状态对应的完成度百分比（用于进度条渲染） */
const STATUS_PERCENT = {
  done: 100,
  doing: 50,
  todo: 0,
  blocked: 0,
  unknown: 0,
};

/**
 * 安全读取目录
 * @param {string} dir - 目录路径
 * @returns {Promise<string[]>}
 */
async function safeReadDir(dir) {
  if (!existsSync(dir)) return [];
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}

/**
 * 判断是否为目录
 * @param {string} p - 路径
 * @returns {Promise<boolean>}
 */
async function isDirectory(p) {
  const s = await stat(p).catch(() => null);
  return !!s && s.isDirectory();
}

/**
 * 统计单个变更目录的技术债数量
 * @param {string} changeDir - 变更目录
 * @returns {Promise<number>}
 */
async function countTechDebt(changeDir) {
  let count = 0;
  const walk = async (dir) => {
    const entries = await safeReadDir(dir);
    for (const e of entries) {
      const p = join(dir, e);
      if (await isDirectory(p)) {
        await walk(p);
      } else if (e === TECH_DEBT_FILE) {
        count += 1;
      }
    }
  };
  await walk(changeDir);
  return count;
}

/**
 * 解析变更完成状态，推断当前阶段
 * @param {string} changeDir - 变更目录
 * @param {string} changeName - 变更名
 * @returns {Promise<{name: string, status: string}>}
 */
async function parseChangeStatus(changeDir, changeName) {
  const tasksFile = join(changeDir, 'tasks.md');
  if (existsSync(tasksFile)) {
    try {
      const content = await readFile(tasksFile, 'utf8');
      for (const pat of STATUS_PATTERNS) {
        if (pat.regex.test(content)) {
          return { name: changeName, status: pat.key };
        }
      }
    } catch {
      /* 读取失败按未知处理 */
    }
  }
  return { name: changeName, status: 'unknown' };
}

/**
 * 统计单个变更目录
 * @param {string} changeDir - 变更目录
 * @param {string} changeName - 变更名
 * @returns {Promise<object>}
 */
async function scanChange(changeDir, changeName) {
  const statusInfo = await parseChangeStatus(changeDir, changeName);
  const techDebt = await countTechDebt(changeDir);
  return { name: changeName, status: statusInfo.status, techDebt };
}

/**
 * 输出单个变更的统计行
 * @param {object} data - 变更统计数据
 */
function printChange(data) {
  const { name, status, techDebt } = data;
  const pct = STATUS_PERCENT[status] ?? 0;
  const bar = '█'.repeat(Math.round(pct / 5)).padEnd(20, '░');
  const statusLabel = STATUS_PATTERNS.find((p) => p.key === status);
  const statusText = statusLabel ? `${statusLabel.emoji} ${statusLabel.label}` : '❓ 未知';
  console.log(
    `changes/${name.padEnd(34)} ` +
      `[${bar}] ${String(pct).padStart(3)}%  ` +
      `${statusText}  ` +
      `技术债 ${techDebt}`,
  );
}

/**
 * 主流程
 */
async function main() {
  console.log('📊 变更完成度仪表盘\n');
  console.log('='.repeat(120));

  const subdirs = await safeReadDir(DOCS_DIR);
  const results = [];

  for (const sub of subdirs) {
    const changeDir = join(DOCS_DIR, sub);
    if (!(await isDirectory(changeDir))) continue;
    /* 跳过下划线前缀与点前缀目录 */
    if (sub.startsWith('_') || sub.startsWith('.')) continue;
    results.push(await scanChange(changeDir, sub));
  }

  /* 按完成度排序：未完成的靠前 */
  results.sort((a, b) => (STATUS_PERCENT[a.status] ?? 0) - (STATUS_PERCENT[b.status] ?? 0));

  for (const r of results) {
    printChange(r);
  }

  console.log('='.repeat(120));

  /* 汇总各状态计数 */
  const summary = { done: 0, doing: 0, todo: 0, blocked: 0, unknown: 0 };
  for (const r of results) {
    summary[r.status] = (summary[r.status] || 0) + 1;
  }
  const grandDebt = results.reduce((acc, r) => acc + r.techDebt, 0);
  const grandPct = results.length > 0 ? Math.round((summary.done / results.length) * 100) : 0;

  console.log(
    `\n汇总：变更 ${results.length} 个 | ✅已完成 ${summary.done}（${grandPct}%） | ` +
      `🔄开发中 ${summary.doing} | 📋待开始 ${summary.todo} | ⛔阻塞 ${summary.blocked} | ❓未知 ${summary.unknown} | 技术债 ${grandDebt} 项`,
  );
}

await main();
