/**
 * workerPayloadCore 测试 — 验证 worker 请求的可克隆化与污染字段剔除
 */

import { sanitizeWorkerPayload } from './workerPayloadCore';

describe('sanitizeWorkerPayload', () => {
  it('剔除嵌套函数并报告路径', () => {
    const stripped: string[] = [];
    const input = {
      schema: { type: 'object', validate: () => true },
      list: [1, () => 2, 3],
    };
    const result = sanitizeWorkerPayload(input, {
      onStripped: (field) => stripped.push(field.path),
    });
    expect(result.schema).toEqual({ type: 'object' });
    expect(result.list).toEqual([1, undefined, 3]);
    expect(stripped).toEqual(['$.schema.validate', '$.list[1]']);
    expect(() => structuredClone(result)).not.toThrow();
  });

  it('保留日期、Map、Set 与普通对象', () => {
    const date = new Date('2026-01-01T00:00:00.000Z');
    const result = sanitizeWorkerPayload({
      date,
      map: new Map([['a', { b: 1 }]]),
      set: new Set([1, 2]),
      nested: { ok: true },
    });
    expect(result.date.getTime()).toBe(date.getTime());
    expect(result.map.get('a')).toEqual({ b: 1 });
    expect([...result.set]).toEqual([1, 2]);
    expect(result.nested).toEqual({ ok: true });
  });

  it('保留循环引用且不无限递归', () => {
    const root: { name: string; self?: unknown } = { name: 'root' };
    root.self = root;
    const result = sanitizeWorkerPayload(root);
    expect(result.name).toBe('root');
    expect(result.self).toBe(result);
  });

  it('错误对象降级为可克隆摘要', () => {
    const stripped: string[] = [];
    const result = sanitizeWorkerPayload(
      { error: new Error('boom') },
      { onStripped: (field) => stripped.push(field.path) },
    );
    expect(result.error).toEqual({ name: 'Error', message: 'boom' });
    expect(stripped).toEqual(['$.error']);
    expect(() => structuredClone(result)).not.toThrow();
  });
});
