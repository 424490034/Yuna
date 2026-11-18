// info 运行时自检测试：Node 版本判定与关键依赖解析缺口

import { evaluateNodeRuntime, evaluateRuntimeDependencies, MIN_NODE_MAJOR } from '../runtimeCore';

describe('evaluateNodeRuntime', () => {
  it('满足最低主版本时通过并带版本证据', () => {
    const outcome = evaluateNodeRuntime({ node: `${MIN_NODE_MAJOR}.1.0`, electron: '42.0.0' });
    expect(outcome.status).toBe('pass');
    expect(outcome.evidence).toEqual(
      expect.arrayContaining([
        { key: 'node', value: `${MIN_NODE_MAJOR}.1.0`, dataClass: 'public' },
        { key: 'electron', value: '42.0.0', dataClass: 'public' },
      ]),
    );
  });

  it('低于最低主版本时失败并给出可操作原因', () => {
    const outcome = evaluateNodeRuntime({ node: `${MIN_NODE_MAJOR - 1}.9.0`, electron: '30.0.0' });
    expect(outcome).toMatchObject({
      status: 'fail',
      attribution: 'user-fixable',
      detail: { variant: 'outdated', params: { current: `${MIN_NODE_MAJOR - 1}.9.0`, minimum: MIN_NODE_MAJOR } },
    });
  });

  it('版本号不可解析时告警而非误判通过', () => {
    const outcome = evaluateNodeRuntime({ node: 'unknown' });
    expect(outcome).toMatchObject({ status: 'warn', detail: { variant: 'unknown-version' } });
  });
});

describe('evaluateRuntimeDependencies', () => {
  it('全部模块可解析时通过', async () => {
    const resolved: string[] = [];
    const outcome = await evaluateRuntimeDependencies((id) => {
      resolved.push(id);
    });
    expect(outcome.status).toBe('pass');
    expect(resolved.length).toBeGreaterThan(0);
  });

  it('模块缺失时失败并列出缺失模块', async () => {
    const outcome = await evaluateRuntimeDependencies((id) => {
      if (id === 'better-sqlite3') throw new Error('Cannot find module');
    });
    expect(outcome).toMatchObject({
      status: 'fail',
      attribution: 'app-bug',
      detail: { variant: 'missing-modules', params: { count: 1 } },
    });
    expect(outcome.evidence).toEqual(
      expect.arrayContaining([{ key: 'module', value: 'better-sqlite3', dataClass: 'public' }]),
    );
  });
});
