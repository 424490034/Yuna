/**
 * prewalkImplementationGateCore 单测：实现判定矩阵、一次性交接、关闭零改变、与轮内步骤检查共存。
 */

import { runPrewalkSteps } from './prewalkCore';
import {
  classifyPrewalkImplementation,
  createPrewalkImplementationTracker,
  derivePrewalkTouchesNoFiles,
  parsePrewalkImplementationConfig,
  resolvePrewalkWriteTargetKind,
  type PrewalkToolObservation,
} from './prewalkImplementationGateCore';
import {
  clearPrewalkImplementationHandoffs,
  consumePrewalkImplementationHandoff,
  markPrewalkImplementationHandoff,
  resolvePrewalkImplementationHandoffModelId,
} from './prewalkImplementationHandoffStore';

/** 开启配置 */
const ON = { enabled: true };

/** 关闭配置 */
const OFF = { enabled: false };

/** 直接写文件观测 */
function fileWrite(overrides?: Partial<PrewalkToolObservation>): PrewalkToolObservation {
  return {
    toolName: 'write',
    input: { path: 'src/a.ts', content: 'x' },
    ...overrides,
  };
}

describe('parsePrewalkImplementationConfig', () => {
  it('默认关闭，仅严格 true 开启', () => {
    expect(parsePrewalkImplementationConfig(undefined)).toEqual({ enabled: false });
    expect(parsePrewalkImplementationConfig({ enabled: 'yes' })).toEqual({ enabled: false });
    expect(parsePrewalkImplementationConfig({ enabled: true })).toEqual({ enabled: true });
  });
});

describe('resolvePrewalkWriteTargetKind', () => {
  it('按路径 scheme 归类', () => {
    expect(resolvePrewalkWriteTargetKind({ path: 'src/a.ts' }).kind).toBe('file');
    expect(resolvePrewalkWriteTargetKind({ path: 'xd://lsp' }).kind).toBe('xd');
    expect(resolvePrewalkWriteTargetKind({ path: 'agent://task' }).kind).toBe('agent');
    expect(resolvePrewalkWriteTargetKind({ path: 'proc://abc/stdin' }).kind).toBe('proc');
    expect(resolvePrewalkWriteTargetKind({ path: 'out://reply' }).kind).toBe('other');
    expect(resolvePrewalkWriteTargetKind({ path: 'file:///d/a.ts' }).kind).toBe('file');
  });
});

describe('classifyPrewalkImplementation', () => {
  it('直接 edit/write 文件算实现', () => {
    expect(classifyPrewalkImplementation(ON, fileWrite()).isImplementation).toBe(true);
    expect(
      classifyPrewalkImplementation(ON, { toolName: 'edit', input: { path: 'a.ts' } })
        .isImplementation,
    ).toBe(true);
    expect(
      classifyPrewalkImplementation(ON, { toolName: 'openclawApplyPatch', input: { path: 'a.ts' } })
        .isImplementation,
    ).toBe(true);
  });

  it('xd 设备仅 write 档位算实现，exec/read/缺失不算', () => {
    const base: PrewalkToolObservation = { toolName: 'write', input: { path: 'xd://lsp' } };
    expect(
      classifyPrewalkImplementation(ON, { ...base, xdev: { tier: 'write' } }).isImplementation,
    ).toBe(true);
    expect(
      classifyPrewalkImplementation(ON, { ...base, xdev: { tier: 'exec' } }).isImplementation,
    ).toBe(false);
    expect(
      classifyPrewalkImplementation(ON, { ...base, xdev: { tier: 'read' } }).isImplementation,
    ).toBe(false);
    expect(classifyPrewalkImplementation(ON, base).isImplementation).toBe(false);
    // info 只读声明（readOnlyHint）优先于 write 档位：不算实现
    expect(
      classifyPrewalkImplementation(ON, {
        ...base,
        xdev: { tier: 'write', readOnlyHint: true },
      }).isImplementation,
    ).toBe(false);
  });

  it('proc stdin 与 agent 消息不算实现', () => {
    expect(
      classifyPrewalkImplementation(ON, { toolName: 'write', input: { path: 'proc://a/stdin' } })
        .isImplementation,
    ).toBe(false);
    expect(
      classifyPrewalkImplementation(ON, { toolName: 'write', input: { path: 'agent://task' } })
        .isImplementation,
    ).toBe(false);
    expect(
      classifyPrewalkImplementation(ON, { toolName: 'write', input: { path: 'out://reply' } })
        .isImplementation,
    ).toBe(false);
  });

  it('touchesNoFiles 与失败结果不算实现', () => {
    expect(classifyPrewalkImplementation(ON, fileWrite({ touchesNoFiles: true })).isImplementation).toBe(
      false,
    );
    expect(classifyPrewalkImplementation(ON, fileWrite({ isError: true })).isImplementation).toBe(false);
  });

  it('关闭时零改变（即使写文件也不触发）', () => {
    expect(classifyPrewalkImplementation(OFF, fileWrite()).isImplementation).toBe(false);
  });

  it('非写类工具不算实现', () => {
    expect(
      classifyPrewalkImplementation(ON, { toolName: 'read', input: { path: 'a.ts' } }).isImplementation,
    ).toBe(false);
  });
});

