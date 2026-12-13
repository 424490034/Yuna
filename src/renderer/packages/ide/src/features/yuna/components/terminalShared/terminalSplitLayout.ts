/**
 * terminalSplitLayout — 终端拆分布局共享纯逻辑模块（无 React 依赖）。
 *
 * 对应 VS Code 行为规格（src/vs/workbench/contrib/terminal/browser/terminalTabbedView.ts、
 * terminalGroupService.ts、terminalTabsList.ts）：
 * - 扁平两栏模型：TerminalWindowSurface 现有「主面板 + 副面板」split 的 1:1 抽取，
 *   sash 拖拽按指针位置定位比例、方向键 2% 步进、比例钳制 [0.2, 0.8]；
 * - n-pane 树模型：底栏终端面板的可拆分布局（方向节点 + 叶子，叶子 = 会话组），
 *   sash 拖拽改相邻两侧比例、双击等分相邻两块、任意子树序列化/反序列化；
 * - 会话生命周期：剪枝已死会话并折叠空 pane（等价 VS Code pane 关闭后的组回收）。
 */

export type TerminalSplitOrientation = 'horizontal' | 'vertical';

/* ================= 扁平两栏模型（TerminalWindowSurface 现状 1:1 抽取） ================= */

/** 扁平两栏布局状态（enabled=false 即单栏，会话不销毁仅收起分栏） */
export interface TerminalSplitLayoutState {
  enabled: boolean;
  orientation: TerminalSplitOrientation;
  secondaryId: string | null;
  ratio: number;
}

/** 两栏比例钳制边界（与 TerminalWindowSurface 既有行为一致） */
export const TERMINAL_SPLIT_RATIO_MIN = 0.2;
export const TERMINAL_SPLIT_RATIO_MAX = 0.8;
/** 拆分初始比例（等分） */
export const TERMINAL_SPLIT_DEFAULT_RATIO = 0.5;

/** 创建默认（单栏）布局状态 */
export function createDefaultSplitLayout(): TerminalSplitLayoutState {
  return {
    enabled: false,
    orientation: 'horizontal',
    secondaryId: null,
    ratio: TERMINAL_SPLIT_DEFAULT_RATIO,
  };
}

/** 钳制两栏比例到 [MIN, MAX] */
export function clampSplitRatio(ratio: number): number {
  return Math.min(
    TERMINAL_SPLIT_RATIO_MAX,
    Math.max(TERMINAL_SPLIT_RATIO_MIN, ratio),
  );
}

/** 按指针位置计算两栏比例（横分按 X、纵分按 Y，已钳制） */
export function computeSplitRatioFromPointer(
  orientation: TerminalSplitOrientation,
  rect: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): number {
  const raw =
    orientation === 'horizontal'
      ? (clientX - rect.left) / rect.width
      : (clientY - rect.top) / rect.height;
  return clampSplitRatio(raw);
}

/**
 * 分隔条键盘调节（VS Code sash 键盘行为）：横分左右方向键、纵分上下方向键，
 * 2% 步进并钳制；非方向键返回 changed=false。
 */
export function stepSplitRatio(
  ratio: number,
  orientation: TerminalSplitOrientation,
  key: string,
): { ratio: number; changed: boolean } {
  const decreaseKey = orientation === 'horizontal' ? 'ArrowLeft' : 'ArrowUp';
  const increaseKey = orientation === 'horizontal' ? 'ArrowRight' : 'ArrowDown';
  const delta = key === decreaseKey ? -0.02 : key === increaseKey ? 0.02 : 0;
  if (delta === 0) {
    return { ratio, changed: false };
  }
  return { ratio: clampSplitRatio(ratio + delta), changed: true };
}

/** 快照 split 段（沿用既有索引式持久化格式） */
export interface TerminalSplitSnapshot {
  enabled: boolean;
  orientation: TerminalSplitOrientation;
  secondaryIndex: number;
  ratio: number;
}

/**
 * 构建快照 split 段：副面板会话仍在会话表中才产出（缺失时返回 undefined，
 * 等价单栏恢复语义）。
 */
