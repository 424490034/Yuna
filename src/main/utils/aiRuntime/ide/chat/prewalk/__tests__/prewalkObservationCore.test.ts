/**
 * @jest-environment node
 */
// info L10 工具结果归一与实现判定联动测试：exec tier / proc stdin / touchesNoFiles 不误切模型
import {
  classifyPrewalkImplementation,
  createPrewalkImplementationTracker,
} from '../prewalkImplementationGateCore';
import { buildPrewalkObservations } from '../prewalkObservationCore';

/** 开关开启 */
const ON = { enabled: true };

/** 永远不失败的失败判定 */
const noError = (): boolean => false;

describe('buildPrewalkObservations', () => {
  it('直接写文件观测可触发实现交接', () => {
    const observations = buildPrewalkObservations(
      [{ toolCallId: 'tc-1', toolName: 'write', input: { path: 'src/a.ts' } }],
      { isError: noError },
    );
    expect(observations).toHaveLength(1);
    expect(observations[0]).toMatchObject({
      toolName: 'write',
      toolCallId: 'tc-1',
      touchesNoFiles: false,
      isError: false,
    });
    expect(classifyPrewalkImplementation(ON, observations[0]).isImplementation).toBe(true);
  });

  it('exec tier 设备不切换模型（与直接 bash 一致）', () => {
    const xdev = new Map([['tc-exec', { tier: 'exec' as const }]]);
    const observations = buildPrewalkObservations(
      [{ toolCallId: 'tc-exec', toolName: 'write', input: { path: 'xd://test-runner' } }],
      { isError: noError, takeXdev: (id) => xdev.get(id) },
    );
    expect(observations[0]).toMatchObject({ xdev: { tier: 'exec' }, touchesNoFiles: false });
    expect(classifyPrewalkImplementation(ON, observations[0]).isImplementation).toBe(false);
  });

  it('proc stdin 目标视为未触碰文件，不触发交接', () => {
    const observations = buildPrewalkObservations(
      [{ toolCallId: 'tc-proc', toolName: 'write', input: { path: 'proc://svc/stdin' } }],
      { isError: noError },
    );
    expect(observations[0].touchesNoFiles).toBe(true);
    expect(classifyPrewalkImplementation(ON, observations[0]).isImplementation).toBe(false);
  });

  it('失败结果与计划工具批次均不触发交接', () => {
    const tracker = createPrewalkImplementationTracker(ON);
    const observations = buildPrewalkObservations(
      [
        { toolCallId: 'tc-todo', toolName: 'TodoWrite', input: { todos: [] } },
        { toolCallId: 'tc-bash', toolName: 'bash', input: { command: 'ls' } },
      ],
      {
        // info 只有写文件失败：失败结果不得触发
        isError: (output) => (output as { isError?: boolean } | undefined)?.isError === true,
      },
    );
    expect(tracker.observe(observations).handoff).toBe(false);
    expect(tracker.fired()).toBe(false);
  });

  it('write tier 设备仍可触发一次交接', () => {
    const xdev = new Map([['tc-write', { tier: 'write' as const }]]);
    const observations = buildPrewalkObservations(
      [{ toolCallId: 'tc-write', toolName: 'write', input: { path: 'xd://lsp' } }],
      { isError: noError, takeXdev: (id) => xdev.get(id) },
    );
    expect(classifyPrewalkImplementation(ON, observations[0]).isImplementation).toBe(true);
  });
});
