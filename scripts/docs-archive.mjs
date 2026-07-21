/**
 * 变更归档自动化脚本（借鉴 Pulse `idea-archive.sh`）
 *
 * Pulse CI 集成：项目专属的归档工具，与 Pulse skill 互补。
 * 底层通过 change-state.mjs 读写 .pulse.yaml 状态，不依赖 Pulse CLI。
 *
 * 归档流程（原子操作）：
 *   1. 校验变更存在 + 读取 .pulse.yaml 状态
 *   2. 校验 phase=done 且 verified=true（归档前置条件）
 *   3. 解析 Spec Delta（调用 docs-delta 的解析逻辑）
 *   4. 将 delta 写入归档快照的 delta.json（供后续同步基线使用）
 *   5. 创建 openspec/archive/{变更名}/v{N}/ 快照目录（N 自增）
 *   6. 复制基线文档 + tasks.md + tech-debt.md + specs/ + delta.json 到快照
 *   7. 更新原变更目录的 .pulse.yaml 的 archived: true
 *   8. 输出归档报告
 *
 * 用法：
 *   pnpm run docs:archive F41-edge-ai-engine-autopilot   # 归档指定变更
 *   pnpm run docs:archive --dry-run F41-...              # 预览不执行
 *   pnpm run docs:archive --all                           # 归档所有可归档变更
 *
 * 退出码：0 成功，1 失败
 */

import { readdir, stat, cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readChangeState, writeChangeState } from './lib/change-state.mjs';

/* 项目根目录 */
const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const CHANGES_DIR = join(ROOT, 'openspec', 'changes');
const ARCHIVE_DIR = join(ROOT, 'openspec', 'archive');
const WORKSPACES_DIR = join(ROOT, 'openspec', 'workspaces');

/* 需要复制到快照的文件清单 */
const SNAPSHOT_FILES = ['proposal.md', 'design.md', 'tasks.md', 'tech-debt.md'];
const SNAPSHOT_DIRS = ['specs'];

/* Delta 解析的源文件（与 docs-delta.mjs 保持一致） */
const DELTA_SOURCES = ['proposal.md', 'tasks.md'];

/**
 * 从 Markdown 文本中解析 Spec Delta 三态（与 docs-delta.mjs 相同的逻辑）
 * @param {string} content - 文件内容
 * @returns {{ added: string[], modified: string[], removed: string[] }}
 */
