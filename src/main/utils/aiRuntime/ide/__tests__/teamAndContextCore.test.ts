import {
  isSimpleGoal,
} from '../team/simpleGoalCore';
import { rankReadyTasks } from '../team/teamSchedulerCore';
import {
  applyTurnToolResultBudget,
  computeHistoryCompaction,
} from '../chat/chatContextCore';
import {
  normalizeInteractionQuestions,
  resolveMistakeLimit,
  resolveToolApproval,
  resolveUserInput,
} from '../chat/agentInteractionCore';

/** mock 前缀满足 jest 测试文件约定 */
const mockStoreData = new Map<string, string>();
void mockStoreData;

describe('simpleGoalCore 简单目标判定', () => {
  it('短且无复杂信号的目标判定为简单', () => {
    expect(isSimpleGoal('帮我写一个 hello world 页面')).toBe(true);
    expect(isSimpleGoal('Fix the typo in README')).toBe(true);
  });

  it('顺序/并行/协调信号判定为复杂', () => {
    expect(isSimpleGoal('先写代码再写测试')).toBe(false);
    expect(isSimpleGoal('Step 1 install deps, Step 2 build')).toBe(false);
    expect(isSimpleGoal('同时做前端和后端')).toBe(false);
    expect(isSimpleGoal('build the api and then write tests')).toBe(false);
  });

  it('超长目标判定为复杂', () => {
    expect(isSimpleGoal('a'.repeat(201))).toBe(false);
  });
});

