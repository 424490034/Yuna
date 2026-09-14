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

/** 读取指定线程的 todo 列表（无记录返回空数组） */
export function getTodos(key: string): TodoItem[] {
  return todosByKey.get(key) ?? [];
}

/** 归一化 todo 列表（过滤非法项；状态白名单；activeForm 缺省回退 content） */
export function normalizeTodoItems(raw: unknown): TodoItem[] {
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
    .slice(0, 50);
}

/**
 * 写入 todo 列表（空列表删除记录）
 * @returns 新旧列表（供工具结果反馈模型 diff）+ 被上限截断的项数（非 0 时结果需回告模型）
 */
export function setTodos(
  key: string,
  raw: unknown,
): { oldTodos: TodoItem[]; newTodos: TodoItem[]; truncated: number } {
  const oldTodos = todosByKey.get(key) ?? [];
  const newTodos = normalizeTodoItems(raw);
  // info 有效项数与截断后存入数的差值 = 被静默丢弃的项数（回告模型防误判已全量登记）
  const truncated = Math.max(0, Array.isArray(raw) ? raw.length - newTodos.length : 0);
  if (newTodos.length === 0) {
    todosByKey.delete(key);
  } else {
    todosByKey.set(key, newTodos);
  }
  return { oldTodos, newTodos, truncated };
}

/** 清空指定线程的 todo 列表 */
export function clearTodos(key: string): void {
  todosByKey.delete(key);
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