export function buildTerminalSplitSnapshot(
  splitLayout: TerminalSplitLayoutState,
  sessionIds: readonly string[],
): TerminalSplitSnapshot | undefined {
  if (!splitLayout.enabled || !splitLayout.secondaryId) {
    return undefined;
  }
  const secondaryIndex = sessionIds.indexOf(splitLayout.secondaryId);
  if (secondaryIndex < 0) {
    return undefined;
  }
  return {
    enabled: true,
    orientation: splitLayout.orientation,
    secondaryIndex,
    ratio: splitLayout.ratio,
  };
}

/** 从快照恢复两栏布局：副面板会话恢复失败时回落单栏（行为与现状一致） */
export function restoreTerminalSplitFromSnapshot(
  snapshot: TerminalSplitSnapshot | undefined,
  restoredIds: readonly string[],
): TerminalSplitLayoutState {
  const secondaryId =
    snapshot?.enabled && snapshot.secondaryIndex >= 0
      ? restoredIds[snapshot.secondaryIndex]
      : null;
  if (!secondaryId) {
    return createDefaultSplitLayout();
  }
  return {
    enabled: true,
    orientation: snapshot?.orientation === 'vertical' ? 'vertical' : 'horizontal',
    secondaryId,
    ratio: clampSplitRatio(snapshot?.ratio ?? TERMINAL_SPLIT_DEFAULT_RATIO),
  };
}

/* ================= n-pane 树模型（底栏终端面板使用） ================= */

/** 叶子 = 会话组（一组会话共用一个 pane，activeIndex 指向当前展示会话） */
export interface TerminalPaneLeaf {
  kind: 'leaf';
  id: string;
  sessions: string[];
  activeIndex: number;
}

/** 方向节点 = 一组子节点按水平/垂直排列（sizes 为归一化比例，和为 1） */
export interface TerminalPaneBranch {
  kind: 'branch';
  id: string;
  orientation: TerminalSplitOrientation;
  children: TerminalPaneNode[];
  sizes: number[];
}

export type TerminalPaneNode = TerminalPaneLeaf | TerminalPaneBranch;
export type TerminalPaneTree = TerminalPaneNode | null;

/** 树内子块最小占比（VS Code 面板最小尺寸的百分比近似） */
export const TERMINAL_PANE_MIN_FRACTION = 0.1;

