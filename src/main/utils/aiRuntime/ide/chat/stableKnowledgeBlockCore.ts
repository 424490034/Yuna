/**
 * stableKnowledgeBlockCore — 冻结块构建与会话级冻结缓存（AF2/AF3/AF4 内核侧）。
 *
 * 口径：
 * - 渲染为 <stable_knowledge> 包裹的稳定块；种子 volatile 元数据（播种/刷新时间戳）永不入块，
 *   同一种子集合渲染字节恒等；
 * - 会话级冻结：块在会话首取时冻结，会话生命周期内不重写；后台刷新产物写入 pending 区
 *   标记「下一会话生效」，由新会话首取消费；
 * - 后台刷新调度：巩固完成事件触发（失败静默、不阻塞调用方轮次）；
 * - 启用判定缺省关闭：关闭时 acquire/refresh/桥接全部空操作，行为与未接入前一致。
 */

import {
  ensureStableKnowledgeSeeds,
  loadStableKnowledgeSeeds,
  refreshStableKnowledgeSeeds,
  resolveStableKnowledgeEnabled,
  type StableKnowledgeSeed,
} from './stableKnowledgeSeedCore';
import { registerConsolidationCompletionListener } from '../memory/memoryConsolidationAdapter';

/** 冻结块渲染预算（字符） */
export const STABLE_KNOWLEDGE_BLOCK_BUDGET_CHARS = 12000;

/** 冻结块包裹标签（开） */
export const STABLE_KNOWLEDGE_BLOCK_TAG_OPEN = '<stable_knowledge>';

/** 冻结块包裹标签（闭） */
export const STABLE_KNOWLEDGE_BLOCK_TAG_CLOSE = '</stable_knowledge>';

/** 渲染截断标记（超预算提示，供模型感知快照不完整） */
const TRUNCATION_MARKER = '…[稳定知识块已按渲染预算截断]';

/** 单条种子最小渲染预算（字符） */
const PER_SEED_MIN_CHARS = 120;

/** 最小内容保留空间（低于该预算直接拒绝渲染） */
const MIN_CONTENT_ROOM_CHARS = 64;

/** 冻结会话上限（超出淘汰最早会话，防长驻进程缓存膨胀） */
const MAX_FROZEN_SESSIONS = 8;

/** 会话冻结块映射（键：root::sessionKey；空串表示已冻结的空块） */
const frozenBlocksBySession = new Map<string, string>();

/** 后台刷新产物映射（键：root；存在即「下一会话生效」pending） */
const pendingBlocksByRoot = new Map<string, string>();

/** 按码元序比较种子 id（跨环境字节稳定，不依赖 locale） */
function compareById(left: StableKnowledgeSeed, right: StableKnowledgeSeed): number {
  if (left.id < right.id) {
    return -1;
  }
  if (left.id > right.id) {
    return 1;
  }
  return 0;
}

/** 截断文本并附省略号 */
function truncateWithEllipsis(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  if (maxChars <= 1) {
    return '…';
  }
  return `${text.slice(0, maxChars - 1)}…`;
}

/** 分节分隔符（预算预扣与最终拼接共用同一常量） */
const SECTION_SEPARATOR = '\n\n';

/** 单条种子的段头文本（标题行，不含换行） */
function seedHeaderOf(seed: StableKnowledgeSeed): string {
  return `# ${seed.name.trim() || seed.id}`;
}

/** 单条种子的固定段头开销（标题 + 可选说明行 + 换行） */
function seedHeaderCost(seed: StableKnowledgeSeed): number {
  const description = seed.description?.trim();
  return seedHeaderOf(seed).length + 1 + (description ? description.length + 1 : 0);
}

/** 渲染单条种子的块内分节（标题 + 说明行 + 正文，正文按 bodyBudget 截断） */
function renderSeedSection(
  seed: StableKnowledgeSeed,
  bodyBudget: number,
): { section: string; truncated: boolean } {
  const header = seedHeaderOf(seed);
  const description = seed.description?.trim();
  const body = truncateWithEllipsis(seed.content.trim(), Math.max(1, bodyBudget));
  return {
    section: description ? `${header}\n${description}\n${body}` : `${header}\n${body}`,
    truncated: body.length < seed.content.trim().length,
  };
}

