/**
 * todoCore 测试 — in_progress 唯一性归一化与 append 增量合并
 */
import {
  appendTodoItems,
  normalizeInProgress,
  normalizeTodoItems,
  type TodoItem,
} from '../todoCore';

const item = (content: string, status: TodoItem['status']): TodoItem => ({
  content,
  status,
  activeForm: content,
});

describe('normalizeInProgress', () => {
  it('多个 in_progress → 保留首个其余降 pending', () => {
    const out = normalizeInProgress([
      item('a', 'pending'),
      item('b', 'in_progress'),
      item('c', 'in_progress'),
    ]);
    expect(out.map((t) => t.status)).toEqual(['pending', 'in_progress', 'pending']);
  });

  it('零个 in_progress → 提升首个 pending', () => {
    const out = normalizeInProgress([item('a', 'completed'), item('b', 'pending')]);
    expect(out.map((t) => t.status)).toEqual(['completed', 'in_progress']);
  });

  it('唯一 in_progress 或无 pending → 原样', () => {
    expect(normalizeInProgress([item('a', 'in_progress')]).map((t) => t.status)).toEqual([
      'in_progress',
    ]);
    expect(
      normalizeInProgress([item('a', 'completed'), item('b', 'completed')]).map(
        (t) => t.status,
      ),
    ).toEqual(['completed', 'completed']);
  });
});

describe('normalizeTodoItems（归一化联动）', () => {
  it('原始输入多 in_progress 经归一化收敛', () => {
    const out = normalizeTodoItems([
      { content: 'a', status: 'in_progress' },
      { content: 'b', status: 'in_progress' },
    ]);
    expect(out.map((t) => t.status)).toEqual(['in_progress', 'pending']);
  });
});

describe('appendTodoItems', () => {
  it('增量条目拼接到尾部并归一化', () => {
    const existing = [item('a', 'completed'), item('b', 'in_progress')];
    const out = appendTodoItems(existing, [{ content: 'c', status: 'pending' }]);
    expect(out.map((t) => t.content)).toEqual(['a', 'b', 'c']);
  });

  it('同 content 同 status 的既有项不重复添加', () => {
    const existing = [item('a', 'pending'), item('b', 'in_progress')];
    const out = appendTodoItems(existing, [
      { content: 'a', status: 'pending' },
      { content: 'c', status: 'pending' },
    ]);
    expect(out.map((t) => t.content)).toEqual(['a', 'b', 'c']);
  });

  it('追加含 in_progress 时与既有唯一性归一化收敛', () => {
    const existing = [item('a', 'in_progress')];
    const out = appendTodoItems(existing, [
      { content: 'b', status: 'in_progress' },
      { content: 'c', status: 'pending' },
    ]);
    // info b 追加后两个 in_progress：归一化保留首个（a），b 降 pending
    expect(out.map((t) => t.status)).toEqual(['in_progress', 'pending', 'pending']);
  });

  it('超上限（TODO_LIST_MAX=20）截断', () => {
    // info 上限由 50 收敛为 20（防待办滚雪球）；追加后总数封顶
    const existing = Array.from({ length: 25 }, (_, i) => item(`t${i}`, 'pending'));
    const out = appendTodoItems(existing, [{ content: 'new', status: 'pending' }]);
    expect(out.length).toBe(20);
  });
});
