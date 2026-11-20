// info 计划角色模型迁移单测：进出目标、流式延后、失败回退与记录
import {
  applyPlanModelOutcomeToThreadState,
  resolvePlanModelTransition,
  runPlanModelTransition,
} from '../planModelTransitionCore';

describe('resolvePlanModelTransition', () => {
  it('进入计划模式时切到计划模型并记录回退目标', () => {
    expect(
      resolvePlanModelTransition({
        phase: 'enter',
        currentModelId: 'session-model',
        planModelId: 'plan-model',
        isStreaming: false,
      }),
    ).toEqual({
      kind: 'switch',
      targetModelId: 'plan-model',
      restoreModelId: 'session-model',
      deferred: false,
    });
  });

  it('进入计划模式时已在计划模型则不切换', () => {
    expect(
      resolvePlanModelTransition({
        phase: 'enter',
        currentModelId: 'plan-model',
        planModelId: 'plan-model',
        isStreaming: false,
      }),
    ).toEqual({ kind: 'none', reason: 'already-current' });
  });

  it('未配置计划模型时无迁移', () => {
    expect(
      resolvePlanModelTransition({
        phase: 'enter',
        currentModelId: 'session-model',
        isStreaming: false,
      }),
    ).toEqual({ kind: 'none', reason: 'no-plan-model' });
  });

  it('流式中返回延后切换，避免打断当前轮', () => {
    expect(
      resolvePlanModelTransition({
        phase: 'enter',
        currentModelId: 'session-model',
        planModelId: 'plan-model',
        isStreaming: true,
      }),
    ).toEqual({
      kind: 'switch',
      targetModelId: 'plan-model',
      restoreModelId: 'session-model',
      deferred: true,
    });
  });

  it('退出计划模式恢复进入前的会话模型', () => {
    expect(
      resolvePlanModelTransition({
        phase: 'exit',
        currentModelId: 'plan-model',
        previousModelId: 'session-model',
        isStreaming: false,
      }),
    ).toEqual({
      kind: 'switch',
      targetModelId: 'session-model',
      deferred: false,
    });
  });

  it('退出计划模式但无历史会话模型时无迁移', () => {
    expect(
      resolvePlanModelTransition({
        phase: 'exit',
        currentModelId: 'plan-model',
        isStreaming: false,
      }),
    ).toEqual({ kind: 'none', reason: 'no-previous-model' });
  });
});

describe('runPlanModelTransition', () => {
  it('立即切换成功时返回生效模型', async () => {
    const switchModel = jest.fn(async () => undefined);
    const outcome = await runPlanModelTransition({
      transition: {
        kind: 'switch',
        targetModelId: 'plan-model',
        restoreModelId: 'session-model',
        deferred: false,
      },
      switchModel,
    });
    expect(outcome).toEqual({
      applied: true,
      deferred: false,
      modelId: 'plan-model',
    });
    expect(switchModel).toHaveBeenCalledWith('plan-model');
  });

  it('延后切换不调用切换函数', async () => {
    const switchModel = jest.fn(async () => undefined);
    const outcome = await runPlanModelTransition({
      transition: {
        kind: 'switch',
        targetModelId: 'plan-model',
        restoreModelId: 'session-model',
        deferred: true,
      },
      switchModel,
    });
    expect(outcome).toEqual({
      applied: false,
      deferred: true,
      modelId: 'plan-model',
    });
    expect(switchModel).not.toHaveBeenCalled();
  });

  it('切换失败时回退原模型并记录错误', async () => {
    const switchModel = jest
      .fn<Promise<void>, [string]>()
      .mockRejectedValueOnce(new Error('无可用凭据'))
      .mockResolvedValueOnce(undefined);
    const log = jest.fn();
    const outcome = await runPlanModelTransition({
      transition: {
        kind: 'switch',
        targetModelId: 'plan-model',
        restoreModelId: 'session-model',
        deferred: false,
      },
      switchModel,
      log,
    });
    expect(outcome).toEqual({
      applied: false,
      deferred: false,
      modelId: 'session-model',
      error: '无可用凭据',
    });
    expect(switchModel).toHaveBeenNthCalledWith(1, 'plan-model');
    expect(switchModel).toHaveBeenNthCalledWith(2, 'session-model');
    expect(log).toHaveBeenCalledWith('计划模型切换失败，回退原模型：无可用凭据');
  });

  it('无回退目标时返回失败原因', async () => {
    const outcome = await runPlanModelTransition({
      transition: {
        kind: 'switch',
        targetModelId: 'plan-model',
        deferred: false,
      },
      switchModel: async () => {
        throw new Error('模型条目不存在');
      },
    });
    expect(outcome).toEqual({
      applied: false,
      deferred: false,
      error: '模型条目不存在',
    });
  });

  it('无迁移决策时直接返回', async () => {
    const switchModel = jest.fn(async () => undefined);
    const outcome = await runPlanModelTransition({
      transition: { kind: 'none', reason: 'no-plan-model' },
      switchModel,
    });
    expect(outcome).toEqual({ applied: false, deferred: false });
    expect(switchModel).not.toHaveBeenCalled();
  });
});

