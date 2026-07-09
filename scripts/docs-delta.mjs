/**
 * Spec Delta 机器可读解析脚本（吸收 OpenSpec spec delta 机制）
 *
 * Pulse CI 集成：项目专属的 delta 解析工具，供归档同步和 PR 评审使用，
 * 不直接依赖 Pulse 引擎，但输出被 docs:archive 归档流程消费。
 *
 * 从变更目录的 proposal.md 和 tasks.md 中解析 ADDED/MODIFIED/REMOVED 三态增量，
 * 输出为结构化 JSON 或人可读格式，供归档同步、PR 评审和自动化脚本调用。
 *
 * 解析规则：
 *   查找以 `**Spec Delta` 或 `### Spec Delta` 或 `## Spec Delta` 开头的段落，
 *   从中提取 ADDED/MODIFIED/REMOVED 条目。
 *   每个条目以 `- ` 开头的行为单位，支持 `- **ADDED**: xxx` 和 `- ADDED: xxx` 格式。
 *
 * 用法：
 *   pnpm run docs:delta <变更名>           # 人可读输出
 *   pnpm run docs:delta <变更名> --json    # 纯 JSON 输出（供脚本调用）
 *   pnpm run docs:delta --all              # 所有变更的 delta 汇总
 *   pnpm run docs:delta --all --json       # 所有变更 delta 的 JSON 汇总
 *
 * 退出码：0 成功，1 失败
 */

import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/* 项目根目录 */
const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const CHANGES_DIR = join(ROOT, 'openspec', 'changes');

/* 需要扫描的文件（按优先级） */
const DELTA_SOURCES = ['proposal.md', 'tasks.md'];

/* 命令行参数解析 */
const args = process.argv.slice(2);
const JSON_MODE = args.includes('--json');
const ALL_MODE = args.includes('--all');
const targets = args.filter((a) => !a.startsWith('--'));

/* 三态关键词 */
const DELTA_TYPES = ['ADDED', 'MODIFIED', 'REMOVED'];

/**
 * 安全读取目录
 * @param {string} dir - 目录路径
 * @returns {Promise<string[]>} 子项名称数组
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
 * 从 Markdown 文本中解析 Spec Delta 三态
 * @param {string} content - 文件内容
 * @returns {{ added: string[], modified: string[], removed: string[] }}
 */
function parseDeltaFromContent(content) {
  const result = { added: [], modified: [], removed: [] };

  /* 正则匹配 ADDED/MODIFIED/REMOVED 条目
     支持格式：
       - **ADDED**: xxx
       - ADDED: xxx
       - **ADDED**：xxx（中文冒号）
       * ADDED: xxx
  */
  const regex = /^[\s]*[-*]\s+\*{0,2}(ADDED|MODIFIED|REMOVED)\*{0,2}\s*[:：]\s*(.+)$/gm;

  let match;
  while ((match = regex.exec(content)) !== null) {
    const type = match[1].toLowerCase();
    const text = match[2].trim();

    /* 跳过占位符 */
    if (!text || text === '无' || text === '<无>' || text === 'N/A') continue;

    const key = type === 'added' ? 'added' : type === 'modified' ? 'modified' : 'removed';
    result[key].push(text);
  }

  return result;
}

/**
 * 从变更目录解析 Spec Delta
 * @param {string} changeName - 变更名
 * @returns {Promise<{ change: string, source: string, added: string[], modified: string[], removed: string[] } | null>}
 */
