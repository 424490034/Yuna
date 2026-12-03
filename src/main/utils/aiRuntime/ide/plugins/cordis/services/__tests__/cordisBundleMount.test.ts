/**
 * @jest-environment node
 */
/**
 * cordisBundleMount 用例：行挂载引擎（崩溃隔离 / 标记透传 / 统计）。
 */
import type { Context } from '@deepseek-ai/cordis';

import { mountBundleRows } from '../cordisBundleMount';

/** 构造带 recorder Loader 的伪根 Context */
function makeCtxWithLoader(recorder: {
  created: Array<Record<string, unknown>>;
}): Context {
  const loader = {
    async create(entry: unknown): Promise<string> {
      recorder.created.push(entry as Record<string, unknown>);
      const id = (entry as { id?: string }).id ?? 'generated';
      return id;
    },
    async await(): Promise<void> {},
  };
  return { loader } as unknown as Context;
}

describe('mountBundleRows', () => {
  it('逐行创建条目：id/name/config/disabled 标记透传', async () => {
    const recorder = { created: [] as Array<Record<string, unknown>> };
    const ctx = makeCtxWithLoader(recorder);
    const result = await mountBundleRows(ctx, [
      { id: 'llm', name: '@deepseek-ai/dsh-llm' },
      { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: { provider: 'deepseek' } },
      { id: 'plugin-manager', name: '@deepseek-ai/dsh-plugin-manager', disabled: { __jsExpr: '!ctx.get(\'x\')' } },
    ]);
    expect(result.created).toEqual(['llm', 'agent-default-model', 'plugin-manager']);
    expect(result.failed).toEqual([]);
    expect(recorder.created[0]).toEqual({ id: 'llm', name: '@deepseek-ai/dsh-llm' });
    expect(recorder.created[1]).toEqual({
      id: 'agent-default-model',
      name: '@deepseek-ai/dsh-agent-default-model',
      config: { provider: 'deepseek' },
    });
    expect(recorder.created[2]).toEqual({
      id: 'plugin-manager',
      name: '@deepseek-ai/dsh-plugin-manager',
      disabled: { __jsExpr: '!ctx.get(\'x\')' },
    });
  });

  it('单行失败崩溃隔离：失败原因入统计，其余行继续挂载', async () => {
    const recorder = {
      created: [] as Array<Record<string, unknown>>,
    };
    const ctx = {
      loader: {
        async create(entry: unknown): Promise<string> {
          if ((entry as { id?: string }).id === 'boom') {
            throw new Error('module not found');
          }
          recorder.created.push(entry as Record<string, unknown>);
          return (entry as { id?: string }).id ?? 'generated';
        },
        async await(): Promise<void> {},
      },
    } as unknown as Context;
    const result = await mountBundleRows(ctx, [
      { id: 'boom', name: '@deepseek-ai/dsh-missing' },
      { id: 'llm', name: '@deepseek-ai/dsh-llm' },
    ]);
    expect(result.failed).toEqual([{ id: 'boom', reason: 'module not found' }]);
    expect(result.created).toEqual(['llm']);
  });

  it('Loader 服务缺席时整体抛错（启动失败不静默）', async () => {
    await expect(mountBundleRows({} as Context, [])).rejects.toThrow('loader service not available');
  });
});