function parseDeltaFromContent(content) {
  const result = { added: [], modified: [], removed: [] };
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
 * 解析变更目录的 Spec Delta 并返回 JSON 对象
 * @param {string} changeDir - 变更目录路径
 * @param {string} changeName - 变更名
 * @returns {Promise<{ change: string, added: string[], modified: string[], removed: string[] }>}
 */
async function parseChangeDelta(changeDir, changeName) {
  let merged = { added: [], modified: [], removed: [] };

  for (const file of DELTA_SOURCES) {
    const filePath = join(changeDir, file);
    if (!existsSync(filePath)) continue;

    try {
      const content = await readFile(filePath, 'utf8');
      const delta = parseDeltaFromContent(content);
      merged.added.push(...delta.added);
      merged.modified.push(...delta.modified);
      merged.removed.push(...delta.removed);
    } catch {
      /* 读取失败则跳过 */
    }
  }

  /* 去重 */
  merged.added = [...new Set(merged.added)];
  merged.modified = [...new Set(merged.modified)];
  merged.removed = [...new Set(merged.removed)];

  return { change: changeName, ...merged };
}

/* 命令行参数解析 */
const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const ARCHIVE_ALL = args.includes('--all');
const targets = args.filter((a) => !a.startsWith('--'));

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
 * 判断路径是否为目录
 * @param {string} p - 路径
 * @returns {Promise<boolean>}
 */
async function isDirectory(p) {
  const s = await stat(p).catch(() => null);
  return !!s && s.isDirectory();
}

/**
 * 计算下一个版本号（基于已有快照数）
 * @param {string} archiveChangeDir - 归档目录 openspec/archive/{变更名}/
 * @returns {Promise<number>} 下一个版本号（从 1 开始）
 */
async function nextVersion(archiveChangeDir) {
  if (!existsSync(archiveChangeDir)) return 1;
  const entries = await safeReadDir(archiveChangeDir);
  const versions = entries
    .filter((e) => /^v\d+$/.test(e))
    .map((e) => parseInt(e.slice(1), 10));
  return versions.length === 0 ? 1 : Math.max(...versions) + 1;
}

/**
 * 执行单个变更的归档
 * @param {string} changeName - 变更名
 * @returns {Promise<{ok: boolean, version?: number, error?: string}>}
 */
async function archiveChange(changeName) {
  const changeDir = join(CHANGES_DIR, changeName);

  /* 1. 校验变更目录存在 */
  if (!existsSync(changeDir) || !(await isDirectory(changeDir))) {
    return { ok: false, error: `变更目录不存在：changes/${changeName}` };
  }

  /* 2. 读取状态文件 */
  const state = await readChangeState(changeDir);
  if (!state) {
    return { ok: false, error: `缺少 .pulse.yaml，无法判断归档条件` };
  }

  /* 3. 幂等性检查：已归档则跳过 */
  if (state.archived) {
    return { ok: false, error: `已归档（archived: true），跳过` };
  }

  /* 4. 前置条件校验：必须 phase=done 且 verified=true */
  if (state.phase !== 'done') {
    return { ok: false, error: `phase 当前为 "${state.phase}"，归档要求 "done"` };
  }
  if (!state.verified) {
    return { ok: false, error: `verified 当前为 false，归档要求功能验收通过（verified: true）` };
  }

  /* 5. 计算版本号 + 创建快照目录 */
  const archiveChangeBase = join(ARCHIVE_DIR, changeName);
  const version = await nextVersion(archiveChangeBase);
  const snapshotDir = join(archiveChangeBase, `v${version}`);

  if (DRY_RUN) {
    console.log(`  [DRY-RUN] 将创建快照：archive/${changeName}/v${version}/`);
    console.log(`  [DRY-RUN] 将复制文件：${SNAPSHOT_FILES.join(', ')}`);
    /* DRY-RUN 也解析 delta（只读操作） */
    const deltaPreview = await parseChangeDelta(changeDir, changeName);
    const deltaTotal = deltaPreview.added.length + deltaPreview.modified.length + deltaPreview.removed.length;
    console.log(`  [DRY-RUN] 将写入 delta.json（${deltaTotal} 项）`);
    return { ok: true, version };
  }

  /* 6. 创建快照目录 */
  await mkdir(snapshotDir, { recursive: true });

  /* 7. 复制基线文件（不存在的跳过） */
  for (const file of SNAPSHOT_FILES) {
    const src = join(changeDir, file);
    if (existsSync(src)) {
      await cp(src, join(snapshotDir, file));
    }
  }

  /* 8. 复制 specs/ 子目录（若存在） */
  for (const dir of SNAPSHOT_DIRS) {
    const src = join(changeDir, dir);
    if (existsSync(src) && (await isDirectory(src))) {
      await cp(src, join(snapshotDir, dir), { recursive: true });
    }
  }

  /* 9. 解析 Spec Delta 并写入 delta.json（归档时同步 delta 到基线） */
  const delta = await parseChangeDelta(changeDir, changeName);
  const deltaPath = join(snapshotDir, 'delta.json');
  await writeFile(deltaPath, JSON.stringify(delta, null, 2) + '\n', 'utf8');

  const deltaCount = delta.added.length + delta.modified.length + delta.removed.length;

  /* 10. 更新原变更目录的 archived 标记 */
  await writeChangeState(changeDir, { archived: true });

  /* 11. 清理 openspec/workspaces/ 下的变更工作目录（残留清理） */
  const workspaceDir = join(WORKSPACES_DIR, changeName);
  if (existsSync(workspaceDir)) {
    await rm(workspaceDir, { recursive: true, force: true });
    console.log(`  [CLEANUP] 已清理 workspaces/${changeName}`);
  }

  return { ok: true, version, deltaCount };
}

/**
 * 查找所有可归档变更（phase=done 且 verified=true 且 archived=false）
 * @returns {Promise<string[]>} 可归档变更名列表
 */
async function findArchivable() {
  const subdirs = await safeReadDir(CHANGES_DIR);
  const archivable = [];

  for (const sub of subdirs) {
    const changeDir = join(CHANGES_DIR, sub);
    if (!(await isDirectory(changeDir))) continue;
    if (sub.startsWith('_') || sub.startsWith('.')) continue;

    const state = await readChangeState(changeDir);
    if (!state) continue;
    if (state.phase === 'done' && state.verified && !state.archived) {
      archivable.push(sub);
    }
  }

  return archivable;
}

/**
 * 主流程
 */
async function main() {
  console.log('📦 变更归档工具\n');

  /* --list 模式：优先处理，直接输出可归档清单 */
  if (args.includes('--list')) {
    const list = await findArchivable();
    console.log(`可归档变更（${list.length} 个，需满足 phase=done + verified=true + archived=false）：`);
    if (list.length === 0) {
      console.log('  当前无满足归档条件的变更。');
    } else {
      for (const name of list) {
        console.log(`  • ${name}`);
      }
    }
    console.log('');
    return;
  }

  /* 确定归档目标 */
  let archiveTargets = targets;
  if (ARCHIVE_ALL) {
    archiveTargets = await findArchivable();
    if (archiveTargets.length === 0) {
      console.log('ℹ️  没有可归档的变更（需满足 phase=done + verified=true + archived=false）。\n');
      return;
    }
    console.log(`发现 ${archiveTargets.length} 个可归档变更：${archiveTargets.join(', ')}\n`);
  }

  if (archiveTargets.length === 0) {
    console.error('\x1b[31m用法：pnpm run docs:archive <变更名> [--dry-run]');
    console.error('     pnpm run docs:archive --all [--dry-run]');
    console.error('     pnpm run docs:archive --list  （查看可归档变更）\x1b[0m');
    process.exit(1);
  }

  if (DRY_RUN) {
    console.log('\x1b[33m[DRY-RUN 模式] 仅预览，不执行实际归档操作。\x1b[0m\n');
  }

  /* 逐个归档 */
  let successCount = 0;
  let failCount = 0;

  for (const name of archiveTargets) {
    console.log(`处理：changes/${name}`);
    const result = await archiveChange(name);

    if (result.ok) {
      successCount += 1;
      console.log(`  \x1b[32m✅ 归档成功 → archive/${name}/v${result.version}/\x1b[0m\n`);
    } else {
      failCount += 1;
      console.log(`  \x1b[31m❌ 归档失败：${result.error}\x1b[0m\n`);
    }
  }

  /* 汇总 */
  console.log('━'.repeat(60));
  console.log(`归档结果：成功 ${successCount}，失败 ${failCount}`);

  if (failCount > 0 && !DRY_RUN) {
    process.exit(1);
  }
}

await main();

