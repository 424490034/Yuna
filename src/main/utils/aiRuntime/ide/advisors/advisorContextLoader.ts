/**
 * advisorContextLoader — 审查员项目上下文加载（IO 层）。
 *
 * 读取工作区根规则文件与 `.yuna/rules` 下的 Markdown 规则，
 * 供审查员系统提示注入项目判据；缺失文件静默跳过。
 */

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

import type { AdvisorContextFile } from './advisorContextCore';
import { readMemoryEntrypoint } from '../memory/memdir';

/** 根级上下文文件候选（相对工作区根） */
const ROOT_CONTEXT_FILES = ['AGENTS.md', 'CLAUDE.md', '.yuna/AGENTS.md'];

/** 规则目录（相对工作区根） */
const RULES_DIR = '.yuna/rules';

/** 最多读取的规则文件数 */
const MAX_RULE_FILES = 40;

/** 规则目录最大递归深度 */
const MAX_RULE_DEPTH = 2;

/** 相对路径统一为正斜杠 */
function toLabel(root: string, filePath: string): string {
  return path.relative(root, filePath).split(path.sep).join('/');
}

/** 读取文件，失败返回空串 */
async function readIfExists(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, 'utf8');
  } catch {
    return '';
  }
}

/** 递归收集规则目录下的 Markdown 文件（跳过隐藏目录与非 md） */
async function collectRuleFiles(dir: string, depth: number): Promise<string[]> {
  if (depth > MAX_RULE_DEPTH) {
    return [];
  }
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectRuleFiles(fullPath, depth + 1)));
      continue;
    }
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * 加载审查员项目上下文文件：根级规则 + `.yuna/rules` Markdown。
 * @param workspaceRoot 工作区根目录
 */
export async function loadAdvisorContextFiles(workspaceRoot: string): Promise<AdvisorContextFile[]> {
  const root = path.resolve(workspaceRoot);
  const out: AdvisorContextFile[] = [];
  for (const relative of ROOT_CONTEXT_FILES) {
    const filePath = path.join(root, relative);
    const content = await readIfExists(filePath);
    if (content.trim()) {
      out.push({ path: relative, content });
    }
  }
  const ruleFiles = (await collectRuleFiles(path.join(root, RULES_DIR), 0))
    .sort((left, right) => left.localeCompare(right))
    .slice(0, MAX_RULE_FILES);
  for (const filePath of ruleFiles) {
    const content = await readIfExists(filePath);
    if (content.trim()) {
      out.push({ path: toLabel(root, filePath), content });
    }
  }
  return out;
}

/**
 * 加载审查员记忆摘要（`.yuna/memory/MEMORY.md` 入口索引）。
 * 缺失、空工作区根或读取失败均返回空串（可选注入，不阻断审阅）。
 * @param workspaceRoot 工作区根目录
 */
export async function loadAdvisorMemorySummary(workspaceRoot: string): Promise<string> {
  if (!workspaceRoot.trim()) {
    return '';
  }
  try {
    const entrypoint = await readMemoryEntrypoint(path.resolve(workspaceRoot));
    return (entrypoint ?? '').trim();
  } catch {
    return '';
  }
}