describe('teamSchedulerCore 调度策略', () => {
  const tasks = [
    { id: 't1', expertId: 'a', dependencies: [] },
    { id: 't2', expertId: 'b', dependencies: [] },
    { id: 't3', expertId: 'a', dependencies: [] },
  ];

  it('fifo 保持原序', () => {
    const { ranked } = rankReadyTasks(tasks, 'fifo', {});
    expect(ranked.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
  });

  it('least-busy 负载低者优先', () => {
    const { ranked } = rankReadyTasks(tasks, 'least-busy', { a: 2, b: 0 });
    expect(ranked[0].id).toBe('t2');
  });

  it('round-robin 同专家任务错开', () => {
    const { ranked } = rankReadyTasks(tasks, 'round-robin', {});
    expect(ranked.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
  });

  it('dependency-first 被依赖多者优先', () => {
    const withDep = [
      { id: 'x', expertId: 'a', dependencies: [] },
      { id: 'y', expertId: 'b', dependencies: ['x'] },
      { id: 'z', expertId: 'a', dependencies: ['x'] },
    ];
    const { ranked } = rankReadyTasks(withDep, 'dependency-first', {});
    expect(ranked[0].id).toBe('x');
  });
});

describe('chatContextCore 上下文治理', () => {
  it('预算内不裁剪工具结果', () => {
    const content = '<tool_result tool="a" success="true">short</tool_result>\n';
    expect(applyTurnToolResultBudget(content, 1000)).toBe(content);
  });

  it('超预算裁剪早期结果保留最新', () => {
    const old = `x`.repeat(600);
    const content =
      `<tool_result tool="old" success="true">${old}</tool_result>\n` +
      `<tool_result tool="new" success="true">keep</tool_result>\n`;
    const out = applyTurnToolResultBudget(content, 100);
    expect(out).toContain('budget-trimmed');
    expect(out).toContain('>keep<');
  });

  it('历史压缩计数不越过 keepRecent', () => {
    const counts = [10, 10, 10, 10, 10];
    const { compactCount } = computeHistoryCompaction(counts, 30, 2);
    expect(compactCount).toBeLessThanOrEqual(3);
    expect(compactCount).toBeGreaterThan(0);
  });
});

describe('agentInteractionCore 交互门', () => {
  it('问题归一化过滤非法项并截断到 3', () => {
    const r = normalizeInteractionQuestions([
      { question: '选哪个?', options: [{ label: 'A' }, { label: 'B' }] },
      { question: '无效', options: [{ label: 'only' }] },
    ]);
    expect(r.ok).toBe(true);
    expect(r.questions).toHaveLength(1);
    expect(r.questions[0].options).toHaveLength(2);
  });

  it('resolve 系列函数对未知 id 返回 false', () => {
    expect(resolveToolApproval('nope', true)).toBe(false);
    expect(resolveUserInput('nope', {})).toBe(false);
    expect(resolveMistakeLimit('nope', 'continue', '')).toBe(false);
  });

  it('审批等待可经 resolve 解锁', async () => {
    const { waitToolApproval } = await import('../chat/agentInteractionCore');
    const controller = new AbortController();
    const emitted: Array<{ approvalId: string }> = [];
    const p = waitToolApproval({
      threadId: 't-test',
      signal: controller.signal,
      emit: (req) => emitted.push(req),
      toolName: 'write_file',
      path: 'a.ts',
    });
    expect(emitted).toHaveLength(1);
    expect(resolveToolApproval(emitted[0].approvalId, true)).toBe(true);
    await expect(p).resolves.toBe(true);
    controller.abort();
  });

  it('审批等待超时兜底：到时未决自动按拒绝解锁并回调 onTimeout', async () => {
    jest.useFakeTimers();
    try {
      const { waitToolApproval } = await import('../chat/agentInteractionCore');
      const controller = new AbortController();
      const emitted: Array<{ approvalId: string }> = [];
      let timedOut = false;
      const p = waitToolApproval({
        threadId: 't-timeout',
        signal: controller.signal,
        emit: (req) => emitted.push(req),
        toolName: 'write_file',
        path: 'a.ts',
        options: { timeoutMs: 120_000, onTimeout: () => { timedOut = true; } },
      });
      // info 未到时不应解锁
      jest.advanceTimersByTime(119_999);
      expect(emitted).toHaveLength(1);
      // info 到时触发：按拒绝解锁 + 回调通知
      jest.advanceTimersByTime(1);
      await expect(p).resolves.toBe(false);
      expect(timedOut).toBe(true);
      // info 等待器已清理：再次 resolve 返回 false
      expect(resolveToolApproval(emitted[0].approvalId, true)).toBe(false);
      controller.abort();
    } finally {
      jest.useRealTimers();
    }
  });

  it('审批等待用户先响应：超时不再触发且定时器不泄漏', async () => {
    jest.useFakeTimers();
    try {
      const { waitToolApproval } = await import('../chat/agentInteractionCore');
      const controller = new AbortController();
      const emitted: Array<{ approvalId: string }> = [];
      let timedOut = false;
      const p = waitToolApproval({
        threadId: 't-resolve-first',
        signal: controller.signal,
        emit: (req) => emitted.push(req),
        toolName: 'edit_file',
        options: { timeoutMs: 120_000, onTimeout: () => { timedOut = true; } },
      });
      expect(resolveToolApproval(emitted[0].approvalId, true)).toBe(true);
      await expect(p).resolves.toBe(true);
      // info 用户已响应：推进超过超时阈值不触发 onTimeout
      jest.advanceTimersByTime(200_000);
      expect(timedOut).toBe(false);
      controller.abort();
    } finally {
      jest.useRealTimers();
    }
  });

  it('审批等待中止：清理等待器与超时定时器', async () => {
    jest.useFakeTimers();
    try {
      const { waitToolApproval } = await import('../chat/agentInteractionCore');
      const controller = new AbortController();
      const emitted: Array<{ approvalId: string }> = [];
      let timedOut = false;
      const p = waitToolApproval({
        threadId: 't-abort',
        signal: controller.signal,
        emit: (req) => emitted.push(req),
        toolName: 'write_file',
        options: { timeoutMs: 120_000, onTimeout: () => { timedOut = true; } },
      });
      controller.abort();
      await expect(p).resolves.toBe(false);
      // info 已中止：推进超过超时阈值不触发 onTimeout
      jest.advanceTimersByTime(200_000);
      expect(timedOut).toBe(false);
      expect(resolveToolApproval(emitted[0].approvalId, true)).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});
