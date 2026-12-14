/**
 * loopChatBridge 单测 — /loop 轮末驱动接线
 * 覆盖：/loop 启动（含上限）→ 轮末自动续 → 上限停止；/loop stop/status；
 * 失败/中止轮停轮；chat-in-flight 短重试；派发失败停轮兜底；
 * while/until 条件模式（注入 fake runner，禁真实 shell 调用）。
 * 全程注入 fake 通道，不起真实轮次。
 */

import { LOOP_DEFAULT_MAX_ROUNDS, LOOP_INTER_TURN_DELAY_MS } from '../loopCommandRuntime';
import {
  type LoopChatBridgeDeps,
  adoptLoopBody,
  describeLoopStatus,
  handleLoopCommand,
  loopMachine,
  settleLoopTurn,
} from '../loopChatBridge';
import type { LoopConditionVerdict } from '../loopConditionRunner';

/** 构造录制型依赖（startTurn 调用记录外露便于断言） */
function makeDeps(): LoopChatBridgeDeps & {
  started: Array<{ threadId: string; text: string }>;
  results: string[];
  events: Array<Record<string, unknown>>;
} {
  const started: Array<{ threadId: string; text: string }> = [];
  const results: string[] = [];
  const events: Array<Record<string, unknown>> = [];
  return {
    started,
    results,
    events,
    threadExists: () => true,
    startTurn: (threadId, text) => {
      started.push({ threadId, text });
      return { ok: true };
    },
    appendResult: (_threadId, text) => {
      results.push(text);
    },
    pushEvent: (payload) => {
      events.push(payload);
    },
  };
}

