/**
 * 主持人分析模块单测：JSON 解析 / nextSpeakers 截断与过滤 / 失败降级
 *
 * @jest-environment node
 */
import { analyzeModerator, resolveSpeakers, type ModeratorAnalyzeFn } from '../discussionModerator';

/** 全量内置名录 id（与实机 scanBuiltinTeamCatalogSync 一致） */
const ALL_IDS = ['team-lead', 'backend-expert', 'frontend-expert', 'qa-expert', 'reviewer-expert'];

describe('resolveSpeakers（专家 id 归一化解析）', () => {
  it('模型输出连字符变体（team_lead）映射到合法 id（team-lead）', () => {
    expect(resolveSpeakers(['team_lead', 'backend'], ALL_IDS)).toEqual(['team-lead', 'backend-expert']);
  });

  it('合法 id 保持原样且去重', () => {
    expect(resolveSpeakers(['team-lead', 'team-lead', 'qa-expert'], ALL_IDS)).toEqual(['team-lead', 'qa-expert']);
  });

  it('未识别 id 丢弃；超出 2 名截断', () => {
    expect(resolveSpeakers(['unknown-agent', 'team-lead', 'qa-expert', 'backend-expert'], ALL_IDS)).toEqual(['team-lead', 'qa-expert']);
  });

  it('非字符串元素安全丢弃', () => {
    expect(resolveSpeakers([null, 42, 'frontend-expert'], ALL_IDS)).toEqual(['frontend-expert']);
  });
});

/** 构造一次性的 analyzeOnce mock（捕获系统提示词） */
function makeDeps(reply: string | Promise<string> | Error): { deps: { analyzeOnce: ModeratorAnalyzeFn }; lastSystem: () => string } {
  let lastSystem = '';
  const analyzeOnce: ModeratorAnalyzeFn = async (opts) => {
    lastSystem = opts.system;
    if (reply instanceof Error) {
      throw reply;
    }
    return reply;
  };
  return { deps: { analyzeOnce }, lastSystem: () => lastSystem };
}

/** 基础合法输入 */
function baseInput() {
  return {
    question: '如何优化首屏加载？',
    depth: 2 as const,
    history: [{ role: 'user' as const, text: '如何优化首屏加载？' }],
    roster: '- 前端专家（frontend, fe）：分析前端\n- QA 专家（qa, qa）：把关质量',
    validIds: ['fe-expert', 'qa-expert'],
  };
}

/** 正常解析：返回决策且主持人字段就位 */
test('正常解析返回决策', async () => {
  const reply = JSON.stringify({
    nextSpeakers: ['fe-expert'],
    moderatorSpeaks: true,
    moderatorText: '先从前端角度看看',
    converge: false,
  });
  const { deps } = makeDeps(reply);
  const decision = await analyzeModerator(baseInput(), deps);
  expect(decision).toEqual({
    nextSpeakers: ['fe-expert'],
    moderatorSpeaks: true,
    moderatorText: '先从前端角度看看',
    converge: false,
  });
});

/** 超过 2 名截断为 2；未知 id 过滤 */
test('nextSpeakers 截断 ≤2 且过滤未知 id', async () => {
  const reply = JSON.stringify({ nextSpeakers: ['fe-expert', 'qa-expert', 'ghost', 'extra'], converge: false });
  const { deps } = makeDeps(reply);
  const decision = await analyzeModerator(baseInput(), deps);
  expect(decision?.nextSpeakers).toEqual(['fe-expert', 'qa-expert']);
  expect(decision?.converge).toBe(false);
});

/** converge 为 true 时忽略 nextSpeakers（收敛优先） */
test('converge 优先', async () => {
  const reply = JSON.stringify({ nextSpeakers: ['fe-expert'], converge: true });
  const { deps } = makeDeps(reply);
  const decision = await analyzeModerator(baseInput(), deps);
  expect(decision?.converge).toBe(true);
  expect(decision?.nextSpeakers).toEqual([]);
});

/** 非法 JSON → null（调用方降级单助手直答） */
test('非法 JSON 降级返回 null', async () => {
  const { deps } = makeDeps('not-json{{{');
  expect(await analyzeModerator(baseInput(), deps)).toBeNull();
});

/** analyzeOnce 抛错 → null */
test('分析异常降级返回 null', async () => {
  const { deps } = makeDeps(new Error('boom'));
  expect(await analyzeModerator(baseInput(), deps)).toBeNull();
});

/** 名录进入系统提示词（提示词含角色名与收敛说明） */
test('系统提示词含名录', async () => {
  const reply = JSON.stringify({ nextSpeakers: ['fe-expert'], converge: false });
  const { deps, lastSystem } = makeDeps(reply);
  await analyzeModerator(baseInput(), deps);
  expect(lastSystem()).toContain('前端专家');
  expect(lastSystem()).toContain('converge');
});

/** 外部 abort 透传：传入 abortSignal 时 analyzeOnce 收到组合信号，外部中止立即失败返回 null */
test('外部 abortSignal 透传给 analyzeOnce 且中止后返回 null', async () => {
  const controller = new AbortController();
  /** 记录 analyzeOnce 收到的信号 */
  let receivedSignal: AbortSignal | undefined;
  const analyzeOnce: ModeratorAnalyzeFn = async (opts) => {
    receivedSignal = opts.abortSignal;
    // info 模拟长分析：挂起直到信号中止
    return new Promise<string>((_resolve, reject) => {
      opts.abortSignal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  };
  const running = analyzeModerator(baseInput(), { analyzeOnce }, controller.signal);
  // info 等待 analyzeOnce 进入后外部中止
  await Promise.resolve();
  controller.abort();
  expect(await running).toBeNull();
  expect(receivedSignal?.aborted).toBe(true);
});
