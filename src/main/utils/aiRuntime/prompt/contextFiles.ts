/**
 * contextFiles — 上下文文件能力等价层：scope 去重键、depth 排序与段落包含去重。
 *
 * 去重语义：user 级全局唯一一份；project 级每目录深度一份（配置子目录内文件
 * 与其祖先同级，负深度钳制为 0）；additive 旁挂条目不参与同 scope 竞争。
 * 段落去重语义：按空行分段（代码围栏内不切分），被更权威文件按连续子序列
 * 包含的副本剔除——逐字包含判定，转述或穿插不剔除。
 */
import * as path from 'node:path';
import type { SourceMeta } from './ruleTypes';

/** 上下文文件条目（为代理提供持久指引的系统指令文件） */
export interface ContextFile {
  /** 文件绝对路径 */
  path: string;
  /** 文件内容 */
  content: string;
  /** 来源层级 */
  level: 'user' | 'project';
  /** 与 cwd 的目录距离（0 = cwd 内，1 = 父级，依此递增；仅 project 级） */
  depth?: number;
  /**
   * 用户配置的附加文件名。不参与 one-per-depth scope 竞争，
   * AGENTS.local.md 与 AGENTS.md 并存而非互斥。
   */
  additive?: boolean;
  /** 来源元数据 */
  _source: SourceMeta;
}

/**
 * 计算上下文文件的 scope 去重键。
 * user 级 → "user"（全局一份）；project 级 → "project:<max(0, depth)>"；
 * additive 条目键携带解析后的绝对路径（两个附加文件可同深度并存，互不遮蔽）。
 * @param file 上下文文件条目
 */
export function contextFileScopeKey(file: Pick<ContextFile, 'path' | 'level' | 'depth' | 'additive'>): string {
  const scope = file.level === 'user' ? 'user' : `project:${Math.max(0, file.depth ?? 0)}`;
  return file.additive ? `${scope}:additive:${path.resolve(file.path)}` : scope;
}

/**
 * 同 scope 遮蔽去重：同一去重键仅保留首个条目（调用方按 provider 优先级
 * 序传入），additive 条目不占用 scope 槽位永不竞争。
 * @param files 上下文文件条目（已按优先级排序）
 */
export function dedupeContextFilesByScope<T extends ContextFile>(files: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const file of files) {
    const key = contextFileScopeKey(file);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(file);
  }
  return out;
}

/**
 * depth 降序排序（离 cwd 越远越靠前、越近越靠后更醒目）；缺省深度视作最远；
 * 稳定排序保持等深条目的调用方原序。
 * @param files 上下文文件条目
 */
export function sortContextFilesByDepth<T extends { depth?: number }>(files: readonly T[]): T[] {
  return [...files].sort((a, b) => {
    const depthA = a.depth ?? -1;
    const depthB = b.depth ?? -1;
    return depthB - depthA;
  });
}

/** 规范化参与包含判定的文本（首尾去空白） */
function normalizeComparable(content: string | null | undefined): string {
  return (content ?? '').trim();
}

/**
 * 按空行段落边界切分文本（代码围栏内不切分）：
 * 出现在他文件代码围栏示例内的同文段落是示例而非指令，不参与包含判定。
 * @param content 原始文本（可空）
 */
export function splitComparablePromptBlocks(content: string | null | undefined): string[] {
  const normalized = normalizeComparable(content);
  if (!normalized) return [];
  const blocks: string[] = [];
  let current: string[] = [];
  let inFence = false;
  for (const line of normalized.split('\n')) {
    // info 围栏开关行（``` 或 ~~~ 开头）翻转围栏态
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      current.push(line);
      continue;
    }
    if (!inFence && line.trim() === '' && current.length > 0 && current[current.length - 1].trim() !== '') {
      const block = current.join('\n').trim();
      if (block.length > 0) blocks.push(block);
      current = [];
      continue;
    }
    current.push(line);
  }
  const tail = current.join('\n').trim();
  if (tail.length > 0) blocks.push(tail);
  return blocks;
}

/**
 * 判定 ruleBlocks 是否为 sourceBlocks 的连续子序列。
 * 两边输入必须已经过规范切分（splitComparablePromptBlocks）。
 */
function promptBlocksContain(sourceBlocks: string[], ruleBlocks: string[]): boolean {
  if (sourceBlocks.length === 0 || ruleBlocks.length === 0 || ruleBlocks.length > sourceBlocks.length) {
    return false;
  }
  for (let start = 0; start <= sourceBlocks.length - ruleBlocks.length; start += 1) {
    if (ruleBlocks.every((block, offset) => sourceBlocks[start + offset] === block)) return true;
  }
  return false;
}

/** 单源文本是否包含规则正文（先切分再连续子序列判定） */
function promptSourceContainsRule(source: string | null | undefined, ruleContent: string): boolean {
  return promptBlocksContain(splitComparablePromptBlocks(source), splitComparablePromptBlocks(ruleContent));
}

/**
 * 上下文文件段落包含去重：按 depth 降序排序后，凡其规范段落序列被任一
 * 更权威（depth 更小、排序更靠后）文件的段落序列按连续子序列包含者剔除。
 * 输入顺序不反映权威性时（多工作区根拼接）由内部排序兜底。
 * @param contextFiles 上下文文件条目
 */
export function dedupeContainedContextFiles<T extends { path: string; content: string; depth?: number }>(
  contextFiles: readonly T[],
): T[] {
  // info depth 降序：远（欠权威）在前，近（更权威）在后；等深保持原序
  const sorted = [...contextFiles].sort((a, b) => {
    const depthA = a.depth ?? Number.POSITIVE_INFINITY;
    const depthB = b.depth ?? Number.POSITIVE_INFINITY;
    return depthB - depthA;
  });
  const blocks = sorted.map((file) => splitComparablePromptBlocks(file.content));
  return sorted.filter(
    (_file, index) =>
      !blocks.some(
        (candidateBlocks, candidateIndex) =>
          candidateIndex > index && promptBlocksContain(candidateBlocks, blocks[index]),
      ),
  );
}

/** 恒注入规则最小面（正文 + 名称 + 路径） */
export interface AlwaysApplyRule {
  /** 规则名 */
  name: string;
  /** 规则正文 */
  content: string;
  /** 规则文件路径 */
  path: string;
}

/**
 * 恒注入规则去重：正文被任一外部注入源包含的规则剔除，
 * 防止 always-apply 规则全文与上下文文件/SYSTEM 覆盖段重复注入。
 * @param alwaysApplyRules 恒注入规则列表（可空）
 * @param promptSources 已注入的外部源文本列表
 */
export function dedupeAlwaysApplyRules(
  alwaysApplyRules: AlwaysApplyRule[] | undefined,
  promptSources: Array<string | null | undefined>,
): AlwaysApplyRule[] {
  if (!alwaysApplyRules || alwaysApplyRules.length === 0) return [];
  return alwaysApplyRules.filter((rule) => !promptSources.some((source) => promptSourceContainsRule(source, rule.content)));
}

/**
 * 注入源去重：source 正文被 otherSources 任一包含时返回空串（整源剔除）。
 * @param source 待判定源文本
 * @param otherSources 其他注入源文本列表
 */
export function dedupePromptSource(source: string | null | undefined, otherSources: Array<string | null | undefined>): string {
  const resolvedSource = normalizeComparable(source);
  if (!resolvedSource) return '';
  return otherSources.some((otherSource) => promptSourceContainsRule(otherSource, resolvedSource)) ? '' : resolvedSource;
}
