/**
 * 内核兼容层单测（二）：规则分桶 / provider 信号量 / 派生允许名单 /
 * 失败来源标注 / 上下文报告 / 稳定前缀容器 / 流式 steering 通道 / 远端压缩预算
 */
import { bucketRules, type RuleLike, type TtsrRegistrar } from '../contextEntries/ruleBucketsCore';
import {
  createProviderSemaphore,
  getProviderSemaphore,
  withProviderConcurrency,
} from '../providerConcurrencyCore';
import { isScoutSpawnable, resolveSpawnPolicy } from '../../subagents/spawnPolicyCore';
import { attributeSubagentError } from '../failureAttributionCore';
import {
  buildContextReportText,
  computeContextBreakdown,
  renderAsciiBar,
} from '../contextReportCore';
import { StablePrefixCache } from '../contextEntries/stablePrefix';
import { createLiveSteeringChannel, type SteerChannelMessage } from '../streamingSteer/liveSteeringChannel';
import { probeRemoteCompactionInputBudget } from '../nativeCompaction/responsesCompactionParseCore';

describe('规则分桶 · omp 口径', () => {
  /** 记录登记行为的替身 */
  function makeTtsr(accepted: Set<string> = new Set()): TtsrRegistrar {
    return {
      addRule: (rule: RuleLike) => accepted.has(rule.name),
      replaceRules: (rules: readonly RuleLike[]) => new Set(rules.filter((rule) => accepted.has(rule.name)).map((rule) => rule.name)),
    };
  }

  const rules: RuleLike[] = [
    { name: 'always', alwaysApply: true },
    { name: 'manual', description: '按需检索' },
    { name: 'conditional', condition: 'x > 1' },
    { name: 'disabled', alwaysApply: true },
    { name: 'builtin', alwaysApply: true, sourceProvider: 'builtin-defaults' },
  ];

  it('禁用规则与内置默认被过滤', () => {
    const buckets = bucketRules(rules, makeTtsr(), {
      disabledRules: ['disabled'],
      builtinRules: false,
    });
    const names = [...buckets.alwaysApplyRules, ...buckets.rulebookRules].map((rule) => rule.name);
    expect(names).not.toContain('disabled');
    expect(names).not.toContain('builtin');
  });

  it('条件规则被登记为条件注入后不进任何桶', () => {
    const buckets = bucketRules(rules, makeTtsr(new Set(['conditional'])), {});
    const names = [...buckets.alwaysApplyRules, ...buckets.rulebookRules].map((rule) => rule.name);
    expect(names).not.toContain('conditional');
  });

  it('always 与 rulebook 双桶分离', () => {
    const buckets = bucketRules(rules, makeTtsr(), {});
    expect(buckets.alwaysApplyRules.map((rule) => rule.name)).toEqual(['always', 'disabled', 'builtin']);
    expect(buckets.rulebookRules.map((rule) => rule.name)).toEqual(['manual']);
  });

  it('代理作用域不匹配的规则被过滤', () => {
    const scoped: RuleLike[] = [
      { name: 'main-only', alwaysApply: true, agents: 'main' },
      { name: 'sub-only', alwaysApply: true, agents: ['explore*'] },
    ];
    const buckets = bucketRules(scoped, makeTtsr(), { agentName: 'explore-1' });
    expect(buckets.alwaysApplyRules.map((rule) => rule.name)).toEqual(['sub-only']);
  });
});