/** 冲刷微任务链（fake runner 解析后轮末推进落地） */
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('handleLoopCommand 启动与子命令', () => {
  it('带提示词启动：锁定循环体并立即派发首轮', () => {
    const deps = makeDeps();
    const res = handleLoopCommand(deps, 't1', '巡检 日志');
    expect(res.ok).toBe(true);
    const state = loopMachine().getState('t1');
    expect(state?.status).toBe('running');
    expect(state?.prompt).toBe('巡检 日志');
    expect(deps.started).toEqual([{ threadId: 't1', text: '巡检 日志' }]);
    expect(deps.events[0]).toMatchObject({ type: 'loop_state', threadId: 't1', status: 'running', round: 0 });
  });

  it('启动事件携带轮数上限（loop_state 聚合形状）', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't-limit', '2 修复测试');
    expect(deps.events[0]).toMatchObject({ type: 'loop_state', status: 'running', round: 0, maxRounds: 2 });
  });

  it('带轮数上限启动：上限写入运行态', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't2', '3 修复测试');
    expect(loopMachine().getState('t2')?.limit?.maxRounds).toBe(3);
  });

  it('无参启动进入 armed 并提示发送循环体', () => {
    const deps = makeDeps();
    const res = handleLoopCommand(deps, 't3', '');
    expect(res.ok).toBe(true);
    expect(loopMachine().getState('t3')?.status).toBe('armed');
    expect(deps.started).toHaveLength(0);
    expect(deps.results[0]).toContain('循环体');
  });

  it('非法上限参数回显用法并拒绝', () => {
    const deps = makeDeps();
    const res = handleLoopCommand(deps, 't4', '-1 x');
    expect(res.ok).toBe(false);
    expect(res.error).toBe('loop-args-invalid');
    expect(deps.results[0]).toContain('用法');
  });

  it('线程不存在拒绝启动', () => {
    const deps = makeDeps();
    deps.threadExists = () => false;
    const res = handleLoopCommand(deps, 't-none', 'x');
    expect(res).toEqual({ ok: false, error: 'thread-not-found' });
  });

  it('首轮派发被拒时回滚状态', () => {
    const deps = makeDeps();
    deps.startTurn = () => ({ ok: false, error: 'chat-in-flight' });
    const res = handleLoopCommand(deps, 't5', 'x');
    expect(res.ok).toBe(false);
    expect(loopMachine().getState('t5')).toBeNull();
  });

  it('已启用时裸 /loop 关闭循环（开关语义）', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't-toggle', '巡检');
    const res = handleLoopCommand(deps, 't-toggle', '');
    expect(res.ok).toBe(true);
    expect(loopMachine().getState('t-toggle')).toBeNull();
    expect(deps.results.some((text) => text.includes('已关闭'))).toBe(true);
    expect(deps.events.some((event) => event.type === 'loop_state' && event.status === undefined)).toBe(true);
  });

  it('已启用时 /loop <prompt> 替换循环体（暂停态立即派发）', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't-replace', '旧体');
    settleLoopTurn(deps, 't-replace', 'aborted', Date.now());
    expect(loopMachine().getState('t-replace')?.status).toBe('paused');
    const res = handleLoopCommand(deps, 't-replace', '新体');
    expect(res.ok).toBe(true);
    const state = loopMachine().getState('t-replace');
    expect(state?.status).toBe('running');
    expect(state?.prompt).toBe('新体');
    expect(deps.started[deps.started.length - 1]).toEqual({ threadId: 't-replace', text: '新体' });
    expect(deps.results.some((text) => text.includes('已替换'))).toBe(true);
  });

  it('运行中 /loop <prompt> 替换循环体：仅替换，下一轮派发新体', () => {
    jest.useFakeTimers();
    try {
      const deps = makeDeps();
      handleLoopCommand(deps, 't-replace-run', '旧体');
      expect(deps.started).toHaveLength(1);
      // info 轮末已排下一轮（此刻仍捕获旧体），随后换体应在下一轮派发时生效
      settleLoopTurn(deps, 't-replace-run', 'completed', Date.now());
      const res = handleLoopCommand(deps, 't-replace-run', '新体');
      expect(res.ok).toBe(true);
      expect(loopMachine().getState('t-replace-run')?.prompt).toBe('新体');
      expect(deps.started).toHaveLength(1);
      expect(deps.results.some((text) => text.includes('当前轮结束后'))).toBe(true);
      jest.advanceTimersByTime(LOOP_INTER_TURN_DELAY_MS + 10);
      expect(deps.started).toHaveLength(2);
      expect(deps.started[1]).toEqual({ threadId: 't-replace-run', text: '新体' });
    } finally {
      jest.useRealTimers();
    }
  });

  it('条件评估期间换体：评估结论仍生效，下一轮派发新体', async () => {
    jest.useFakeTimers();
    try {
      const deps = makeDeps();
      const evalHolder: { resolve?: (verdict: LoopConditionVerdict) => void } = {};
      deps.evaluateCondition = () =>
        new Promise<LoopConditionVerdict>((resolve) => {
          evalHolder.resolve = resolve;
        });
      handleLoopCommand(deps, 't-cond-replace', 'while check 旧体');
      settleLoopTurn(deps, 't-cond-replace', 'completed', Date.now());
      handleLoopCommand(deps, 't-cond-replace', '新体');
      evalHolder.resolve?.({ kind: 'continue' });
      await flushMicrotasks();
      jest.advanceTimersByTime(LOOP_INTER_TURN_DELAY_MS + 10);
      expect(deps.started[deps.started.length - 1]).toEqual({ threadId: 't-cond-replace', text: '新体' });
      expect(loopMachine().getState('t-cond-replace')?.status).toBe('running');
    } finally {
      jest.useRealTimers();
    }
  });


  it('已启用时带新上限/条件 → 拒绝并要求先关闭', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't-bound', '巡检');
    const res = handleLoopCommand(deps, 't-bound', '5 新体');
    expect(res.ok).toBe(false);
    expect(res.error).toBe('loop-already-active');
    expect(deps.results.some((text) => text.includes('先执行 /loop 关闭'))).toBe(true);
    expect(loopMachine().getState('t-bound')?.prompt).toBe('巡检');
  });

  it('派发每轮推送 loop_round_dispatched（渲染层重挂流式路由与停止键）', () => {
    jest.useFakeTimers();
    try {
      const deps = makeDeps();
      handleLoopCommand(deps, 't-dispatch-event', '巡检');
      expect(deps.events.filter((event) => event.type === 'loop_round_dispatched')).toHaveLength(1);
      settleLoopTurn(deps, 't-dispatch-event', 'completed', Date.now());
      jest.advanceTimersByTime(LOOP_INTER_TURN_DELAY_MS + 10);
      expect(deps.events.filter((event) => event.type === 'loop_round_dispatched')).toHaveLength(2);
      expect(deps.events.filter((event) => event.type === 'loop_round_dispatched')[1]).toMatchObject({
        threadId: 't-dispatch-event',
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('双腿路径：暂停恢复派发同样推送 loop_round_dispatched', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't-dispatch-resume', '旧体');
    settleLoopTurn(deps, 't-dispatch-resume', 'aborted', Date.now());
    const before = deps.events.filter((event) => event.type === 'loop_round_dispatched').length;
    handleLoopCommand(deps, 't-dispatch-resume', '新体');
    expect(deps.events.filter((event) => event.type === 'loop_round_dispatched').length).toBe(before + 1);
  });


  it('adoptLoopBody：armed 首条提交成为循环体，运行中不换体', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't-adopt', '');
    expect(loopMachine().getState('t-adopt')?.status).toBe('armed');
    const adopted = adoptLoopBody('t-adopt', '巡检');
    expect(adopted.adopted).toBe(true);
    expect(loopMachine().getState('t-adopt')?.prompt).toBe('巡检');
    const whileRunning = adoptLoopBody('t-adopt', '插话');
    expect(whileRunning.adopted).toBe(false);
    expect(loopMachine().getState('t-adopt')?.prompt).toBe('巡检');
  });

  it('stop 停止循环并回显已完成轮数', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't6', '巡检');
    loopMachine().onTurnSettled('t6', 'completed', Date.now());
    const res = handleLoopCommand(deps, 't6', 'stop');
    expect(res.ok).toBe(true);
    expect(loopMachine().getState('t6')).toBeNull();
    expect(deps.results.some((text) => text.includes('已停止'))).toBe(true);
  });

  it('stop 无循环时提示无运行中循环', () => {
    const deps = makeDeps();
    const res = handleLoopCommand(deps, 't-none-loop', 'stop');
    expect(res.ok).toBe(true);
    expect(deps.results[0]).toContain('没有运行中的循环');
  });

  it('status 回显运行态摘要', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't7', '2 巡检');
    handleLoopCommand(deps, 't7', 'status');
    expect(deps.results[deps.results.length - 1]).toContain('巡检');
    expect(describeLoopStatus('t-none-loop')).toContain('没有运行中的循环');
  });
});

