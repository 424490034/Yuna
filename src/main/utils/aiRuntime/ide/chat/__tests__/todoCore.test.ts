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

  it('同 content 的既有项回写状态（completed 必须落地）', () => {
    // info 修复点：此前同 content 一律丢弃入参，模型标记完成永远不生效 → 续跑判定一直读到未完成待办
    const existing = [item('a', 'in_progress'), item('b', 'pending')];
    const out = appendTodoItems(existing, [
      { content: 'a', status: 'completed' },
      { content: 'b', status: 'in_progress' },
    ]);
    expect(out.map((t) => t.content)).toEqual(['a', 'b']);
    expect(out.map((t) => t.status)).toEqual(['completed', 'in_progress']);
  });

  it('同 content 回写状态时保留既有 activeForm 措辞', () => {
    const existing: TodoItem[] = [{ content: 'a', status: 'pending', activeForm: '正在处理 a' }];
    const out = appendTodoItems(existing, [{ content: 'a', status: 'in_progress' }]);
    expect(out[0]?.activeForm).toBe('正在处理 a');
  });

  it('同 content 回写后全部 completed → 不再提升 in_progress', () => {
    const existing = [item('a', 'in_progress')];
    const out = appendTodoItems(existing, [{ content: 'a', status: 'completed' }]);
    expect(out.map((t) => t.status)).toEqual(['completed']);
  });

  it('入参同批重复 content 只回写一次且不新增条目', () => {
    const existing = [item('a', 'pending')];
    const out = appendTodoItems(existing, [
      { content: 'a', status: 'completed' },
      { content: 'a', status: 'pending' },
    ]);
    expect(out.map((t) => t.content)).toEqual(['a']);
    expect(out[0]?.status).toBe('completed');
  });

  it('入参未显式携带 status → 既有状态不被降级', () => {
    // info sanitize 会把缺失状态退化为 pending，若直接回写会把既有 completed 降级
    const existing = [item('a', 'completed')];
    const out = appendTodoItems(existing, [{ content: 'a' }]);
    expect(out[0]?.status).toBe('completed');
  });

  it('入参显式携带非法 status → 既有状态不被降级', () => {
    const existing = [item('a', 'in_progress')];
    const out = appendTodoItems(existing, [{ content: 'a', status: 'bogus' }]);
    expect(out[0]?.status).toBe('in_progress');
  });

  it('单次调用批量新增并批量回写状态', () => {
    const existing = [item('设计', 'in_progress'), item('实现', 'pending'), item('验收', 'pending')];
    const out = appendTodoItems(existing, [
      { content: '设计', status: 'completed' },
      { content: '实现', status: 'in_progress' },
      { content: '补测试', status: 'pending' },
      { content: '更新文档', status: 'pending' },
    ]);
    expect(out.map((t) => t.content)).toEqual(['设计', '实现', '验收', '补测试', '更新文档']);
    expect(out.map((t) => t.status)).toEqual([
      'completed',
      'in_progress',
      'pending',
      'pending',
      'pending',
    ]);
  });

  it('批量追加时未显式给状态的既有项不被误标 completed', () => {
    const existing = [item('已归档', 'completed'), item('进行中', 'in_progress')];
    const out = appendTodoItems(existing, [
      { content: '已归档' },
      { content: '进行中' },
      { content: '新任务', status: 'pending' },
    ]);
    expect(out.map((t) => t.content)).toEqual(['已归档', '进行中', '新任务']);
    expect(out.map((t) => t.status)).toEqual(['completed', 'in_progress', 'pending']);
  });

  it('批量状态回写不会把未提及条目标成 completed', () => {
    const existing = [item('a', 'pending'), item('b', 'in_progress'), item('c', 'pending')];
    const out = appendTodoItems(existing, [{ content: 'a', status: 'completed' }]);
    expect(out.map((t) => t.status)).toEqual(['completed', 'in_progress', 'pending']);
  });
});
