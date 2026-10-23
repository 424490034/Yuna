/**
 * todoCore — IDE 内置 agent TodoWrite 内存状态管理（洋葱圈 Core 层）
 * 参考 Yuna todoStore：按 key（threadId）管理任务列表，供 TodoWrite 工具存取
 * 渲染层已消费 `<tool_call tool="TodoWrite">` 标记渲染 plan_todo 卡片，此处仅做权威存取
 */

export type TodoItem = {
  /** 任务内容 */
  content: string;
  /** 任务状态 */
  status: 'pending' | 'in_progress' | 'completed';
  /** 进行中时的展示文案 */
  activeForm: string;
};

/** threadId → todo 列表（内存态，轮次间共享；主进程重启即清空） */
const todosByKey = new Map<string, TodoItem[]>();

/** 待办条数上限（超出部分截断并回告模型；防待办滚雪球） */
export const TODO_LIST_MAX = 20;

/**
 * 待办内容归一化：折叠连续空白、去除行首序号/符号（"1. " / "- " / "* "）——
 * 归一化后同文即同一任务，避免模型改写序号即产生新条目导致待办膨胀。
 */
export function normalizeTodoContent(content: string): string {
  return content
    .trim()
    .replace(/^(?:>\s*)?(?:(?:[-*+]|\d+[.)])\s*)+/u, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** 读取指定线程的 todo 列表（无记录返回空数组） */
export function getTodos(key: string): TodoItem[] {
  return todosByKey.get(key) ?? [];
}

/**
 * 条目净化（过滤非法项；状态白名单；activeForm 缺省回退 content；上限截断）——
 * 不做 in_progress 归一化（归一化属全量写入/合并出口语义，append 去重需以原状态判定）
 */
function sanitizeTodoItems(raw: unknown): TodoItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .map((item): TodoItem | null => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return null;
      }
      const row = item as Record<string, unknown>;
      const content = String(row.content ?? '').trim();
      if (!content) {
        return null;
      }
      const statusRaw = String(row.status ?? 'pending');
      const status: TodoItem['status'] =
        statusRaw === 'in_progress' || statusRaw === 'completed' ? statusRaw : 'pending';
      const activeForm = String(row.activeForm ?? '').trim() || content;
      return { content, status, activeForm };
    })
    .filter((t): t is TodoItem => t !== null)
    .slice(0, TODO_LIST_MAX);
}