describe('applyPlanModelOutcomeToThreadState', () => {
  it('进入计划切换成功：记录进入前模型并落计划模型', () => {
    expect(
      applyPlanModelOutcomeToThreadState({
        phase: 'enter',
        currentModelId: 'session-model',
        outcome: { applied: true, deferred: false, modelId: 'plan-model' },
      }),
    ).toEqual({ modelId: 'plan-model', previousModelId: 'session-model' });
  });

  it('进入计划流式延后：保持当前模型但先记录回退目标', () => {
    expect(
      applyPlanModelOutcomeToThreadState({
        phase: 'enter',
        currentModelId: 'session-model',
        outcome: { applied: false, deferred: true, modelId: 'plan-model' },
      }),
    ).toEqual({ modelId: 'session-model', previousModelId: 'session-model' });
  });

  it('进入计划切换失败：保持会话模型并记录回退目标', () => {
    expect(
      applyPlanModelOutcomeToThreadState({
        phase: 'enter',
        currentModelId: 'session-model',
        outcome: { applied: false, deferred: false, error: '模型不可用' },
      }),
    ).toEqual({ modelId: 'session-model', previousModelId: 'session-model' });
  });

  it('退出计划恢复成功：清空进入前模型记录', () => {
    expect(
      applyPlanModelOutcomeToThreadState({
        phase: 'exit',
        currentModelId: 'plan-model',
        previousModelId: 'session-model',
        outcome: { applied: true, deferred: false, modelId: 'session-model' },
      }),
    ).toEqual({ modelId: 'session-model' });
  });

  it('退出计划恢复失败：保留原记录供下次重试', () => {
    expect(
      applyPlanModelOutcomeToThreadState({
        phase: 'exit',
        currentModelId: 'plan-model',
        previousModelId: 'session-model',
        outcome: { applied: false, deferred: false, error: '模型不可用' },
      }),
    ).toEqual({ modelId: 'plan-model', previousModelId: 'session-model' });
  });

  it('退出计划时已在恢复目标模型：清空记录且保持当前模型', () => {
    expect(
      applyPlanModelOutcomeToThreadState({
        phase: 'exit',
        currentModelId: 'session-model',
        previousModelId: 'session-model',
        outcome: { applied: false, deferred: false },
      }),
    ).toEqual({ modelId: 'session-model' });
  });

  it('退出计划流式延后：保持计划模型与回退记录', () => {
    expect(
      applyPlanModelOutcomeToThreadState({
        phase: 'exit',
        currentModelId: 'plan-model',
        previousModelId: 'session-model',
        outcome: { applied: false, deferred: true, modelId: 'session-model' },
      }),
    ).toEqual({ modelId: 'plan-model', previousModelId: 'session-model' });
  });
});
