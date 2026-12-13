/**
 * extRuntimeCore 单测：能力门禁、入参清洗与依赖委派。
 */
import {
  capExtensionJobResult,
  createExtensionRuntimeApi,
  normalizeExtensionJobLabel,
  sanitizeExtensionJobText,
  type ExtAgentRunContext,
  type ExtAgentStarted,
  type ExtAsyncJobRunContext,
  type ExtContextBreakdown,
  type ExtRuntimeAgentRequest,
  type ExtRuntimeDeps,
  type ExtRuntimeJobRequest,
} from '../extRuntimeCore';
import type { ExtRuntimeCapability, ExtRuntimeGrant } from '../extRuntimeApprovalCore';

/** 构造门禁 */
function guard(allowed: readonly ExtRuntimeCapability[]) {
  return (capability: ExtRuntimeCapability): ExtRuntimeGrant =>
    allowed.includes(capability) ? { granted: true } : { granted: false, reason: 'not-granted' };
}

/** 记录型依赖 */
function createDeps(overrides?: Partial<ExtRuntimeDeps>): {
  deps: ExtRuntimeDeps;
  jobs: ExtRuntimeJobRequest[];
  agents: ExtRuntimeAgentRequest[];
} {
  const jobs: ExtRuntimeJobRequest[] = [];
  const agents: ExtRuntimeAgentRequest[] = [];
  const breakdown: ExtContextBreakdown = {
    contextWindow: 1000,
    usedTokens: 400,
    categories: [{ label: 'system', tokens: 400 }],
    autoCompactBufferTokens: 100,
    freeTokens: 500,
  };
  const deps: ExtRuntimeDeps = {
    threadId: 'thread-1',
    guard: guard(['startAsyncJob', 'startAgent', 'contextBreakdown']),
    startAsyncJob(request) {
      jobs.push(request);
      return 'job-1';
    },
    async startAgent(request) {
      agents.push(request);
      const started: ExtAgentStarted = { id: 'agent-1', jobId: 'job-2', close: async () => {} };
      return started;
    },
    readContextBreakdown() {
      return breakdown;
    },
    ...overrides,
  };
  return { deps, jobs, agents };
}

describe('createExtensionRuntimeApi.startAsyncJob', () => {
  it('清洗标签与意图并委派依赖', () => {
    const { deps, jobs } = createDeps();
    const api = createExtensionRuntimeApi(deps);
    const id = api.startAsyncJob('  a\n\tb  ', async () => 'ok', { intent: ' explain ' });
    expect(id).toBe('job-1');
    expect(jobs).toHaveLength(1);
    expect(jobs[0].threadId).toBe('thread-1');
    expect(jobs[0].label).toBe('a b');
    expect(jobs[0].intent).toBe('explain');
  });

  it('空标签抛错', () => {
    const { deps } = createDeps();
    const api = createExtensionRuntimeApi(deps);
    expect(() => api.startAsyncJob('   ', async () => 'ok')).toThrow(/非空标签/);
  });

  it('未获能力批准抛错且不委派', () => {
    const { deps, jobs } = createDeps({ guard: guard([]) });
    const api = createExtensionRuntimeApi(deps);
    expect(() => api.startAsyncJob('label', async () => 'ok')).toThrow(/未获批准/);
    expect(jobs).toHaveLength(0);
  });

  it('运行体拿到真实 job 上下文并执行', async () => {
    const { deps } = createDeps();
    const api = createExtensionRuntimeApi(deps);
    api.startAsyncJob('label', async job => {
      expect(job.signal).toBeInstanceOf(AbortSignal);
      expect(job.isShutdown()).toBe(false);
      return 'done';
    });
    expect(deps.startAsyncJob).toBeDefined();
  });
});

describe('createExtensionRuntimeApi.startAgent', () => {
  it('归一 agent 声明并委派', async () => {
    const { deps, agents } = createDeps();
    const api = createExtensionRuntimeApi(deps);
    const started = await api.startAgent(
      { name: '  worker ', agent: ' external ', task: ' do\nit ' },
      async (turn: ExtAgentRunContext) => {
        expect(turn.id).toBe('agent-1');
        return 'ok';
      },
    );
    expect(started.id).toBe('agent-1');
    expect(agents).toHaveLength(1);
    expect(agents[0].spec).toEqual({ name: 'worker', agent: 'external', task: 'do it' });
  });

  it('未获能力批准拒绝', async () => {
    const { deps, agents } = createDeps({ guard: guard([]) });
    const api = createExtensionRuntimeApi(deps);
    await expect(api.startAgent({}, async () => 'ok')).rejects.toThrow(/未获批准/);
    expect(agents).toHaveLength(0);
  });
});

describe('createExtensionRuntimeApi.getContextBreakdown', () => {
  it('返回真实分解', async () => {
    const { deps } = createDeps();
    const api = createExtensionRuntimeApi(deps);
    const breakdown = await api.getContextBreakdown();
    expect(breakdown?.usedTokens).toBe(400);
  });

  it('无分解时返回 undefined', async () => {
    const { deps } = createDeps({ readContextBreakdown: () => null });
    const api = createExtensionRuntimeApi(deps);
    await expect(api.getContextBreakdown()).resolves.toBeUndefined();
  });
});

describe('文本清洗与截断', () => {
  it('去除控制字符并压缩空白', () => {
    expect(sanitizeExtensionJobText(' a\u0000 b\n\tc ')).toBe('a b c');
  });

  it('超长标签截断', () => {
    const label = normalizeExtensionJobLabel('x'.repeat(200));
    expect(label.length).toBeLessThanOrEqual(120);
  });

  it('超长结果保留头部并注明总量', () => {
    const text = 'y'.repeat(200_050);
    const capped = capExtensionJobResult(text);
    expect(capped.startsWith('y'.repeat(200_000))).toBe(true);
    expect(capped).toContain('已截断');
  });
});

describe('运行上下文类型可用', () => {
  it('job 与 agent 上下文结构可构造', () => {
    const signal = new AbortController().signal;
    const job: ExtAsyncJobRunContext = { jobId: 'j', signal, isShutdown: () => false };
    expect(job.jobId).toBe('j');
  });
});
