/**
 * todoModel 测试 — 待办写入语义（规范化去重 / 上限 / 替换与追加区分）。
 */
import {
  TODO_LIST_MAX,
  applyTodoOp,
  normalizeTodoContent,
} from '../todoCore';

describe('todoModel 待办写入语义', () => {
  it('内容归一化折叠空白与行首序号', () => {
    expect(normalizeTodoContent('  1. 修复   空指针  ')).toBe('修复 空指针');
    expect(normalizeTodoContent('- 补测试')).toBe('补测试');
    expect(normalizeTodoContent('* 补测试')).toBe('补测试');
  });

  it('归一化对中文内容保持稳定', () => {
    expect(normalizeTodoContent('压缩治理')).toBe('压缩治理');
  });

  it('追加时按归一化内容去重', () => {
    const result = applyTodoOp('t-dedupe', {
      kind: 'append',
      items: [{ content: '1. 修复空指针', status: 'pending' }],
    });
    expect(result.ok).toBe(true);
    expect(result.newTodos).toHaveLength(1);
  });

  it('追加与既有项同文（序号不同）不重复', () => {
    const key = 't-dedupe2';
    applyTodoOp(key, { kind: 'replace', items: [{ content: '修复空指针', status: 'pending' }] });
    const result = applyTodoOp(key, {
      kind: 'append',
      items: [{ content: '1. 修复空指针', status: 'pending' }],
    });
    expect(result.newTodos).toHaveLength(1);
  });

  it('替换模式整表覆盖不累积', () => {
    const key = 't-replace';
    applyTodoOp(key, { kind: 'replace', items: [{ content: 'A', status: 'pending' }] });
    const result = applyTodoOp(key, {
      kind: 'replace',
      items: [{ content: 'B', status: 'pending' }],
    });
    expect(result.newTodos).toHaveLength(1);
    expect(result.newTodos[0].content).toBe('B');
  });

  it('超过上限的条目被截断', () => {
    const items = Array.from({ length: TODO_LIST_MAX + 5 }, (_, i) => ({
      content: `任务${i}`,
      status: 'pending',
    }));
    const result = applyTodoOp('t-cap', { kind: 'replace', items });
    expect(result.newTodos).toHaveLength(TODO_LIST_MAX);
  });

  it('上限常量为 20', () => {
    expect(TODO_LIST_MAX).toBe(20);
  });

  it('空内容条目被过滤', () => {
    const result = applyTodoOp('t-empty', {
      kind: 'replace',
      items: [{ content: '   ', status: 'pending' }],
    });
    expect(result.newTodos).toHaveLength(0);
  });

  it('in_progress 唯一性保持（多 in_progress 只留首个）', () => {
    const result = applyTodoOp('t-inprog', {
      kind: 'replace',
      items: [
        { content: 'A', status: 'in_progress' },
        { content: 'B', status: 'in_progress' },
      ],
    });
    const inProgress = result.newTodos.filter((t) => t.status === 'in_progress');
    expect(inProgress).toHaveLength(1);
  });
});