async function parseChangeDelta(changeName) {
  const changeDir = join(CHANGES_DIR, changeName);
  if (!existsSync(changeDir)) return null;

  /* 合并所有源文件的 delta（去重） */
  let merged = { added: [], modified: [], removed: [] };
  let sourceFile = '';

  for (const file of DELTA_SOURCES) {
    const filePath = join(changeDir, file);
    if (!existsSync(filePath)) continue;

    try {
      const content = await readFile(filePath, 'utf8');
      const delta = parseDeltaFromContent(content);

      /* 合并（保留首次出现的源文件名） */
      if (sourceFile === '' && (delta.added.length || delta.modified.length || delta.removed.length)) {
        sourceFile = file;
      }
      merged.added.push(...delta.added);
      merged.modified.push(...delta.modified);
      merged.removed.push(...delta.removed);
    } catch {
      /* 读取失败则跳过该文件 */
    }
  }

  /* 去重 */
  merged.added = [...new Set(merged.added)];
  merged.modified = [...new Set(merged.modified)];
  merged.removed = [...new Set(merged.removed)];

  return {
    change: changeName,
    source: sourceFile || DELTA_SOURCES[0],
    ...merged,
  };
}

/**
 * 输出人可读格式的 delta
 * @param {{ change: string, source: string, added: string[], modified: string[], removed: string[] }} delta
 */
function printHumanReadable(delta) {
  console.log(`\n📦 Spec Delta — ${delta.change}`);
  console.log(`   来源：${delta.source}\n`);

  const sections = [
    { label: 'ADDED（新增）', items: delta.added, color: '\x1b[32m' },
    { label: 'MODIFIED（修改）', items: delta.modified, color: '\x1b[33m' },
    { label: 'REMOVED（移除）', items: delta.removed, color: '\x1b[31m' },
  ];

  for (const sec of sections) {
    if (sec.items.length === 0) {
      console.log(`  ${sec.color}${sec.label}：\x1b[0m 无`);
    } else {
      console.log(`  ${sec.color}${sec.label}：\x1b[0m`);
      for (const item of sec.items) {
        console.log(`    • ${item}`);
      }
    }
  }

  const total = delta.added.length + delta.modified.length + delta.removed.length;
  console.log(`\n   合计：${total} 项（新增 ${delta.added.length} / 修改 ${delta.modified.length} / 移除 ${delta.removed.length}）\n`);
}

/**
 * 主流程
 */
async function main() {
  /* --all 模式 */
  if (ALL_MODE) {
    const subdirs = await safeReadDir(CHANGES_DIR);
    const changes = subdirs.filter((s) => !s.startsWith('.') && !s.startsWith('_'));
    const allDeltas = [];

    for (const name of changes) {
      const delta = await parseChangeDelta(name);
      if (delta) allDeltas.push(delta);
    }

    if (JSON_MODE) {
      /* JSON 汇总输出 */
      const summary = {
        total: allDeltas.length,
        changes: allDeltas,
        summary: {
          added: allDeltas.reduce((s, d) => s + d.added.length, 0),
          modified: allDeltas.reduce((s, d) => s + d.modified.length, 0),
          removed: allDeltas.reduce((s, d) => s + d.removed.length, 0),
        },
      };
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log('📋 全部变更 Spec Delta 汇总\n');
      console.log('━'.repeat(60));
      for (const delta of allDeltas) {
        printHumanReadable(delta);
        console.log('─'.repeat(60));
      }
      const ta = allDeltas.reduce((s, d) => s + d.added.length, 0);
      const tm = allDeltas.reduce((s, d) => s + d.modified.length, 0);
      const tr = allDeltas.reduce((s, d) => s + d.removed.length, 0);
      console.log(`\n总计：${allDeltas.length} 个变更，${ta + tm + tr} 项 delta\n`);
    }
    return;
  }

  /* 单变更模式 */
  if (targets.length === 0) {
    console.error('\x1b[31m用法：pnpm run docs:delta <变更名> [--json]');
    console.error('     pnpm run docs:delta --all [--json]\x1b[0m');
    process.exit(1);
  }

  const delta = await parseChangeDelta(targets[0]);
  if (!delta) {
    console.error(`\x1b[31m变更目录不存在：changes/${targets[0]}\x1b[0m`);
    process.exit(1);
  }

  if (JSON_MODE) {
    console.log(JSON.stringify(delta, null, 2));
  } else {
    printHumanReadable(delta);
  }
}

await main();
