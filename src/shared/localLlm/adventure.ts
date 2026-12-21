/**
 * Adventure 模式（文字冒险）：一棵段落树、状态变化与纯逻辑辅助。
 *
 * 不依赖任何运行时模块，主进程与渲染层共用同一套读取方式。
 */

// 保存文件格式版本
export const ADVENTURE_FORMAT = 1;

// 段落长度
export type PassageLength = 'short' | 'medium' | 'long';

// 各段落长度的参考词数
export const PASSAGE_WORDS: Record<PassageLength, number> = {
  short: 120,
  medium: 250,
  long: 450,
};

// 每段可提供的选项数范围
export const MIN_CHOICES = 2;
export const MAX_CHOICES = 4;

// 从写作项目带入的世界设定（创建时复制，之后与项目无关）
export interface AdventureWorld {
  folder: string;
  title: string;
  text: string;
}

// 冒险设置
export interface AdventureSetup {
  title: string;
  genre: string;
  premise: string;
  character: string;
  tone: string;
  length: PassageLength;
  choiceCount: number;
  world?: AdventureWorld;
  modelId: string | null;
  temperature: number | null;
}

// 预设故事开局
export interface AdventureStarter {
  id: string;
  title: string;
  genre: string;
  premise: string;
  character: string;
  tone: string;
}

// 属性值
export type StatValue = number | string;

// 故事需要保持一致的状态
export interface AdventureState {
  inventory: string[];
  stats: Record<string, StatValue>;
  flags: string[];
}

// 空状态
export function emptyState(): AdventureState {
  return { inventory: [], stats: {}, flags: [] };
}

// 段落带来的状态变化
export interface StateChanges {
  addItems: string[];
  removeItems: string[];
  setStats: { name: string; value: StatValue }[];
  removeStats: string[];
  addFlags: string[];
  removeFlags: string[];
}

// 无变化
export function noChanges(): StateChanges {
  return {
    addItems: [],
    removeItems: [],
    setStats: [],
    removeStats: [],
    addFlags: [],
    removeFlags: [],
  };
}

// 一个可选项
export interface Choice {
  id: string;
  text: string;
}

// 到达某个段落的方式
export type NodeInput =
  | { kind: 'start' }
  | { kind: 'choice'; choiceId: string; text: string }
  | { kind: 'action'; text: string };

// 段落节点
export interface AdventureNode {
  id: string;
  parentId: string | null;
  input: NodeInput;
  text: string;
  choices: Choice[];
  ended: boolean;
  changes: StateChanges;
  state: AdventureState;
  edited: boolean;
  rev: number;
  createdAt: number;
}

// 保存的冒险
export interface Adventure {
  format: number;
  id: string;
  setup: AdventureSetup;
  nodes: Record<string, AdventureNode>;
  rootId: string | null;
  currentId: string | null;
  rev: number;
  createdAt: number;
  updatedAt: number;
}

// 冒险列表条目
export interface AdventureMeta {
  id: string;
  title: string;
  genre: string;
  nodeCount: number;
  depth: number;
  ended: boolean;
  worldTitle?: string;
  createdAt: number;
  updatedAt: number;
}

// 生成任务类型
export type AdventureJobKind = 'play' | 'retryPassage' | 'retryChoices';

// 生成任务状态
export type AdventureJobStatus =
  | 'queued'
  | 'preparing'
  | 'waiting'
  | 'writing'
  | 'choosing'
  | 'done'
  | 'stopped'
  | 'error';

// 生成任务
export interface AdventureJob {
  id: string;
  adventureId: string;
  kind: AdventureJobKind;
  nodeId: string | null;
  input: NodeInput | null;
  status: AdventureJobStatus;
  progress: number | null;
  text: string;
  resultNodeId: string | null;
  error: string | null;
  warnings: string[];
  startedAt: number;
  endedAt: number | null;
}

// 开始一局
export interface PlayRequest {
  adventureId: string;
  parentId: string | null;
  input: NodeInput;
}

// 重试请求
export interface RetryRequest {
  adventureId: string;
  nodeId: string;
  what: 'passage' | 'choices';
}

// 手工编辑节点
export interface AdventureEdit {
  adventureId: string;
  nodeId: string;
  rev: number;
  text?: string;
  choices?: { id?: string; text: string }[];
  state?: AdventureState;
}

// 一次保存带来的变化
export interface AdventureChange {
  id: string;
  rev: number | null;
  nodes?: AdventureNode[];
  removedIds?: string[];
  currentId?: string | null;
  rootId?: string | null;
  setup?: AdventureSetup;
  meta?: AdventureMeta;
}

// 把一次变化应用到客户端持有的冒险对象上
export function applyChange(adv: Adventure, ch: AdventureChange): Adventure {
  if (ch.id !== adv.id || ch.rev === null) {
    return adv;
  }
  const nodes = { ...adv.nodes };
  for (const id of ch.removedIds ?? []) {
    delete nodes[id];
  }
  for (const n of ch.nodes ?? []) {
    nodes[n.id] = n;
  }
  return {
    ...adv,
    nodes,
    rev: Math.max(adv.rev, ch.rev),
    currentId: ch.currentId !== undefined ? ch.currentId : adv.currentId,
    rootId: ch.rootId !== undefined ? ch.rootId : adv.rootId,
    setup: ch.setup ?? adv.setup,
    updatedAt: ch.meta?.updatedAt ?? adv.updatedAt,
  };
}