describe('createPrewalkImplementationTracker', () => {
  it('同一轮只触发一次交接', () => {
    const tracker = createPrewalkImplementationTracker(ON);
    expect(tracker.observe([fileWrite()])).toEqual({ handoff: true, reason: '直接 edit/write 文件' });
    expect(tracker.observe([fileWrite()])).toEqual({ handoff: false });
    expect(tracker.fired()).toBe(true);
  });

  it('未命中不触发，reset 后重新可触发', () => {
    const tracker = createPrewalkImplementationTracker(ON);
    expect(tracker.observe([{ toolName: 'read', input: { path: 'a.ts' } }]).handoff).toBe(false);
    expect(tracker.fired()).toBe(false);
    expect(tracker.observe([fileWrite()]).handoff).toBe(true);
    tracker.reset();
    expect(tracker.observe([fileWrite()]).handoff).toBe(true);
  });

  it('关闭时恒不触发', () => {
    const tracker = createPrewalkImplementationTracker(OFF);
    expect(tracker.observe([fileWrite()]).handoff).toBe(false);
    expect(tracker.fired()).toBe(false);
  });

  it('与轮内步骤检查组合：两者独立执行互不干扰', async () => {
    const checkpoint = await runPrewalkSteps({
      config: { enabled: true, steps: [], stepTimeoutMs: 500 },
      context: {
        threadId: 't-1',
        modelId: 'm-1',
        vendorId: 'v-1',
        entries: [],
        sendMessages: [],
        systemText: '',
        contextWindowTokens: 1000,
        maxOutputTokens: 100,
      },
    });
    const tracker = createPrewalkImplementationTracker(ON);
    expect(tracker.observe([fileWrite()]).handoff).toBe(true);
    expect(checkpoint.threadId).toBe('t-1');
    expect(checkpoint.steps).toEqual([]);
  });
});

describe('derivePrewalkTouchesNoFiles', () => {
  it('计划/协调工具与非文件目标视为未触碰文件', () => {
    expect(derivePrewalkTouchesNoFiles({ toolName: 'TodoWrite' })).toBe(true);
    expect(derivePrewalkTouchesNoFiles({ toolName: 'exit_plan_mode' })).toBe(true);
    expect(
      derivePrewalkTouchesNoFiles({ toolName: 'write', input: { path: 'agent://task' } }),
    ).toBe(true);
  });

  it('直接写文件目标不算未触碰文件', () => {
    expect(
      derivePrewalkTouchesNoFiles({ toolName: 'write', input: { path: 'src/a.ts' } }),
    ).toBe(false);
    expect(
      derivePrewalkTouchesNoFiles({ toolName: 'edit', input: { path: 'file:///d/a.ts' } }),
    ).toBe(false);
    expect(
      derivePrewalkTouchesNoFiles({ toolName: 'write', input: { path: 'xd://lsp' } }),
    ).toBe(false);
  });

  it('xd write 档组合不被 touchesNoFiles 短路', () => {
    const observation: PrewalkToolObservation = {
      toolName: 'write',
      input: { path: 'xd://lsp' },
      xdev: { tier: 'write' },
      touchesNoFiles: derivePrewalkTouchesNoFiles({
        toolName: 'write',
        input: { path: 'xd://lsp' },
      }),
    };
    expect(classifyPrewalkImplementation(ON, observation).isImplementation).toBe(true);
  });
});

describe('轮次级实现交接（计划模式不覆盖）', () => {
  beforeEach(() => {
    clearPrewalkImplementationHandoffs();
  });

  it('计划工具不触发，文件写入触发一次并可在下一轮消费', () => {
    const tracker = createPrewalkImplementationTracker(ON);
    const planObservation: PrewalkToolObservation = {
      toolName: 'TodoWrite',
      touchesNoFiles: derivePrewalkTouchesNoFiles({ toolName: 'TodoWrite' }),
    };
    expect(tracker.observe([planObservation]).handoff).toBe(false);
    const writeObservation: PrewalkToolObservation = {
      ...fileWrite(),
      touchesNoFiles: derivePrewalkTouchesNoFiles({
        toolName: 'write',
        input: { path: 'src/a.ts' },
      }),
    };
    expect(tracker.observe([writeObservation])).toMatchObject({ handoff: true });
    markPrewalkImplementationHandoff('thread-1', 'direct write');
    expect(consumePrewalkImplementationHandoff('thread-1').consumed).toBe(true);
    expect(consumePrewalkImplementationHandoff('thread-1').consumed).toBe(false);
  });

  it('交接待办按线程隔离（主轮语义），其他线程不会读到', () => {
    markPrewalkImplementationHandoff('thread-a', 'direct write');
    expect(consumePrewalkImplementationHandoff('thread-b').consumed).toBe(false);
    expect(consumePrewalkImplementationHandoff('thread-a').consumed).toBe(true);
  });

  it('plan 模式不覆盖用户模型选择，chat 模式才生效', () => {
    expect(
      resolvePrewalkImplementationHandoffModelId({
        consumed: true,
        enabled: true,
        mode: 'plan',
        implementModelId: 'impl-model',
      }),
    ).toBeUndefined();
    expect(
      resolvePrewalkImplementationHandoffModelId({
        consumed: true,
        enabled: true,
        mode: 'chat',
        implementModelId: 'impl-model',
      }),
    ).toBe('impl-model');
    expect(
      resolvePrewalkImplementationHandoffModelId({
        consumed: false,
        enabled: true,
        implementModelId: 'impl-model',
      }),
    ).toBeUndefined();
  });
});
