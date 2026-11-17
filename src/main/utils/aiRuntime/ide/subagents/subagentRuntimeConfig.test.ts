/**
 * subagentRuntimeConfig.test — 子代理 runtime 配置归一测试
 * 覆盖：完整字段归一 / 缺省默认 / 非法值收敛 / 扁平旧字段回退
 */

import { normalizeSubagentRuntime } from './subagentRuntimeConfig';

describe('normalizeSubagentRuntime', () => {
  it('完整 runtime 字段归一（去空白、去重、枚举收敛）', () => {
    const runtime = normalizeSubagentRuntime({
      slug: ' code-reviewer ',
      whenToCall: ' 需要审查代码时 ',
      callableAsSubagent: false,
      apiCallable: true,
      permissionMode: 'plan',
      envVars: { FOO: '1', 'BAD KEY': 'x', NUM: 2 },
      maxTurns: 12.9,
      planModelRef: ' plan-m ',
      smallModelRef: ' small-m ',
      mcps: [' git ', 'git', ''],
      disabledTools: ['write', ' write ', ''],
      avatar: '🔍',
      heartbeatEnabled: true,
      heartbeatInterval: 15.7,
      memory: {
        lastMessages: 20,
        workingMemory: false,
        observationalMemory: true,
        semanticRecall: true,
      },
    });

    expect(runtime).toEqual({
      slug: 'code-reviewer',
      whenToCall: '需要审查代码时',
      callableAsSubagent: false,
      apiCallable: true,
      permissionMode: 'plan',
      envVars: { FOO: '1' },
      maxTurns: 12,
      planModelRef: 'plan-m',
      smallModelRef: 'small-m',
      mcps: ['git'],
      disabledTools: ['write'],
      avatar: '🔍',
      heartbeatEnabled: true,
      heartbeatInterval: 15,
      accountPool: null,
      memory: {
        lastMessages: 20,
        workingMemory: false,
        observationalMemory: true,
        semanticRecall: true,
      },
    });
  });

  it('缺失字段按安全默认值补齐（不放宽权限）', () => {
    expect(normalizeSubagentRuntime(undefined)).toEqual({
      slug: '',
      whenToCall: '',
      callableAsSubagent: true,
      apiCallable: false,
      permissionMode: 'default',
      envVars: {},
      maxTurns: null,
      planModelRef: null,
      smallModelRef: null,
      mcps: [],
      disabledTools: [],
      avatar: '🤖',
      heartbeatEnabled: false,
      heartbeatInterval: null,
      accountPool: null,
      memory: null,
    });
  });

  it('账户池引用去空白并保留缺省 null', () => {
    expect(normalizeSubagentRuntime({ accountPool: ' w5m-pool ' }).accountPool).toBe('w5m-pool');
    expect(normalizeSubagentRuntime({}).accountPool).toBeNull();
  });

  it('非法权限模式/轮次/心跳间隔收敛到安全默认', () => {
    const runtime = normalizeSubagentRuntime({
      permissionMode: 'AUTO',
      maxTurns: -3,
      heartbeatInterval: -1,
    });
    expect(runtime.permissionMode).toBe('default');
    expect(runtime.maxTurns).toBeNull();
    expect(runtime.heartbeatInterval).toBeNull();
  });

  it('runtime 缺失时回退读取扁平旧字段', () => {
    const runtime = normalizeSubagentRuntime(undefined, {
      whenToCall: '扁平时机',
      disabledTools: ['bash'],
      maxTurns: 8,
    });
    expect(runtime.whenToCall).toBe('扁平时机');
    expect(runtime.disabledTools).toEqual(['bash']);
    expect(runtime.maxTurns).toBe(8);
  });
});