// 某节点的子节点，最旧在前
export function childrenOf(adv: Adventure, nodeId: string): AdventureNode[] {
  return Object.values(adv.nodes)
    .filter((n) => n.parentId === nodeId)
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

// 从根到指定节点的路径，根在前
export function pathTo(adv: Adventure, nodeId: string | null): AdventureNode[] {
  const out: AdventureNode[] = [];
  const seen = new Set<string>();
  let n = nodeId ? adv.nodes[nodeId] : undefined;
  while (n && !seen.has(n.id)) {
    seen.add(n.id);
    out.push(n);
    n = n.parentId ? adv.nodes[n.parentId] : undefined;
  }
  return out.reverse();
}

// 同一父节点下的其他分支（含自身），最旧在前
export function siblingsOf(adv: Adventure, nodeId: string): AdventureNode[] {
  const n = adv.nodes[nodeId];
  if (!n) {
    return [];
  }
  if (n.parentId === null) {
    return [n];
  }
  return childrenOf(adv, n.parentId);
}

// 指定节点下的全部后代（不含自身），父节点在前
export function descendantsOf(adv: Adventure, nodeId: string): string[] {
  const out: string[] = [];
  const queue = [nodeId];
  const seen = new Set<string>([nodeId]);
  while (queue.length) {
    const id = queue.shift() as string;
    for (const c of childrenOf(adv, id)) {
      if (seen.has(c.id)) {
        continue;
      }
      seen.add(c.id);
      out.push(c.id);
      queue.push(c.id);
    }
  }
  return out;
}

// 由某选项生成的最新子节点
export function childForChoice(
  adv: Adventure,
  nodeId: string,
  choiceId: string,
): AdventureNode | undefined {
  const kids = childrenOf(adv, nodeId).filter(
    (c) => c.input.kind === 'choice' && c.input.choiceId === choiceId,
  );
  return kids[kids.length - 1];
}

// 沿最新子节点一路向下的最新叶子
export function newestLeaf(adv: Adventure, nodeId: string): AdventureNode | undefined {
  let n = adv.nodes[nodeId];
  const seen = new Set<string>();
  while (n && !seen.has(n.id)) {
    seen.add(n.id);
    const kids = childrenOf(adv, n.id);
    if (!kids.length) {
      return n;
    }
    n = kids[kids.length - 1];
  }
  return n;
}

// 状态名归一化（去空白、小写）
function key(s: string): string {
  return s.trim().toLowerCase();
}

// 把状态变化应用到基础状态上
export function applyStateChanges(base: AdventureState, ch: StateChanges): AdventureState {
  const removeItems = new Set(ch.removeItems.map(key));
  const removeFlags = new Set(ch.removeFlags.map(key));
  const inventory = base.inventory.filter((i) => !removeItems.has(key(i)));
  for (const i of ch.addItems) {
    if (i.trim() && !inventory.some((x) => key(x) === key(i))) {
      inventory.push(i.trim());
    }
  }
  const flags = base.flags.filter((f) => !removeFlags.has(key(f)));
  for (const f of ch.addFlags) {
    if (f.trim() && !flags.some((x) => key(x) === key(f))) {
      flags.push(f.trim());
    }
  }
  const stats: Record<string, StatValue> = {};
  const removeStats = new Set(ch.removeStats.map(key));
  for (const [k, v] of Object.entries(base.stats)) {
    if (!removeStats.has(key(k))) {
      stats[k] = v;
    }
  }
  for (const { name, value } of ch.setStats) {
    if (!name.trim()) {
      continue;
    }
    const existing = Object.keys(stats).find((k) => key(k) === key(name));
    stats[existing ?? name.trim()] = value;
  }
  return { inventory, stats, flags };
}

// 从 from 到 to 需要的状态变化
export function diffState(from: AdventureState, to: AdventureState): StateChanges {
  const has = (list: string[], s: string): boolean => list.some((x) => key(x) === key(s));
  const fromStats = new Map(Object.entries(from.stats).map(([k, v]) => [key(k), v]));
  const toKeys = new Set(Object.keys(to.stats).map(key));
  return {
    addItems: to.inventory.filter((i) => !has(from.inventory, i)),
    removeItems: from.inventory.filter((i) => !has(to.inventory, i)),
    setStats: Object.entries(to.stats)
      .filter(([k, v]) => fromStats.get(key(k)) !== v)
      .map(([name, value]) => ({ name, value })),
    removeStats: Object.keys(from.stats).filter((k) => !toKeys.has(key(k))),
    addFlags: to.flags.filter((f) => !has(from.flags, f)),
    removeFlags: from.flags.filter((f) => !has(to.flags, f)),
  };
}

// 生成列表条目
export function metaOf(adv: Adventure): AdventureMeta {
  const current = adv.currentId ? adv.nodes[adv.currentId] : undefined;
  return {
    id: adv.id,
    title: adv.setup.title,
    genre: adv.setup.genre,
    nodeCount: Object.keys(adv.nodes).length,
    depth: pathTo(adv, adv.currentId).length,
    ended: current?.ended ?? false,
    worldTitle: adv.setup.world?.title,
    createdAt: adv.createdAt,
    updatedAt: adv.updatedAt,
  };
}