describe('settleLoopTurn 轮末驱动', () => {
  it('未启动线程轮末零扰动', () => {
    const deps = makeDeps();
    settleLoopTurn(deps, 't-none', 'completed', Date.now());
    expect(deps.started).toHaveLength(0);
    expect(deps.results).toHaveLength(0);
  });

  it('completed 轮末自动续：延迟一拍后派发下一轮循环体', () => {
    jest.useFakeTimers();
    try {
      const deps = makeDeps();
      handleLoopCommand(deps, 't10', '巡检');
      expect(deps.started).toHaveLength(1);
      settleLoopTurn(deps, 't10', 'completed', Date.now());
      jest.advanceTimersByTime(LOOP_INTER_TURN_DELAY_MS + 10);
      expect(deps.started).toHaveLength(2);
      expect(deps.started[1]).toEqual({ threadId: 't10', text: '巡检' });
      expect(loopMachine().getState('t10')?.completedRounds).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('轮数上限到达即停轮并回显停止文案', () => {
    jest.useFakeTimers();
    try {
      const deps = makeDeps();
      handleLoopCommand(deps, 't11', '2 巡检');
      settleLoopTurn(deps, 't11', 'completed', Date.now());
      jest.advanceTimersByTime(LOOP_INTER_TURN_DELAY_MS + 10);
      settleLoopTurn(deps, 't11', 'completed', Date.now());
      expect(loopMachine().getState('t11')).toBeNull();
      expect(deps.results.some((text) => text.includes('轮数上限'))).toBe(true);
      // info 停轮推送无 status 的 loop_state（渲染层清除状态行）
      expect(deps.events.some((event) => event.type === 'loop_state' && event.status === undefined)).toBe(true);
      // info 停轮后不再派发
      const count = deps.started.length;
      jest.advanceTimersByTime(LOOP_INTER_TURN_DELAY_MS + 10);
      expect(deps.started).toHaveLength(count);
    } finally {
      jest.useRealTimers();
    }
  });

  it('续轮推送 running 态 loop_state 并推进已完成轮数', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't-round', '巡检');
    settleLoopTurn(deps, 't-round', 'completed', Date.now());
    const last = deps.events[deps.events.length - 1];
    expect(last).toMatchObject({ type: 'loop_state', status: 'running', round: 1 });
  });

  it('失败轮转暂停（保留声明与轮数）并给出暂停文案', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't12', '巡检');
    settleLoopTurn(deps, 't12', 'failed', Date.now());
    const state = loopMachine().getState('t12');
    expect(state?.status).toBe('paused');
    expect(state?.prompt).toBeUndefined();
    expect(deps.results.some((text) => text.includes('暂停'))).toBe(true);
    expect(deps.events.some((event) => event.type === 'loop_state' && event.status === 'paused')).toBe(true);
  });

  it('中止轮转暂停', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 't13', '巡检');
    settleLoopTurn(deps, 't13', 'aborted', Date.now());
    expect(loopMachine().getState('t13')?.status).toBe('paused');
    expect(deps.results.some((text) => text.includes('中止'))).toBe(true);
  });

  it('chat-in-flight 派发短重试直至通道开放', () => {
    jest.useFakeTimers();
    try {
      const deps = makeDeps();
      handleLoopCommand(deps, 't14', '巡检');
      expect(deps.started).toHaveLength(1);
      // info 轮末派发遭遇通道瞬态不可用：前两次拒绝后放行
      let rejectCount = 0;
      const realStart = deps.startTurn;
      deps.startTurn = (threadId, text) => {
        if (rejectCount < 2) {
          rejectCount += 1;
          return { ok: false, error: 'chat-in-flight' };
        }
        return realStart(threadId, text);
      };
      settleLoopTurn(deps, 't14', 'completed', Date.now());
      jest.advanceTimersByTime(LOOP_INTER_TURN_DELAY_MS + 1_000);
      expect(deps.started).toHaveLength(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('派发持续失败达上限时停轮兜底', () => {
    jest.useFakeTimers();
    try {
      const deps = makeDeps();
      deps.startTurn = () => ({ ok: false, error: 'chat-in-flight' });
      const res = handleLoopCommand(deps, 't15', '巡检');
      expect(res.ok).toBe(false);
      // info 首轮被拒回滚后重新启动（绕过首轮派发拒绝，聚焦轮末重试路径）
      deps.startTurn = (threadId, text) => {
        deps.started.push({ threadId, text });
        return { ok: true };
      };
      handleLoopCommand(deps, 't15', '巡检');
      deps.startTurn = () => ({ ok: false, error: 'chat-in-flight' });
      settleLoopTurn(deps, 't15', 'completed', Date.now());
      jest.advanceTimersByTime(LOOP_INTER_TURN_DELAY_MS + 5_000);
      expect(loopMachine().getState('t15')).toBeNull();
      expect(deps.results.some((text) => text.includes('已停止循环'))).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('条件模式（while/until，fake runner 注入）', () => {
  it('条件模式启动：缺省上限为保守轮数闸，条件写入运行态', () => {
    const deps = makeDeps();
    const res = handleLoopCommand(deps, 'tc0', 'while check 巡检');
    expect(res.ok).toBe(true);
    const state = loopMachine().getState('tc0');
    expect(state?.limit?.maxRounds).toBe(LOOP_DEFAULT_MAX_ROUNDS);
    expect(state?.condition).toEqual({ mode: 'while', command: 'check' });
    expect(state?.prompt).toBe('巡检');
    expect(deps.started[0]?.text).toBe('巡检');
    expect(deps.results[0]).toContain('条件模式');
  });

  it('until 条件与条件无提示词（armed 待循环体）', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 'tc-armed', 'until check');
    const state = loopMachine().getState('tc-armed');
    expect(state?.status).toBe('armed');
    expect(state?.condition).toEqual({ mode: 'until', command: 'check' });
    expect(deps.results[0]).toContain('条件模式');
  });

  it('复合形态：显式轮数作为条件模式熔断上限', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 'tc1', '2 while check 修复');
    expect(loopMachine().getState('tc1')?.limit?.maxRounds).toBe(2);
  });

  it('status 回显条件行', () => {
    const deps = makeDeps();
    handleLoopCommand(deps, 'tc-status', 'while check 巡检');
    handleLoopCommand(deps, 'tc-status', 'status');
    expect(deps.results[deps.results.length - 1]).toContain('while `check`');
  });

  it('轮末条件成立 → 评估后续轮派发', async () => {
    jest.useFakeTimers();
    try {
      const deps = makeDeps();
      const evaluated: string[] = [];
      deps.evaluateCondition = async (condition) => {
        evaluated.push(condition.command);
        return { kind: 'continue' };
      };
      handleLoopCommand(deps, 'tc2', 'while check 巡检');
      expect(deps.started).toHaveLength(1);
      settleLoopTurn(deps, 'tc2', 'completed', Date.now());
      await flushMicrotasks();
      expect(evaluated).toEqual(['check']);
      jest.advanceTimersByTime(LOOP_INTER_TURN_DELAY_MS + 10);
      expect(deps.started).toHaveLength(2);
      expect(deps.started[1]).toEqual({ threadId: 'tc2', text: '巡检' });
    } finally {
      jest.useRealTimers();
    }
  });

  it('轮末条件不达 → 停轮并回显条件命令与 exit code', async () => {
    const deps = makeDeps();
    deps.evaluateCondition = async () => ({
      kind: 'halt',
      message: '循环条件 while `check` 不再成立（exit 1），循环自动停止。可执行 /loop 重新开始。',
    });
    handleLoopCommand(deps, 'tc3', 'while check 巡检');
    settleLoopTurn(deps, 'tc3', 'completed', Date.now());
    await flushMicrotasks();
    expect(loopMachine().getState('tc3')).toBeNull();
    expect(deps.results.some((text) => text.includes('不再成立'))).toBe(true);
    expect(deps.results.some((text) => text.includes('exit 1'))).toBe(true);
    expect(deps.started).toHaveLength(1);
  });

  it('轮末条件损坏 → 停轮并给出损坏原因', async () => {
    const deps = makeDeps();
    deps.evaluateCondition = async () => ({
      kind: 'error',
      message: '循环条件 `check` 本身执行失败（exit 127），已停止循环。',
    });
    handleLoopCommand(deps, 'tc4', 'while check 巡检');
    settleLoopTurn(deps, 'tc4', 'completed', Date.now());
    await flushMicrotasks();
    expect(loopMachine().getState('tc4')).toBeNull();
    expect(deps.results.some((text) => text.includes('127'))).toBe(true);
  });

  it('评估期间用户 stop → 放弃评估结论且不派发', async () => {
    const deps = makeDeps();
    const evalHolder: { resolve?: (verdict: LoopConditionVerdict) => void } = {};
    deps.evaluateCondition = () =>
      new Promise<LoopConditionVerdict>((resolve) => {
        evalHolder.resolve = resolve;
      });
    handleLoopCommand(deps, 'tc5', 'while check 巡检');
    settleLoopTurn(deps, 'tc5', 'completed', Date.now());
    handleLoopCommand(deps, 'tc5', 'stop');
    evalHolder.resolve?.({ kind: 'continue' });
    await flushMicrotasks();
    expect(loopMachine().getState('tc5')).toBeNull();
    expect(deps.started).toHaveLength(1);
  });

  it('条件模式轮数熔断优先于条件评估（达上限直接停轮）', async () => {
    const deps = makeDeps();
    let evalCount = 0;
    deps.evaluateCondition = async () => {
      evalCount += 1;
      return { kind: 'continue' };
    };
    handleLoopCommand(deps, 'tc6', '1 while check 巡检');
    settleLoopTurn(deps, 'tc6', 'completed', Date.now());
    await flushMicrotasks();
    expect(evalCount).toBe(0);
    expect(loopMachine().getState('tc6')).toBeNull();
    expect(deps.results.some((text) => text.includes('轮数上限'))).toBe(true);
  });
});