/** 按归一化内容去重（保留首条状态；同文即同一任务） */
function dedupeByNormalizedContent(items: TodoItem[]): TodoItem[] {
  const seen = new Set<string>();
  const out: TodoItem[] = [];
  for (const item of items) {
    const key = normalizeTodoContent(item.content);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * 归一化 todo 列表（全量写入语义：净化 + in_progress 唯一性归一化——
 * 多于 1 个保留首个其余降 pending，0 个时提升首个 pending）
 */
export function normalizeTodoItems(raw: unknown): TodoItem[] {
  return normalizeInProgress(sanitizeTodoItems(raw));
}

/**
 * in_progress 唯一性归一化（服务端强制，不依赖模型自律）：
 * 多于 1 个 → 保留首个（列表顺序），其余降 pending；0 个 → 首个 pending 提升 in_progress。
 */
export function normalizeInProgress(items: TodoItem[]): TodoItem[] {
  const firstInProgress = items.findIndex((t) => t.status === 'in_progress');
  if (firstInProgress >= 0) {
    return items.map((t, i) =>
      i !== firstInProgress && t.status === 'in_progress'
        ? { ...t, status: 'pending' as const }
        : t,
    );
  }
  const firstPending = items.findIndex((t) => t.status === 'pending');
  if (firstPending < 0) {
    return items;
  }
  return items.map((t, i) =>
    i === firstPending ? { ...t, status: 'in_progress' as const } : t,
  );
}

/**
 * 追加合并 todo 列表（append op）：新条目拼接到既有列表尾部后整体归一化——
 * 模型增量登记任务无需重发全表（省 token）；同内容（按归一化后比对，序号差异不算新任务）
 * 的既有项不重复添加，但**回写其最新状态**（状态演进不新增条目，也不被丢弃）；
 * activeForm 属展示文案，append 缺省值（回退 content）不覆盖既有措辞；
 * 上限 TODO_LIST_MAX 条。
 */
export function appendTodoItems(existing: TodoItem[], raw: unknown): TodoItem[] {
  const incoming = sanitizeTodoItems(raw);
  // info 入参显式携带的状态（缺省/非法时 sanitize 会退化为 pending，
  // info 直接回写会把既有 completed 降级，故只有显式状态才参与回写）
  const explicitStatus = readExplicitStatuses(raw);
  // info 既有项按归一化内容索引：同内容命中即视为同一任务，原位更新
  const indexByContent = new Map<string, number>();
  const merged = existing.map((item, index) => {
    const key = normalizeTodoContent(item.content);
    if (!indexByContent.has(key)) {
      indexByContent.set(key, index);
    }
    return item;
  });
  /** 本次已处理的入参内容（同批重复内容只取首个，避免重复回写） */
  const handled = new Set<string>();
  /** 未命中既有项的新任务 */
  const additions: TodoItem[] = [];
  for (const item of incoming) {
    const key = normalizeTodoContent(item.content);
    if (handled.has(key)) {
      continue;
    }
    handled.add(key);
    const index = indexByContent.get(key);
    if (index === undefined) {
      additions.push(item);
      continue;
    }
    // info 关键修复：同内容项必须回写状态，否则模型「标记完成」永远落不到列表上，
    // info 续跑判定会一直读到未完成待办 → 反复「先校准待办」而无法推进实质工作
    const current = merged[index];
    if (!current) {
      additions.push(item);
      continue;
    }
    const nextStatus = explicitStatus.get(key);
    // info 仅回写状态：activeForm 属展示文案，append 缺省值（回退 content）不应覆盖既有措辞
    merged[index] = nextStatus ? { ...current, status: nextStatus } : current;
  }
  return normalizeInProgress(
    dedupeByNormalizedContent([...merged, ...additions]).slice(0, TODO_LIST_MAX),
  );
}

/** 读取入参中显式携带的合法状态（按归一化内容索引；缺省/非法状态不参与） */
function readExplicitStatuses(raw: unknown): Map<string, TodoItem['status']> {
  const statuses = new Map<string, TodoItem['status']>();
  if (!Array.isArray(raw)) {
    return statuses;
  }
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    const status = record.status;
    if (status !== 'pending' && status !== 'in_progress' && status !== 'completed') {
      continue;
    }
    const content = record.content;
    if (typeof content !== 'string') {
      continue;
    }
    const key = normalizeTodoContent(content);
    // info 同批重复内容只取首个（与合并循环的 handled 语义一致）
    if (!statuses.has(key)) {
      statuses.set(key, status);
    }
  }
  return statuses;
}

/** 写入已归一化的 todo 列表（append 合并结果的持久化出口；空列表删除记录） */
export function setTodosNormalized(key: string, items: TodoItem[]): void {
  if (items.length === 0) {
    todosByKey.delete(key);
  } else {
    todosByKey.set(key, items);
  }
}

/** todo 变更操作：replace 整表替换；append 追加合并（按 content 去重） */
export type TodoOp =
  | { kind: 'replace'; items: unknown }
  | { kind: 'append'; items: unknown };

/**
 * op 级原子提交：载荷非法时整 op 回滚，不写入任何状态（避免半套状态落盘）
 * @returns ok 是否提交成功；newTodos 提交后的列表（失败时为回滚后的原列表）；error 失败原因
 */
export function applyTodoOp(key: string, op: TodoOp): { ok: boolean; newTodos: TodoItem[]; error?: string } {
  const current = todosByKey.get(key) ?? [];
  if (!op || typeof op !== 'object') {
    return { ok: false, newTodos: current, error: 'todo op 载荷非法：缺少 op 对象' };
  }
  if (op.kind !== 'replace' && op.kind !== 'append') {
    return { ok: false, newTodos: current, error: 'todo op 载荷非法：未知 kind' };
  }
  if (!Array.isArray(op.items)) {
    return { ok: false, newTodos: current, error: 'todo op 载荷非法：items 必须为数组' };
  }
  const next =
    op.kind === 'replace'
      ? normalizeInProgress(dedupeByNormalizedContent(normalizeTodoItems(op.items))).slice(
          0,
          TODO_LIST_MAX,
        )
      : appendTodoItems(current, op.items);
  setTodosNormalized(key, next);
  return { ok: true, newTodos: next };
}

/**
 * 写入 todo 列表（空列表删除记录）
 * @returns 新旧列表（供工具结果反馈模型 diff）+ 被上限截断的项数（非 0 时结果需回告模型）
 *          + op 失败原因（载荷非法整 op 回滚时设置，供上层注入隐藏提醒）
 */
export function setTodos(
  key: string,
  raw: unknown,
): { oldTodos: TodoItem[]; newTodos: TodoItem[]; truncated: number; error?: string } {
  const oldTodos = todosByKey.get(key) ?? [];
  // info 走 op 级原子提交：非法载荷整 op 回滚（不留半套状态）
  const result = applyTodoOp(key, { kind: 'replace', items: raw });
  // info 有效项数与截断后存入数的差值 = 被静默丢弃的项数（回告模型防误判已全量登记）；失败时不报截断
  const truncated =
    result.ok && Array.isArray(raw) ? Math.max(0, raw.length - result.newTodos.length) : 0;
  return {
    oldTodos,
    newTodos: result.newTodos,
    truncated,
    ...(result.error ? { error: result.error } : {}),
  };
}

/** 清空指定线程的 todo 列表 */
export function clearTodos(key: string): void {
  todosByKey.delete(key);
}

/**
 * 回灌待办列表（从持久化存储恢复：重启后待办不丢）
 * @param key 线程 id
 * @param items 待恢复条目（非法项自动过滤，条数上限同写入路径）
 */
export function restoreTodos(key: string, items: readonly unknown[]): TodoItem[] {
  const restored = normalizeInProgress(sanitizeTodoItems(items));
  setTodosNormalized(key, restored);
  return restored;
}

/** 获取当前进行中的 todo（无则 null） */
export function getActiveTodo(key: string): TodoItem | null {
  const list = todosByKey.get(key);
  if (!list) {
    return null;
  }
  return list.find((t) => t.status === 'in_progress') ?? null;
}

/** 渲染 todo 列表为文本 diff（工具结果回显给模型） */
export function formatTodoDiff(oldTodos: TodoItem[], newTodos: TodoItem[]): string {
  const line = (t: TodoItem): string => `[${t.status}] ${t.content}`;
  const oldSet = new Set(oldTodos.map(line));
  const newSet = new Set(newTodos.map(line));
  const added = newTodos.filter((t) => !oldSet.has(line(t)));
  const removed = oldTodos.filter((t) => !newSet.has(line(t)));
  const parts: string[] = [];
  if (added.length > 0) {
    parts.push(`added:\n${added.map((t) => `+ ${line(t)}`).join('\n')}`);
  }
  if (removed.length > 0) {
    parts.push(`removed:\n${removed.map((t) => `- ${line(t)}`).join('\n')}`);
  }
  const inProgress = newTodos.find((t) => t.status === 'in_progress');
  parts.push(`total: ${newTodos.length}${inProgress ? `, active: ${inProgress.content}` : ''}`);
  return parts.join('\n');
}