describe('provider 信号量 · omp 口径', () => {
  it('超过上限时排队，释放后按序放行', async () => {
    const semaphore = createProviderSemaphore(1);
    await semaphore.acquire();
    expect(semaphore.inFlight).toBe(1);
    let granted = false;
    const waiting = semaphore.acquire().then(() => {
      granted = true;
    });
    await Promise.resolve();
    expect(granted).toBe(false);
    semaphore.release();
    await waiting;
    expect(granted).toBe(true);
  });

  it('上限 <= 0 视为不限但仍计数', async () => {
    const semaphore = createProviderSemaphore(0);
    await semaphore.acquire();
    await semaphore.acquire();
    expect(semaphore.limit).toBe(Number.POSITIVE_INFINITY);
    expect(semaphore.inFlight).toBe(2);
  });

  it('原地 resize 放行等待者', async () => {
    const semaphore = createProviderSemaphore(1);
    await semaphore.acquire();
    let granted = false;
    const waiting = semaphore.acquire().then(() => {
      granted = true;
    });
    semaphore.resize(2);
    await waiting;
    expect(granted).toBe(true);
  });

  it('等待者可按中止信号取消', async () => {
    const semaphore = createProviderSemaphore(1);
    await semaphore.acquire();
    const controller = new AbortController();
    const waiting = semaphore.acquire(controller.signal);
    controller.abort();
    await expect(waiting).rejects.toThrow('aborted');
  });

  it('共享信号量按 provider 复用并随上限调整', () => {
    const first = getProviderSemaphore('OpenAI', 2);
    const second = getProviderSemaphore('openai', 3);
    expect(second).toBe(first);
    expect(first.limit).toBe(3);
  });

  it('窄括号在流结算后释放名额', async () => {
    let settle: (value: string) => void = () => undefined;
    const settled = new Promise<string>((resolve) => {
      settle = resolve;
    });
    const pending = withProviderConcurrency({
      providerId: 'bracket',
      limit: 1,
      run: async () => 'stream',
      settled: () => settled,
    });
    await expect(pending).resolves.toBe('stream');
    const semaphore = getProviderSemaphore('bracket', 1);
    expect(semaphore.inFlight).toBe(1);
    settle('done');
    await Promise.resolve();
    await Promise.resolve();
    expect(semaphore.inFlight).toBe(0);
  });
});

describe('派生允许名单 · omp 口径', () => {
  it('false 表示禁止', () => {
    const policy = resolveSpawnPolicy(false);
    expect(policy.enabled).toBe(false);
    expect(policy.allowedAgents).toEqual([]);
  });

  it('true / 缺省表示不限', () => {
    for (const value of [true, null, undefined, '*'] as const) {
      const policy = resolveSpawnPolicy(value);
      expect(policy.enabled).toBe(true);
      expect(policy.allowedAgents).toBeNull();
      expect(policy.defaultAgent).toBe('task');
    }
  });

  it('逗号名单给出默认代理与提示文案', () => {
    const policy = resolveSpawnPolicy('explore, review');
    expect(policy.allowedAgents).toEqual(['explore', 'review']);
    expect(policy.defaultAgent).toBe('explore');
    expect(policy.allowedPromptText).toContain('`explore`');
  });

  it('scout 可否派生受禁用名单与允许名单共同约束', () => {
    expect(isScoutSpawnable(['scout'], '*')).toBe(false);
    expect(isScoutSpawnable([], false)).toBe(false);
    expect(isScoutSpawnable([], 'explore')).toBe(false);
    expect(isScoutSpawnable([], 'scout,explore')).toBe(true);
  });
});

describe('失败来源标注 · omp 口径', () => {
  it('追加 provider/model 前缀', () => {
    expect(attributeSubagentError('boom', { provider: 'anthropic', model: 'claude-x' })).toBe(
      '[anthropic/claude-x] boom',
    );
  });

  it('消息已含厂商名时不重复加前缀', () => {
    expect(attributeSubagentError('anthropic overloaded', { provider: 'anthropic', model: 'claude-x' })).toBe(
      'anthropic overloaded',
    );
  });

  it('无身份或消息为空时给出兜底', () => {
    expect(attributeSubagentError('', undefined)).toBe('Subagent failed');
    expect(attributeSubagentError(undefined, { provider: 'p' })).toBe('[p] Subagent failed');
  });
});

describe('上下文报告 · omp 口径', () => {
  it('分解给出窗口 / 分类 / 缓冲 / 剩余', () => {
    const breakdown = computeContextBreakdown({
      contextWindow: 1000,
      usedTokens: 700,
      categories: [{ label: 'History', tokens: 700 }],
      autoCompactBufferTokens: 100,
    });
    expect(breakdown.freeTokens).toBe(200);
    const text = buildContextReportText(breakdown);
    expect(text).toContain('Context window: 1000 tokens (70% used)');
    expect(text).toContain('History');
    expect(text).toContain('Auto-compact buf');
    expect(text).toContain('Free');
  });

  it('无模型时给出不可用说明', () => {
    expect(buildContextReportText(null)).toContain('unavailable');
  });

  it('ASCII 条按占比填充', () => {
    expect(renderAsciiBar(0)).toBe('░'.repeat(10));
    expect(renderAsciiBar(1)).toBe('█'.repeat(10));
    expect(renderAsciiBar(0.5)).toBe('█'.repeat(5) + '░'.repeat(5));
  });
});

