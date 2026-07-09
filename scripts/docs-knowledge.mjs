/**
 * 知识沉淀导出脚本（借鉴 Pulse `pulse knowledge`）
 *
 * Pulse CI 集成：与 `pulse knowledge` 互补。`pulse knowledge` 输出到 Obsidian vault，
 * 本脚本输出到项目内 `openspec/_knowledge/`，两者数据源相同但目标不同。
 *
 * 从已归档变更中提取决策记录与经验教训，汇总到 `openspec/_knowledge/` 知识库：
 *   - index.md：全局索引（按变更时间倒序）
 *   - {变更名}.md：单条知识条目（提取决策、回顾、技术债）
 *
 * 数据来源：
 *   - openspec/archive/{变更名}/v{N}/ 下的 proposal/design/tasks/tech-debt
 *   - 提取规则：技术选型决策段 + 变更回顾段 + 已关闭技术债 + 验收记录
 *
 * 用法：
 *   pnpm run docs:knowledge            # 全量重建知识库
 *   pnpm run docs:knowledge --dry-run  # 预览提取内容不写盘
 *
 * 退出码：0 成功，1 失败
 */

import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/* 项目根目录 */
const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const ARCHIVE_DIR = join(ROOT, 'openspec', 'archive');
const KNOWLEDGE_DIR = join(ROOT, 'openspec', '_knowledge');

/* 命令行参数解析 */
const DRY_RUN = process.argv.includes('--dry-run');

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
 * 安全读取文件
 * @param {string} filePath - 文件路径
 * @returns {Promise<string>} 文件内容（失败返回空串）
 */
async function safeReadFile(filePath) {
  if (!existsSync(filePath)) return '';
  try {
    return await readFile(filePath, 'utf8');
  } catch {
    return '';
  }
}

/**
 * 提取 markdown 中的指定段落（按标题匹配）
 * @param {string} content - markdown 内容
 * @param {RegExp} headingPattern - 标题匹配正则
 * @returns {string} 提取的段落（含标题），未匹配返回空串
 */
function extractSection(content, headingPattern) {
  const lines = content.split('\n');
  let inSection = false;
  let headingLevel = 0;
  const collected = [];

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const title = headingMatch[2];

      if (inSection && level <= headingLevel) {
        /* 遇到同级或更高级标题，结束 */
        break;
      }

      if (headingPattern.test(title)) {
        inSection = true;
        headingLevel = level;
        collected.push(line);
        continue;
      }

      if (inSection && level > headingLevel) {
        /* 子标题，保留 */
        collected.push(line);
        continue;
      }
    } else if (inSection) {
      collected.push(line);
    }
  }

  return collected.join('\n').trim();
}

/**
 * 从归档快照中提取知识内容
 * @param {string} snapshotDir - 快照目录路径
 * @returns {Promise<{decisions: string, retrospective: string, techDebts: string, proposalSummary: string}>}
 */
async function extractKnowledge(snapshotDir) {
  /* 1. 提取技术选型决策（来自 design.md） */
  const designContent = await safeReadFile(join(snapshotDir, 'design.md'));
  const decisions = [
    extractSection(designContent, /技术选型|选型决策|决策记录|技术方案/),
    extractSection(designContent, /ADR|Architecture Decision/),
  ].filter(Boolean).join('\n\n');

  /* 2. 提取变更回顾（来自 tasks.md） */
  const tasksContent = await safeReadFile(join(snapshotDir, 'tasks.md'));
  const retrospective = extractSection(tasksContent, /回顾|总结|经验|教训|改进/);

  /* 3. 提取技术债（来自 tech-debt.md，仅已关闭/已处理） */
  const debtContent = await safeReadFile(join(snapshotDir, 'tech-debt.md'));
  let techDebts = '';
  if (debtContent) {
    /* 提取已关闭的技术债条目 */
    const lines = debtContent.split('\n');
    const closedLines = lines.filter((l) => /✅|已处理|已关闭|已完成/i.test(l));
    if (closedLines.length > 0) {
      techDebts = '### 已处理的技术债\n\n' + closedLines.join('\n');
    }
  }

  /* 4. 提取提案摘要（proposal.md 的第一段非标题内容） */
  const proposalContent = await safeReadFile(join(snapshotDir, 'proposal.md'));
  const proposalSummary = extractProposalSummary(proposalContent);

  return { decisions, retrospective, techDebts, proposalSummary };
}

/**
 * 提取 proposal.md 摘要（首段 + 验收标准）
 * @param {string} content - proposal.md 内容
 * @returns {string} 摘要文本
 */
function extractProposalSummary(content) {
  if (!content) return '';

  const lines = content.split('\n');
  const summary = [];

  /* 提取第一段非空非标题内容（最多 3 行） */
  let firstParaCount = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#')) continue;
    if (trimmed.startsWith('|') || trimmed.startsWith('-')) continue;
    summary.push(trimmed);
    firstParaCount += 1;
    if (firstParaCount >= 3) break;
  }

  /* 提取验收标准段 */
  const acSection = extractSection(content, /验收标准|Acceptance Criteria|AC/);
  if (acSection) {
    summary.push('\n---\n**验收标准：**\n');
    summary.push(acSection);
  }

  return summary.join('\n').trim();
}

/**
 * 生成单条知识条目 markdown
 * @param {string} changeName - 变更名
 * @param {string} version - 版本号
 * @param {object} knowledge - 提取的知识内容
 * @returns {string} 完整的 markdown 文本
 */
