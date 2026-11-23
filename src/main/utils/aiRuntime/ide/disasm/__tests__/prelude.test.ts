/** @jest-environment node */

import {
  dispatchDsmPrelude,
  DSM_JAVASCRIPT_PRELUDE,
  DSM_PRELUDE_BRIDGE,
  DSM_PYTHON_PRELUDE,
} from '../prelude';

describe('dsm 预置命名空间', () => {
  it('JS 源码暴露 open/list/get 与数据库方法', () => {
    expect(DSM_JAVASCRIPT_PRELUDE).toContain(DSM_PRELUDE_BRIDGE);
    expect(DSM_JAVASCRIPT_PRELUDE).toContain('scope.dsm');
    for (const method of [
      'open',
      'list',
      'get',
      'view',
      'exec',
      'rename',
      'comment',
      'setType',
      'makeFunction',
      'save',
      'close',
      'handle',
    ]) {
      expect(DSM_JAVASCRIPT_PRELUDE).toContain(method);
    }
  });

  it('Python 源码暴露对应异步方法', () => {
    for (const method of [
      'open',
      'list',
      'get',
      'view',
      'exec',
      'rename',
      'comment',
      'set_type',
      'make_function',
      'save',
      'close',
      'handle',
    ]) {
      expect(DSM_PYTHON_PRELUDE).toContain(method);
    }
  });

  it('分发器把命名空间调用转给 dsm 服务', async () => {
    const received: unknown[] = [];
    const result = await dispatchDsmPrelude(
      {
        invoke: async (params) => {
          received.push(params);
          return { ok: true };
        },
      },
      'dsm',
      { action: 'list' },
    );
    expect(received).toEqual([{ action: 'list' }]);
    expect(result).toEqual({ content: [], details: { value: { ok: true } } });
    await expect(dispatchDsmPrelude({ invoke: async () => null }, 'nope', {})).rejects.toThrow(
      'unknown prelude namespace',
    );
  });
});