describe('稳定前缀容器 · omp 口径', () => {
  it('首次构建后复用同一字节，内容变化时报告失效', () => {
    const cache = new StablePrefixCache();
    expect(cache.build({ system: 'sys', tools: [{ name: 'a' }], toolsRevision: 'r1' })).toBe(true);
    expect(cache.build({ system: 'sys', tools: [{ name: 'a' }], toolsRevision: 'r1' })).toBe(false);
    expect(cache.build({ system: 'sys2', tools: [{ name: 'a' }], toolsRevision: 'r1' })).toBe(true);
  });

  it('invalidate 清空快照并递增版本', () => {
    const cache = new StablePrefixCache();
    cache.build({ system: 'sys' });
    const before = cache.version;
    cache.invalidate();
    expect(cache.built).toBe(false);
    expect(cache.version).toBe(before + 1);
    expect(cache.fingerprint).toBe('<unbuilt>');
  });
});

describe('流式 steering 通道 · omp 口径', () => {
  /** 构造可控队列 */
  function makeQueue(): {
    source: Parameters<typeof createLiveSteeringChannel<SteerChannelMessage>>[0];
    push: (messages: SteerChannelMessage[]) => void;
    providerAvailable: { value: boolean };
  } {
    const pending: SteerChannelMessage[][] = [];
    const providerAvailable = { value: true };
    return {
      providerAvailable,
      push: (messages) => pending.push(messages),
      source: {
        wait: async () => undefined,
        take: async () => pending.shift() ?? [],
        toProvider: async (messages) => (providerAvailable.value ? messages : undefined),
      },
    };
  }

  it('接受后进入 accepted', async () => {
    const queue = makeQueue();
    queue.push([{ role: 'user', content: '纠偏' }]);
    const channel = createLiveSteeringChannel(queue.source);
    const claim = await channel.claim(new AbortController().signal);
    claim?.accept();
    expect(channel.accepted).toHaveLength(1);
    expect(channel.deferred).toHaveLength(0);
  });

  it('拒绝后进入 deferred，后续不再实时投递', async () => {
    const queue = makeQueue();
    queue.push([{ role: 'user', content: '第一条' }]);
    const channel = createLiveSteeringChannel(queue.source);
    const claim = await channel.claim(new AbortController().signal);
    claim?.reject();
    queue.push([{ role: 'user', content: '第二条' }]);
    expect(await channel.claim(new AbortController().signal)).toBeUndefined();
    expect(channel.deferred.map((message) => message.content)).toEqual(['第一条']);
  });

  it('提供方视图不可用时整批延期', async () => {
    const queue = makeQueue();
    queue.providerAvailable.value = false;
    queue.push([{ role: 'user', content: '甲' }]);
    const channel = createLiveSteeringChannel(queue.source);
    expect(await channel.claim(new AbortController().signal)).toBeUndefined();
    expect(channel.deferred.map((message) => message.content)).toEqual(['甲']);
  });

  it('已有延期时 wait 等到中止才返回', async () => {
    const queue = makeQueue();
    queue.providerAvailable.value = false;
    queue.push([{ role: 'user', content: '甲' }]);
    const channel = createLiveSteeringChannel(queue.source);
    await channel.claim(new AbortController().signal);
    const controller = new AbortController();
    let released = false;
    const waiting = channel.wait(controller.signal).then(() => {
      released = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(released).toBe(false);
    controller.abort();
    await waiting;
    expect(released).toBe(true);
  });
});

describe('远端压缩预算探针 · omp 口径', () => {
  it('文本按字节上界并叠加固定开销', () => {
    const probe = probeRemoteCompactionInputBudget({ fragments: ['abc'], contextWindow: 1000 });
    expect(probe.tokens).toBe(3 + 256);
    expect(probe.fits).toBe(true);
  });

  it('无窗口事实时视为不超限', () => {
    const probe = probeRemoteCompactionInputBudget({ fragments: ['x'.repeat(100)] });
    expect(probe.fits).toBe(true);
  });

  it('超出窗口时判不通过', () => {
    const probe = probeRemoteCompactionInputBudget({ fragments: ['x'.repeat(5000)], contextWindow: 1000 });
    expect(probe.fits).toBe(false);
    expect(probe.textFits).toBe(false);
  });
});
