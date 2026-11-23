/** @jest-environment node */

import {
  createEvalPreludeHost,
  EVAL_PRELUDE_BRIDGE_NAME,
  type EvalPreludeBinding,
} from '../evalPreludeHostCore';
import { PYTHON_WORKER_SOURCE } from '../pythonWorkerSource';

// 构造一个最小可用的 prelude 绑定
function binding(name: string, invoke: (parameters: unknown) => Promise<unknown>): EvalPreludeBinding {
  return { name, javascript: '/* js */', python: '# py', invoke };
}

describe('eval prelude 宿主', () => {
  it('桥函数名与 dsm 预置约定一致', () => {
    expect(EVAL_PRELUDE_BRIDGE_NAME).toBe('__yuna_prelude__');
    expect(PYTHON_WORKER_SOURCE).toContain(EVAL_PRELUDE_BRIDGE_NAME);
  });

  it('按命名空间分发并包装为 details.value', async () => {
    const received: unknown[] = [];
    const host = createEvalPreludeHost([
      binding('dsm', async (parameters) => {
        received.push(parameters);
        return { opened: true };
      }),
    ]);

    await expect(host.invoke('dsm', { action: 'open', path: 'a.bin' })).resolves.toEqual({
      content: [],
      details: { value: { opened: true } },
    });
    expect(received).toEqual([{ action: 'open', path: 'a.bin' }]);
  });

  it('未知命名空间明确报错', async () => {
    const host = createEvalPreludeHost([binding('dsm', async () => null)]);
    await expect(host.invoke('nope', {})).rejects.toThrow('unknown eval prelude namespace: nope');
  });

  it('重复命名空间与非法绑定在创建时拒绝', () => {
    expect(() =>
      createEvalPreludeHost([
        binding('dsm', async () => null),
        binding('dsm', async () => null),
      ]),
    ).toThrow('duplicate eval prelude namespace: dsm');
    expect(() => createEvalPreludeHost([binding('', async () => null)])).toThrow(
      'eval prelude name is required',
    );
  });

  it('拼接各语言源码时忽略空绑定', () => {
    const host = createEvalPreludeHost([
      binding('dsm', async () => null),
      { name: 'idle', javascript: '', python: '', invoke: async () => null },
    ]);
    expect(host.javascriptSources()).toEqual([{ name: 'dsm', source: '/* js */' }]);
    expect(host.pythonSources()).toEqual([{ name: 'dsm', source: '# py' }]);
  });

  it('绑定抛出错误时保留原始错误信息', async () => {
    const host = createEvalPreludeHost([
      binding('dsm', async () => {
        throw new Error('dsm is disabled in the current session');
      }),
    ]);
    await expect(host.invoke('dsm', {})).rejects.toThrow('dsm is disabled in the current session');
  });
});