let paneNodeIdSeq = 0;
function nextPaneNodeId(): string {
  paneNodeIdSeq += 1;
  return `tpn-${paneNodeIdSeq.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

/** 创建单会话叶子 */
export function createPaneLeaf(sessionId?: string): TerminalPaneLeaf {
  return {
    kind: 'leaf',
    id: nextPaneNodeId(),
    sessions: sessionId ? [sessionId] : [],
    activeIndex: 0,
  };
}

/** 归一化比例数组：非法值剔除、逐项钳制下限、重新归一（和恒为 1） */
export function normalizePaneSizes(sizes: number[]): number[] {
  const positive = sizes.filter((size) => Number.isFinite(size) && size > 0);
  if (positive.length !== sizes.length || positive.length === 0) {
    const count = Math.max(1, sizes.length);
    return new Array(count).fill(1 / count);
  }
  const min = TERMINAL_PANE_MIN_FRACTION;
  const total = positive.reduce((sum, size) => sum + size, 0);
  let next = positive.map((size) => Math.max(min, size / total));
  // 钳制后重新归一，保证和为 1（迭代两次收敛足够）
  const nextTotal = next.reduce((sum, size) => sum + size, 0);
  next = next.map((size) => Math.max(min, size / nextTotal));
  return next;
}

/** 中序收集全部叶子（视觉顺序） */
export function getPaneLeaves(tree: TerminalPaneTree): TerminalPaneLeaf[] {
  if (!tree) {
    return [];
  }
  if (tree.kind === 'leaf') {
    return [tree];
  }
  const leaves: TerminalPaneLeaf[] = [];
  for (const child of tree.children) {
    leaves.push(...getPaneLeaves(child));
  }
  return leaves;
}

/** 按 id 查找叶子 */
export function findPaneLeafById(
  tree: TerminalPaneTree,
  leafId: string,
): TerminalPaneLeaf | null {
  if (!tree) {
    return null;
  }
  if (tree.kind === 'leaf') {
    return tree.id === leafId ? tree : null;
  }
  for (const child of tree.children) {
    const found = findPaneLeafById(child, leafId);
    if (found) {
      return found;
    }
  }
  return null;
}

/** 按会话 id 查找所在叶子 */
export function findPaneLeafBySession(
  tree: TerminalPaneTree,
  sessionId: string,
): TerminalPaneLeaf | null {
  if (!tree) {
    return null;
  }
  if (tree.kind === 'leaf') {
    return tree.sessions.includes(sessionId) ? tree : null;
  }
  for (const child of tree.children) {
    const found = findPaneLeafBySession(child, sessionId);
    if (found) {
      return found;
    }
  }
  return null;
}

/** 收集树内全部会话 id（含各叶子非活动会话） */
export function collectPaneSessionIds(tree: TerminalPaneTree): string[] {
  const ids: string[] = [];
  for (const leaf of getPaneLeaves(tree)) {
    ids.push(...leaf.sessions);
  }
  return ids;
}

/** 在目标叶子旁插入新叶子（VS Code splitPane：新 pane 出现在源 pane 右/下侧） */
export function insertPaneLeaf(
  tree: TerminalPaneTree,
  targetLeafId: string,
  orientation: TerminalSplitOrientation,
  sessionIds: string[],
  side: 'after' | 'before' = 'after',
): TerminalPaneTree {
  if (sessionIds.length === 0) {
    return tree;
  }
  if (!tree) {
    // 空树：无法定位锚点时退化为直接承载新会话的单叶
    return { ...createPaneLeaf(), sessions: [...sessionIds], activeIndex: 0 };
  }
  const walk = (node: TerminalPaneNode): TerminalPaneNode => {
    if (node.kind === 'leaf') {
      if (node.id !== targetLeafId) {
        return node;
      }
      const newLeaf: TerminalPaneLeaf = {
        ...createPaneLeaf(),
        sessions: [...sessionIds],
        activeIndex: 0,
      };
      const children =
        side === 'after' ? [node, newLeaf] : [newLeaf, node];
      return {
        kind: 'branch',
        id: nextPaneNodeId(),
        orientation,
        children,
        sizes: [0.5, 0.5],
      };
    }
    return {
      ...node,
      children: node.children.map(walk),
    };
  };
  return walk(tree);
}

/** 移除叶子；单子分支上卷；空树返回 null（进程不销毁，仅布局回收） */
export function removePaneLeaf(
  tree: TerminalPaneTree,
  leafId: string,
): TerminalPaneTree {
  if (!tree) {
    return null;
  }
  if (tree.kind === 'leaf') {
    return tree.id === leafId ? null : tree;
  }
  // 按原始索引配对收集幸存子节点与比例（被移除分支的比例份额随之丢弃）
  const children: TerminalPaneNode[] = [];
  const sizes: number[] = [];
  for (let index = 0; index < tree.children.length; index += 1) {
    const child = tree.children[index];
    if (child.kind === 'leaf' && child.id === leafId) {
      continue;
    }
    const next = child.kind === 'branch' ? removePaneLeaf(child, leafId) : child;
    if (!next) {
      continue;
    }
    children.push(next);
    sizes.push(tree.sizes[index]);
  }
  if (children.length === 0) {
    return null;
  }
  if (children.length === 1) {
    return children[0];
  }
  return { ...tree, children, sizes: normalizePaneSizes(sizes) };
}

/** 选中叶子内活动会话（会话不在该叶子时无操作） */
export function setActivePaneSession(
  tree: TerminalPaneTree,
  leafId: string,
  sessionId: string,
): TerminalPaneTree {
  if (!tree) {
    return tree;
  }
  const walk = (node: TerminalPaneNode): TerminalPaneNode => {
    if (node.kind === 'leaf') {
      if (node.id !== leafId) {
        return node;
      }
      const index = node.sessions.indexOf(sessionId);
      return index < 0 ? node : { ...node, activeIndex: index };
    }
    return { ...node, children: node.children.map(walk) };
  };
  return walk(tree);
}

/** 同叶子内重排（VS Code 拖拽排序：同组内会话换位） */
export function reorderSessionInPane(
  tree: TerminalPaneTree,
  sourceId: string,
  targetId: string,
): TerminalPaneTree {
  if (!tree || sourceId === targetId) {
    return tree;
  }
  const leaf = findPaneLeafBySession(tree, sourceId);
  if (!leaf || !leaf.sessions.includes(targetId)) {
    return tree;
  }
  const walk = (node: TerminalPaneNode): TerminalPaneNode => {
    if (node.kind === 'leaf') {
      if (node.id !== leaf.id) {
        return node;
      }
      const sessions = [...node.sessions];
      const from = sessions.indexOf(sourceId);
      const to = sessions.indexOf(targetId);
      if (from < 0 || to < 0) {
        return node;
      }
      // 活动会话跟随移动（按 id 定位，保持展示会话不变）
      const activeId = node.sessions[node.activeIndex];
      const [moved] = sessions.splice(from, 1);
      sessions.splice(to, 0, moved);
      return {
        ...node,
        sessions,
        activeIndex: clampPaneIndex(
          activeId ? sessions.indexOf(activeId) : node.activeIndex,
          sessions.length,
        ),
      };
    }
    return { ...node, children: node.children.map(walk) };
  };
  return walk(tree);
}

/**
 * 会话 id 替换（终端重启 revive：叶内旧会话换绑为新会话）。
 * pane 结构与比例保持不变；activeIndex 按原活动会话 id 重新定位（跟随语义）。
 * 新 id 已存在于同一叶子时去重，避免重复渲染。
 */
export function replaceSessionId(
  tree: TerminalPaneTree,
  oldId: string,
  newId: string,
): TerminalPaneTree {
  if (!tree || oldId === newId) {
    return tree;
  }
  const walk = (node: TerminalPaneNode): TerminalPaneNode => {
    if (node.kind === 'leaf') {
      if (!node.sessions.includes(oldId)) {
        return node;
      }
      const activeId = node.sessions[node.activeIndex];
      const sessions = node.sessions
        .map((id) => (id === oldId ? newId : id))
        .filter((id, index, list) => list.indexOf(id) === index);
      return {
        ...node,
        sessions,
        activeIndex: clampPaneIndex(
          activeId ? sessions.indexOf(activeId) : node.activeIndex,
          sessions.length,
        ),
      };
    }
    return { ...node, children: node.children.map(walk) };
  };
  return walk(tree);
}

function clampPaneIndex(index: number, length: number): number {
  if (length === 0) {
    return 0;
  }
  return Math.min(length - 1, Math.max(0, index));
}

/**
 * 跨 pane 移动会话（VS Code：把终端拖到另一组 = 移动该组）。
 * beforeSessionId 缺省追加目标叶子末尾；来源叶子清空后自动折叠。
 */
export function moveSessionToPane(
  tree: TerminalPaneTree,
  sessionId: string,
  targetLeafId: string,
  beforeSessionId?: string,
): TerminalPaneTree {
  if (!tree) {
    return tree;
  }
  const sourceLeaf = findPaneLeafBySession(tree, sessionId);
  const targetLeaf = findPaneLeafById(tree, targetLeafId);
  if (!sourceLeaf || !targetLeaf) {
    return tree;
  }
  if (sourceLeaf.id === targetLeaf.id) {
    // 同叶子：等价重排到目标会话之前
    return beforeSessionId
      ? reorderSessionInPane(tree, sessionId, beforeSessionId)
      : tree;
  }
  // 先从来源叶子移除（含叶子折叠）
  const detached = removeSessionFromLeaf(tree, sourceLeaf.id, sessionId);
  if (!detached) {
    // 来源叶子是最后一个叶子：直接并入目标
    const appended = appendSessionToPaneLeaf(tree, targetLeafId, sessionId);
    return beforeSessionId
      ? reorderSessionInPane(appended, sessionId, beforeSessionId)
      : appended;
  }
  const inserted = appendSessionToPaneLeaf(detached, targetLeafId, sessionId);
  return beforeSessionId
    ? reorderSessionInPane(inserted, sessionId, beforeSessionId)
    : inserted;
}

/** 从叶子移除会话（叶子清空后折叠；分支单子上卷） */
export function removeSessionFromLeaf(
  tree: TerminalPaneTree,
  leafId: string,
  sessionId: string,
): TerminalPaneTree {
  if (!tree) {
    return null;
  }
  const walk = (node: TerminalPaneNode): TerminalPaneNode | null => {
    if (node.kind === 'leaf') {
      if (node.id !== leafId) {
        return node;
      }
      const index = node.sessions.indexOf(sessionId);
      if (index < 0) {
        return node;
      }
      const sessions = node.sessions.filter((id) => id !== sessionId);
      if (sessions.length === 0) {
        return null;
      }
      return {
        ...node,
        sessions,
        activeIndex: clampPaneIndex(
          index < node.activeIndex ? node.activeIndex - 1 : node.activeIndex,
          sessions.length,
        ),
      };
    }
    // 按原始索引配对收集幸存子节点与比例（比例随子节点增减重新归一）
    const children: TerminalPaneNode[] = [];
    const sizes: number[] = [];
    for (let index = 0; index < node.children.length; index += 1) {
      const next = walk(node.children[index]);
      if (next) {
        children.push(next);
        sizes.push(node.sizes[index]);
      }
    }
    if (children.length === 0) {
      return null;
    }
    if (children.length === 1) {
      return children[0];
    }
    return { ...node, children, sizes: normalizePaneSizes(sizes) };
  };
  return walk(tree);
}

/** 向叶子追加会话（叶子不存在时无操作；空树创建单叶） */
export function appendSessionToPaneLeaf(
  tree: TerminalPaneTree,
  leafId: string,
  sessionId: string,
): TerminalPaneTree {
  if (!tree) {
    return { ...createPaneLeaf(), sessions: [sessionId], activeIndex: 0 };
  }
  const walk = (node: TerminalPaneNode): TerminalPaneNode => {
    if (node.kind === 'leaf') {
      if (node.id !== leafId || node.sessions.includes(sessionId)) {
        return node;
      }
      return { ...node, sessions: [...node.sessions, sessionId] };
    }
    return { ...node, children: node.children.map(walk) };
  };
  return walk(tree);
}

/**
 * 收回单栏（VS Code unsplit/join 语义）：全部叶子会话并入目标叶子，
 * 会话与进程全部保留，仅布局折叠为单 pane。
 */
export function mergeTreeToSinglePane(
  tree: TerminalPaneTree,
  targetLeafId: string,
): TerminalPaneTree {
  const leaves = getPaneLeaves(tree);
  if (leaves.length <= 1) {
    return tree;
  }
  const target = leaves.find((leaf) => leaf.id === targetLeafId) ?? leaves[0];
  const mergedSessions: string[] = [];
  // 视觉顺序合并：目标叶子在前，其余按中序追加
  for (const leaf of leaves) {
    for (const sessionId of leaf.sessions) {
      if (!mergedSessions.includes(sessionId)) {
        mergedSessions.push(sessionId);
      }
    }
  }
  const targetActive = target.sessions[target.activeIndex];
  const single: TerminalPaneLeaf = {
    ...createPaneLeaf(),
    sessions: mergedSessions,
    activeIndex: clampPaneIndex(
      targetActive ? mergedSessions.indexOf(targetActive) : 0,
      mergedSessions.length,
    ),
  };
  return single;
}

/** 读取 sash 相邻两侧的边界比例（沿分支轴 0..1；无法定位返回 null） */
export function getPaneSashFraction(
  tree: TerminalPaneTree,
  branchId: string,
  index: number,
): number | null {
  const branch = findPaneBranch(tree, branchId);
  if (!branch || index < 0 || index >= branch.sizes.length - 1) {
    return null;
  }
  let start = 0;
  for (let i = 0; i < index; i += 1) {
    start += branch.sizes[i];
  }
  return start + branch.sizes[index];
}

/** sash 拖拽：按沿分支轴的 0..1 比例直接定位相邻两侧（钳制两侧最小占比） */
export function setPaneSashRatio(
  tree: TerminalPaneTree,
  branchId: string,
  index: number,
  fraction: number,
): TerminalPaneTree {
  if (!tree) {
    return tree;
  }
  const walk = (node: TerminalPaneNode): TerminalPaneNode => {
    if (node.kind === 'leaf') {
      return node;
    }
    if (node.id === branchId) {
      const count = node.children.length;
      if (index < 0 || index >= count - 1) {
        return node;
      }
      const sizes = normalizePaneSizes(node.sizes);
      let start = 0;
      for (let i = 0; i < index; i += 1) {
        start += sizes[i];
      }
      const end = start + sizes[index] + sizes[index + 1];
      const min = TERMINAL_PANE_MIN_FRACTION;
      const clamped = Math.min(end - min, Math.max(start + min, fraction));
      const nextSizes = [...sizes];
      nextSizes[index] = clamped - start;
      nextSizes[index + 1] = end - clamped;
      return { ...node, sizes: nextSizes };
    }
    return { ...node, children: node.children.map(walk) };
  };
  return walk(tree);
}

/** sash 双击：等分相邻两块（VS Code 双击分隔条均分行为） */
export function equalizePaneSash(
  tree: TerminalPaneTree,
  branchId: string,
  index: number,
): TerminalPaneTree {
  if (!tree) {
    return tree;
  }
  const walk = (node: TerminalPaneNode): TerminalPaneNode => {
    if (node.kind === 'leaf') {
      return node;
    }
    if (node.id === branchId) {
      const sizes = normalizePaneSizes(node.sizes);
      if (index < 0 || index >= sizes.length - 1) {
        return node;
      }
      const half = (sizes[index] + sizes[index + 1]) / 2;
      const nextSizes = [...sizes];
      nextSizes[index] = half;
      nextSizes[index + 1] = half;
      return { ...node, sizes: nextSizes };
    }
    return { ...node, children: node.children.map(walk) };
  };
  return walk(tree);
}

/** 全树等分：所有分支的比例均分 */
export function equalizePaneTree(tree: TerminalPaneTree): TerminalPaneTree {
  if (!tree) {
    return tree;
  }
  if (tree.kind === 'leaf') {
    return tree;
  }
  return {
    ...tree,
    sizes: normalizePaneSizes(new Array(tree.children.length).fill(1 / tree.children.length)),
    children: tree.children.map((child) => equalizePaneTree(child) ?? child),
  };
}

/** sash 方向键步进（0.02 步进，钳制两侧最小占比） */
export function stepPaneSashRatio(
  tree: TerminalPaneTree,
  branchId: string,
  index: number,
  delta: number,
): TerminalPaneTree {
  const current = getPaneSashFraction(tree, branchId, index);
  if (current === null) {
    return tree;
  }
  return setPaneSashRatio(tree, branchId, index, current + delta);
}

/** 按 id 查找方向节点 */
export function findPaneBranch(
  tree: TerminalPaneTree,
  branchId: string,
): TerminalPaneBranch | null {
  if (!tree) {
    return null;
  }
  if (tree.kind === 'leaf') {
    return null;
  }
  if (tree.id === branchId) {
    return tree;
  }
  for (const child of tree.children) {
    const found = findPaneBranch(child, branchId);
    if (found) {
      return found;
    }
  }
  return null;
}

/** 剪枝：剔除已死会话 → 空 leaf 折叠 → 单子分支上卷（会话已死时跳过该 pane） */
export function prunePaneTree(
  tree: TerminalPaneTree,
  liveIds: ReadonlySet<string>,
): TerminalPaneTree {
  if (!tree) {
    return null;
  }
  const walk = (node: TerminalPaneNode): TerminalPaneNode | null => {
    if (node.kind === 'leaf') {
      const sessions = node.sessions.filter((id) => liveIds.has(id));
      if (sessions.length === 0) {
        return null;
      }
      return {
        ...node,
        sessions,
        activeIndex: clampPaneIndex(node.activeIndex, sessions.length),
      };
    }
    // 按原始索引配对收集幸存子节点与比例
    const children: TerminalPaneNode[] = [];
    const sizes: number[] = [];
    for (let index = 0; index < node.children.length; index += 1) {
      const next = walk(node.children[index]);
      if (next) {
        children.push(next);
        sizes.push(node.sizes[index]);
      }
    }
    if (children.length === 0) {
      return null;
    }
    if (children.length === 1) {
      return children[0];
    }
    return { ...node, children, sizes: normalizePaneSizes(sizes) };
  };
  return walk(tree);
}

/**
 * 对账：剪枝已死会话 + 未归属会话并入聚焦叶子（等价「+ 新建终端进入当前组」）
 * + 聚焦叶子活动会话与焦点同步。空树时用全部活跃会话建单叶（兼容首次挂载）。
 */
export function reconcilePaneTree(
  tree: TerminalPaneTree,
  liveIds: ReadonlySet<string>,
  focusSessionId?: string | null,
): TerminalPaneTree {
  let next = prunePaneTree(tree, liveIds);
  if (!next) {
    const ids = [...liveIds];
    if (ids.length === 0) {
      return null;
    }
    next = { ...createPaneLeaf(), sessions: ids, activeIndex: 0 };
  } else {
    // 未归属会话并入聚焦叶子（或首个叶子）
    const assigned = new Set(collectPaneSessionIds(next));
    const unassigned = [...liveIds].filter((id) => !assigned.has(id));
    if (unassigned.length > 0) {
      const focusLeaf =
        (focusSessionId
          ? findPaneLeafBySession(next, focusSessionId)
          : null) ?? getPaneLeaves(next)[0];
      if (focusLeaf) {
        for (const id of unassigned) {
          next = appendSessionToPaneLeaf(next, focusLeaf.id, id);
        }
      }
    }
  }
  // 焦点叶子活动会话与焦点同步（焦点会话未在树内时保持不变）
  if (focusSessionId) {
    const focusLeaf = findPaneLeafBySession(next, focusSessionId);
    if (focusLeaf) {
      next = setActivePaneSession(next, focusLeaf.id, focusSessionId);
    }
  }
  return next;
}

/* ================= 序列化 / 反序列化（布局持久化） ================= */

const SERIALIZED_PANE_TREE_VERSION = 1;

type SerializedPaneNode =
  | {
      kind: 'leaf';
      id: string;
      sessions: string[];
      activeIndex: number;
    }
  | {
      kind: 'branch';
      id: string;
      orientation: TerminalSplitOrientation;
      children: SerializedPaneNode[];
      sizes: number[];
    };

/** 序列化 pane 树（空树返回 null，调用方可据此清除持久化键） */
export function serializePaneTree(tree: TerminalPaneTree): string | null {
  if (!tree) {
    return null;
  }
  const encode = (node: TerminalPaneNode): SerializedPaneNode => {
    if (node.kind === 'leaf') {
      return {
        kind: 'leaf',
        id: node.id,
        sessions: [...node.sessions],
        activeIndex: node.activeIndex,
      };
    }
    return {
      kind: 'branch',
      id: node.id,
      orientation: node.orientation,
      children: node.children.map(encode),
      sizes: [...node.sizes],
    };
  };
  return JSON.stringify({
    version: SERIALIZED_PANE_TREE_VERSION,
    root: encode(tree),
  });
}

/** 反序列化 pane 树：结构校验 + 比例钳制 + 非法字符串返回 null */
export function deserializePaneTree(raw: unknown): TerminalPaneTree {
  if (!raw) {
    return null;
  }
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const record = parsed as { version?: unknown; root?: unknown };
  if (record.version !== SERIALIZED_PANE_TREE_VERSION) {
    return null;
  }
  return decodePaneNode(record.root);
}

function decodePaneNode(raw: unknown): TerminalPaneTree {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const id = typeof record.id === 'string' && record.id ? record.id : nextPaneNodeId();
  if (record.kind === 'leaf') {
    const sessions = Array.isArray(record.sessions)
      ? record.sessions.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
    if (sessions.length === 0) {
      return null;
    }
    const activeIndex =
      typeof record.activeIndex === 'number' && Number.isFinite(record.activeIndex)
        ? record.activeIndex
        : 0;
    return {
      kind: 'leaf',
      id,
      sessions,
      activeIndex: clampPaneIndex(Math.floor(activeIndex), sessions.length),
    };
  }
  if (record.kind === 'branch') {
    const children = Array.isArray(record.children)
      ? (record.children
          .map(decodePaneNode)
          .filter((child): child is TerminalPaneNode => child !== null))
      : [];
    if (children.length < 2) {
      // 分支退化为单子/空：上卷为该子节点（或空）
      return children.length === 1 ? children[0] : null;
    }
    const sizes = Array.isArray(record.sizes)
      ? normalizePaneSizes(record.sizes.filter((s): s is number => typeof s === 'number'))
      : normalizePaneSizes(new Array(children.length).fill(1 / children.length));
    return {
      kind: 'branch',
      id,
      orientation: record.orientation === 'vertical' ? 'vertical' : 'horizontal',
      children,
      sizes,
    };
  }
  return null;
}