/** 渲染冻结块（同一种子集合输出字节恒等；volatile 元数据不入块；超预算截断并附标记） */
export function renderStableKnowledgeBlock(
  seeds: readonly StableKnowledgeSeed[],
  budgetChars: number = STABLE_KNOWLEDGE_BLOCK_BUDGET_CHARS,
): string {
  const usable = seeds.filter((seed) => seed.content.trim().length > 0).sort(compareById);
  if (usable.length === 0) {
    return '';
  }
  // info 包裹开销 = 开标签 + 换行 + 闭标签 + 换行
  const wrapperOverhead = STABLE_KNOWLEDGE_BLOCK_TAG_OPEN.length + STABLE_KNOWLEDGE_BLOCK_TAG_CLOSE.length + 2;
  if (budgetChars < wrapperOverhead + MIN_CONTENT_ROOM_CHARS) {
    return '';
  }
  // info 内容区预算预扣截断标记、包裹换行、段头与分节分隔，保证截断态也不超总预算
  const innerBudget = Math.max(0, budgetChars - wrapperOverhead - TRUNCATION_MARKER.length - 2);
  const headerCost = usable.reduce((sum, seed) => sum + seedHeaderCost(seed), 0);
  const separatorCost = SECTION_SEPARATOR.length * Math.max(0, usable.length - 1);
  const variableBudget = Math.max(0, innerBudget - headerCost - separatorCost);
  const perSeedBodyBudget = Math.max(PER_SEED_MIN_CHARS, Math.floor(variableBudget / usable.length));
  const sections: string[] = [];
  let consumed = 0;
  let truncated = false;
  for (const seed of usable) {
    const rendered = renderSeedSection(seed, perSeedBodyBudget);
    if (rendered.truncated) {
      truncated = true;
    }
    const sectionCost = rendered.section.length + (sections.length > 0 ? SECTION_SEPARATOR.length : 0);
    if (consumed + sectionCost > innerBudget && sections.length > 0) {
      truncated = true;
      break;
    }
    sections.push(rendered.section);
    consumed += sectionCost;
  }
  const tail = truncated ? `${SECTION_SEPARATOR}${TRUNCATION_MARKER}` : '';
  let assembled = `${STABLE_KNOWLEDGE_BLOCK_TAG_OPEN}\n${sections.join(SECTION_SEPARATOR)}${tail}\n${STABLE_KNOWLEDGE_BLOCK_TAG_CLOSE}`;
  // info 最终硬顶：小预算下逐条预算仍可能超限，保包裹完整截断正文区
  if (assembled.length > budgetChars) {
    const room = Math.max(0, budgetChars - wrapperOverhead - TRUNCATION_MARKER.length - 2);
    const body = sections.join(SECTION_SEPARATOR).slice(0, room).trimEnd();
    assembled = `${STABLE_KNOWLEDGE_BLOCK_TAG_OPEN}\n${body}\n${TRUNCATION_MARKER}\n${STABLE_KNOWLEDGE_BLOCK_TAG_CLOSE}`;
  }
  return assembled;
}

/** 会话冻结缓存键 */
function sessionCacheKey(root: string, sessionKey: string): string {
  return `${root}::${sessionKey}`;
}

/** 冻结会话块并按上限淘汰最早条目 */
function freezeStableKnowledgeBlock(key: string, block: string): void {
  if (!frozenBlocksBySession.has(key) && frozenBlocksBySession.size >= MAX_FROZEN_SESSIONS) {
    const oldest = frozenBlocksBySession.keys().next();
    if (oldest.done !== true) {
      frozenBlocksBySession.delete(oldest.value);
    }
  }
  frozenBlocksBySession.set(key, block);
}

/** 由工作区根构建当前稳定块（首取即幂等播种 → 读注册表 → 渲染） */
async function buildStableKnowledgeBlockFromRoot(root: string, enabled?: boolean): Promise<string> {
  await ensureStableKnowledgeSeeds(root, { enabled });
  const seeds = await loadStableKnowledgeSeeds(root);
  return renderStableKnowledgeBlock(seeds);
}

/** 取会话冻结块（缺省开关关闭时返回 undefined；会话生命周期内字节恒定） */
export async function acquireSessionStableKnowledgeBlock(input: {
  root: string;
  sessionKey: string;
  enabled?: boolean;
}): Promise<string | undefined> {
  if (!resolveStableKnowledgeEnabled(input.enabled)) {
    return undefined;
  }
  const key = sessionCacheKey(input.root, input.sessionKey);
  const frozen = frozenBlocksBySession.get(key);
  if (frozen !== undefined) {
    return frozen === '' ? undefined : frozen;
  }
  // info 优先消费后台刷新产物（pending-next-session），否则由数据源现构建
  const pending = pendingBlocksByRoot.get(input.root);
  const block = pending !== undefined ? pending : await buildStableKnowledgeBlockFromRoot(input.root, input.enabled);
  if (pending !== undefined) {
    pendingBlocksByRoot.delete(input.root);
  }
  freezeStableKnowledgeBlock(key, block);
  return block === '' ? undefined : block;
}

/** 巩固完成后触发后台刷新（失败静默；成功产物标记下一会话生效；调用方无须等待） */
export async function refreshStableKnowledgeBlockAfterConsolidation(input: {
  root: string;
  enabled?: boolean;
}): Promise<void> {
  if (!resolveStableKnowledgeEnabled(input.enabled)) {
    return;
  }
  try {
    await refreshStableKnowledgeSeeds(input.root, { enabled: input.enabled });
    const seeds = await loadStableKnowledgeSeeds(input.root);
    pendingBlocksByRoot.set(input.root, renderStableKnowledgeBlock(seeds));
  } catch {
    // info 刷新失败静默：当前会话冻结块与调用方轮次均不受影响，待下次巩固收敛
  }
}

/** 查询指定根是否存在待生效的刷新产物 */
export function peekStableKnowledgePendingNextSession(root: string): boolean {
  return pendingBlocksByRoot.has(root);
}

/** 清空冻结缓存与 pending（测试隔离用） */
export function resetStableKnowledgeBlockStore(): void {
  frozenBlocksBySession.clear();
  pendingBlocksByRoot.clear();
}

/** 已安装桥接的根 → 卸载函数（防重复订阅） */
const installedBridgeUninstallers = new Map<string, () => void>();

/** 安装巩固完成桥接（幂等；同一根重复安装返回既有卸载器；关闭态为空操作桥接） */
export function installStableKnowledgeConsolidationBridge(input: {
  root: string;
  enabled?: boolean;
}): () => void {
  const existing = installedBridgeUninstallers.get(input.root);
  if (existing) {
    return existing;
  }
  if (!resolveStableKnowledgeEnabled(input.enabled)) {
    return () => undefined;
  }
  const uninstall = registerConsolidationCompletionListener(() =>
    refreshStableKnowledgeBlockAfterConsolidation({ root: input.root, enabled: input.enabled }),
  );
  const uninstaller = () => {
    if (installedBridgeUninstallers.get(input.root) === uninstaller) {
      installedBridgeUninstallers.delete(input.root);
    }
    uninstall();
  };
  installedBridgeUninstallers.set(input.root, uninstaller);
  return uninstaller;
}