function buildKnowledgeEntry(changeName, version, knowledge) {
  const today = new Date().toISOString().slice(0, 10);
  const sections = [`# ${changeName}（v${version}）\n`];
  sections.push(`> 归档版本：v${version}  |  提取日期：${today}\n`);

  if (knowledge.proposalSummary) {
    sections.push('## 需求摘要\n');
    sections.push(knowledge.proposalSummary + '\n');
  }

  if (knowledge.decisions) {
    sections.push('## 技术决策\n');
    sections.push(knowledge.decisions + '\n');
  }

  if (knowledge.retrospective) {
    sections.push('## 经验回顾\n');
    sections.push(knowledge.retrospective + '\n');
  }

  if (knowledge.techDebts) {
    sections.push('## 技术债处理记录\n');
    sections.push(knowledge.techDebts + '\n');
  }

  /* 无任何可提取内容时标记 */
  const hasAny = knowledge.proposalSummary || knowledge.decisions || knowledge.retrospective || knowledge.techDebts;
  if (!hasAny) {
    sections.push('> ⚠️ 该变更无可提取的结构化知识内容（建议补充 design.md 的决策段或 tasks.md 的回顾段）。\n');
  }

  return sections.join('\n');
}

/**
 * 扫描所有已归档变更
 * @returns {Promise<Array<{name: string, version: number, snapshotDir: string}>>}
 */
async function scanArchived() {
  const changeDirs = await safeReadDir(ARCHIVE_DIR);
  const archived = [];

  for (const changeName of changeDirs) {
    const changeArchiveBase = join(ARCHIVE_DIR, changeName);
    const versionDirs = await safeReadDir(changeArchiveBase);

    /* 取最新版本（vN 最大） */
    const versions = versionDirs
      .filter((e) => /^v\d+$/.test(e))
      .map((e) => ({ dir: e, num: parseInt(e.slice(1), 10) }))
      .sort((a, b) => b.num - a.num);

    if (versions.length === 0) continue;

    archived.push({
      name: changeName,
      version: versions[0].num,
      snapshotDir: join(changeArchiveBase, versions[0].dir),
    });
  }

  return archived;
}

/**
 * 主流程
 */
async function main() {
  console.log('📚 知识沉淀导出工具\n');

  const archivedList = await scanArchived();

  if (archivedList.length === 0) {
    console.log('ℹ️  没有已归档变更，无需导出。');
    console.log('   归档请使用：pnpm run docs:archive <变更名>\n');
    return;
  }

  console.log(`发现 ${archivedList.length} 个已归档变更：`);
  for (const a of archivedList) {
    console.log(`  • ${a.name}（v${a.version}）`);
  }
  console.log('');

  if (DRY_RUN) {
    console.log('\x1b[33m[DRY-RUN 模式] 仅预览提取内容，不写盘。\x1b[0m\n');
  }

  /* 逐个提取并写入 */
  const indexEntries = [];

  for (const item of archivedList) {
    const knowledge = await extractKnowledge(item.snapshotDir);
    const entry = buildKnowledgeEntry(item.name, item.version, knowledge);
    const entryPath = join(KNOWLEDGE_DIR, `${item.name}.md`);

    if (DRY_RUN) {
      console.log(`\n${'─'.repeat(60)}`);
      console.log(`将写入：_knowledge/${item.name}.md`);
      console.log(`${'─'.repeat(60)}`);
      console.log(entry.split('\n').slice(0, 15).join('\n') + (entry.split('\n').length > 15 ? '\n...' : ''));
    } else {
      if (!existsSync(KNOWLEDGE_DIR)) {
        await mkdir(KNOWLEDGE_DIR, { recursive: true });
      }
      await writeFile(entryPath, entry + '\n', 'utf8');
      console.log(`  \x1b[32m✅ 已导出\x1b[0m _knowledge/${item.name}.md`);
    }

    indexEntries.push({ name: item.name, version: item.version, hasContent: entry.length > 200 });
  }

  /* 生成全局索引 */
  const indexLines = [
    '# 知识库索引',
    '',
    `> 自动生成于 ${new Date().toISOString().slice(0, 10)}，由 \`pnpm run docs:knowledge\` 维护。`,
    '> 来源：openspec/archive/ 下已归档变更的决策、回顾、技术债提取。',
    '',
    '## 已归档变更',
    '',
    '| 变更 | 最新版本 | 知识条目 |',
    '|------|----------|----------|',
  ];

  for (const e of indexEntries) {
    const status = e.hasContent ? '✅' : '⚠️';
    indexLines.push(`| ${e.name} | v${e.version} | [${status} 查看](./${e.name}.md) |`);
  }

  indexLines.push('');
  indexLines.push('## 如何补充知识');
  indexLines.push('');
  indexLines.push('- 技术决策：在变更的 `design.md` 中增加「技术选型决策」或「ADR」段落');
  indexLines.push('- 经验回顾：在变更的 `tasks.md` 中增加「变更回顾」段落');
  indexLines.push('- 技术债：使用 `tech-debt.md` 记录，处理后标记 ✅');
  indexLines.push('- 重新导出：`pnpm run docs:knowledge`');
  indexLines.push('');

  const indexPath = join(KNOWLEDGE_DIR, 'index.md');
  if (!DRY_RUN) {
    if (!existsSync(KNOWLEDGE_DIR)) {
      await mkdir(KNOWLEDGE_DIR, { recursive: true });
    }
    await writeFile(indexPath, indexLines.join('\n'), 'utf8');
    console.log(`\n  \x1b[32m✅ 已更新\x1b[0m _knowledge/index.md`);
  } else {
    console.log(`\n${'─'.repeat(60)}`);
    console.log(`将写入：_knowledge/index.md（${indexEntries.length} 条索引）`);
  }

  console.log(`\n━`.repeat(60));
  console.log(`导出完成：${indexEntries.length} 条知识条目\n`);
}

await main();

