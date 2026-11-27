/**
 * providerOAuthDiscovery 测试 — codex plan 表映射 / claude 静态表 / antigravity 动态发现与用量解析
 */
import {
  CLAUDE_OAUTH_MODELS,
  codexOAuthModelsForPlan,
  discoverAntigravityModels,
  discoverModelsForOAuthKind,
  fetchAntigravityUsageSummary,
  fetchUsageSummaryForOAuthKind,
  resolveFastTierEligibility,
} from '../providerOAuthDiscovery';

/** fetch 响应形状（text/json 双通道） */
interface MockResponseInit {
  payload?: Record<string, unknown>;
  ok?: boolean;
  status?: number;
  statusText?: string;
  text?: string;
}

/** 构造 fetch mock（按调用序返回多个响应） */
function mockFetchSequence(responses: MockResponseInit[]): jest.Mock {
  let call = 0;
  return jest.fn().mockImplementation(async () => {
    const res = responses[Math.min(call, responses.length - 1)];
    call += 1;
    const ok = res?.ok ?? true;
    const status = res?.status ?? 200;
    return {
      ok,
      status,
      statusText: res?.statusText ?? '',
      text: async () => res?.text ?? JSON.stringify(res?.payload ?? {}),
      json: async () => res?.payload ?? {},
    };
  });
}

/** 永不请求的 fetch stub（非网络路径的默认参数占位） */
const neverFetch = (async () => {
  throw new Error('should not fetch');
}) as unknown as typeof fetch;

describe('codexOAuthModelsForPlan', () => {
  it('free 档返回 3 个基础模型', () => {
    const models = codexOAuthModelsForPlan('free');
    expect(models.map((m) => m.id)).toEqual([
      'gpt-5.4',
      'gpt-5.4-mini',
      'gpt-5.3-codex',
    ]);
  });

  it('plus 档返回 8 个完整模型（含 spark/5.5/5.6 系）', () => {
    const models = codexOAuthModelsForPlan('plus');
    expect(models.map((m) => m.id)).toEqual([
      'gpt-5.4',
      'gpt-5.4-mini',
      'gpt-5.3-codex',
      'gpt-5.3-codex-spark',
      'gpt-5.5',
      'gpt-5.6-sol',
      'gpt-5.6-terra',
      'gpt-5.6-luna',
    ]);
  });

  it('pro 档与 plus 档同表', () => {
    expect(codexOAuthModelsForPlan('pro').map((m) => m.id)).toEqual(
      codexOAuthModelsForPlan('plus').map((m) => m.id),
    );
  });

  it('team/business/go 档为基础表追加 gpt-5.5', () => {
    for (const plan of ['team', 'business', 'go']) {
      expect(codexOAuthModelsForPlan(plan).map((m) => m.id)).toEqual([
        'gpt-5.4',
        'gpt-5.4-mini',
        'gpt-5.3-codex',
        'gpt-5.5',
      ]);
    }
  });

  it('未知/缺省 plan 回落 pro 表', () => {
    expect(codexOAuthModelsForPlan(undefined).map((m) => m.id)).toEqual(
      codexOAuthModelsForPlan('pro').map((m) => m.id),
    );
    expect(codexOAuthModelsForPlan('enterprise').map((m) => m.id)).toEqual(
      codexOAuthModelsForPlan('pro').map((m) => m.id),
    );
  });

  it('模型含上下文/输出 token 元数据', () => {
    const gpt54 = codexOAuthModelsForPlan('free').find((m) => m.id === 'gpt-5.4');
    expect(gpt54?.contextWindowTokens).toBe(1_050_000);
    expect(gpt54?.maxOutputTokens).toBe(128_000);
  });
});

describe('CLAUDE_OAUTH_MODELS', () => {
  it('全表 8 项且 id 唯一', () => {
    expect(CLAUDE_OAUTH_MODELS).toHaveLength(8);
    const ids = CLAUDE_OAUTH_MODELS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('包含 opus 5 旗舰与 1M 上下文', () => {
    const opus5 = CLAUDE_OAUTH_MODELS.find((m) => m.id === 'claude-opus-5');
    expect(opus5?.displayName).toBe('Claude Opus 5');
    expect(opus5?.contextWindowTokens).toBe(1_000_000);
    expect(opus5?.maxOutputTokens).toBe(128_000);
  });

  it('discoverModelsForOAuthKind(claude) 返回全表拷贝', async () => {
    const models = await discoverModelsForOAuthKind('claude', { accessToken: 'x' }, neverFetch);
    expect(models).toHaveLength(CLAUDE_OAUTH_MODELS.length);
    expect(models).toEqual(CLAUDE_OAUTH_MODELS);
    // 拷贝语义：修改返回值不影响静态表
    models[0]!.displayName = 'mutated';
    expect(CLAUDE_OAUTH_MODELS[0]!.displayName).not.toBe('mutated');
  });
});

describe('discoverAntigravityModels', () => {
  it('解析 models map 并映射 token 字段', async () => {
    const fetchMock = mockFetchSequence([
      {
        payload: {
          models: {
            'gemini-3-pro': {
              displayName: 'Gemini 3 Pro',
              maxTokens: 1_048_576,
              maxOutputTokens: 65_536,
            },
            'gemini-3-flash': { displayName: 'Gemini 3 Flash' },
          },
        },
      },
    ]);
    const models = await discoverAntigravityModels('tok', 'proj-1', fetchMock as unknown as typeof fetch);
    expect(models).toEqual([
      { id: 'gemini-3-flash', displayName: 'Gemini 3 Flash' },
      {
        id: 'gemini-3-pro',
        displayName: 'Gemini 3 Pro',
        contextWindowTokens: 1_048_576,
        maxOutputTokens: 65_536,
      },
    ]);
    // 请求形态：URL/方法/headers/body project
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
    expect(headers['X-Goog-Api-Client']).toBe('google-cloud-sdk vscode_cloudshelleditor/0.1');
    expect(JSON.parse(String(init.body))).toEqual({ project: 'proj-1' });
  });

  it('跳过 SKIPPED 集与空 id，缺省 displayName 回落 id', async () => {
    const fetchMock = mockFetchSequence([
      {
        payload: {
          models: {
            'gemini-2.5-pro': { displayName: 'skip me' },
            chat_20706: { displayName: 'skip too' },
            'gemini-3-pro': {},
          },
        },
      },
    ]);
    const models = await discoverAntigravityModels('tok', undefined, fetchMock as unknown as typeof fetch);
    expect(models).toEqual([{ id: 'gemini-3-pro', displayName: 'gemini-3-pro' }]);
    // 无 projectId 时 body 为空对象
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({});
  });

  it('非 200 依次换 baseURL，成功即返回', async () => {
    const fetchMock = mockFetchSequence([
      { ok: false, status: 500, text: 'boom' },
      {
        payload: { models: { 'gemini-3-pro': { displayName: 'Gemini 3 Pro' } } },
      },
    ]);
    const models = await discoverAntigravityModels('tok', undefined, fetchMock as unknown as typeof fetch);
    expect(models).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondUrl = fetchMock.mock.calls[1][0] as string;
    expect(secondUrl).toContain('daily-cloudcode-pa.googleapis.com');
  });

  it('全部端点失败抛最后一个错误', async () => {
    const fetchMock = mockFetchSequence([
      { ok: false, status: 503, statusText: 'unavailable', text: '' },
    ]);
    await expect(
      discoverAntigravityModels('tok', undefined, fetchMock as unknown as typeof fetch),
    ).rejects.toThrow('unavailable');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('响应缺 models 字段继续换端点并最终抛错', async () => {
    const fetchMock = mockFetchSequence([{ payload: {} }]);
    await expect(
      discoverAntigravityModels('tok', undefined, fetchMock as unknown as typeof fetch),
    ).rejects.toThrow('response missing models');
  });

  it('空 token 直接返回空数组（不发请求）', async () => {
    const fetchMock = mockFetchSequence([]);
    const models = await discoverAntigravityModels('  ', undefined, fetchMock as unknown as typeof fetch);
    expect(models).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('fetchAntigravityUsageSummary', () => {
  it('命中 GOOGLE_ONE_AI 额度并计算 available', async () => {
    const fetchMock = mockFetchSequence([
      {
        payload: {
          paidTier: {
            id: 'tier-gai',
            availableCredits: [
              { creditType: 'OTHER', creditAmount: 1 },
              {
                creditType: 'google_one_ai',
                creditAmount: '12.5',
                minimumCreditAmountForUsage: 10,
              },
            ],
          },
        },
      },
    ]);
    const summary = await fetchAntigravityUsageSummary('tok', fetchMock as unknown as typeof fetch);
    expect(summary).toMatchObject({
      provider: 'antigravity',
      known: true,
      creditType: 'GOOGLE_ONE_AI',
      creditAmount: 12.5,
      minCreditAmount: 10,
      available: true,
      paidTierId: 'tier-gai',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist');
    expect(JSON.parse(String(init.body))).toEqual({
      metadata: { ideType: 'ANTIGRAVITY', platform: 'PLATFORM_UNSPECIFIED', pluginType: 'GEMINI' },
    });
  });

  it('额度低于阈值时 available 为 false', async () => {
    const fetchMock = mockFetchSequence([
      {
        payload: {
          paidTier: {
            availableCredits: [{ creditType: 'GOOGLE_ONE_AI', creditAmount: 5, minimumCreditAmountForUsage: 10 }],
          },
        },
      },
    ]);
    const summary = await fetchAntigravityUsageSummary('tok', fetchMock as unknown as typeof fetch);
    expect(summary?.available).toBe(false);
    expect(summary?.known).toBe(true);
  });

  it('无 availableCredits 数组返回 known/available=false', async () => {
    const fetchMock = mockFetchSequence([{ payload: { paidTier: { id: 'tier-x' } } }]);
    const summary = await fetchAntigravityUsageSummary('tok', fetchMock as unknown as typeof fetch);
    expect(summary).toEqual({
      provider: 'antigravity',
      updatedAt: expect.any(Number),
      known: true,
      available: false,
      paidTierId: 'tier-x',
    });
  });

  it('credits 中无 GOOGLE_ONE_AI 项返回 available=false', async () => {
    const fetchMock = mockFetchSequence([
      { payload: { paidTier: { availableCredits: [{ creditType: 'OTHER', creditAmount: 9 }] } } },
    ]);
    const summary = await fetchAntigravityUsageSummary('tok', fetchMock as unknown as typeof fetch);
    expect(summary?.known).toBe(true);
    expect(summary?.available).toBe(false);
    expect(summary?.creditType).toBeUndefined();
  });

  it('非 200 抛错带状态码', async () => {
    const fetchMock = mockFetchSequence([{ ok: false, status: 403, text: 'denied' }]);
    await expect(fetchAntigravityUsageSummary('tok', fetchMock as unknown as typeof fetch)).rejects.toThrow(
      '403',
    );
  });

  it('空 token 返回 undefined', async () => {
    const summary = await fetchAntigravityUsageSummary('', (async () => {
      throw new Error('should not fetch');
    }) as unknown as typeof fetch);
    expect(summary).toBeUndefined();
  });
});

describe('统一入口分发', () => {
  it('codex 走 plan 表（不需要网络）', async () => {
    const fetchMock = mockFetchSequence([]);
    const models = await discoverModelsForOAuthKind(
      'codex',
      { accessToken: 'x', planType: 'free' },
      fetchMock as unknown as typeof fetch,
    );
    expect(models).toHaveLength(3);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('非 antigravity 的 usage 查询返回 undefined', async () => {
    await expect(fetchUsageSummaryForOAuthKind('codex', 'x', neverFetch)).resolves.toBeUndefined();
    await expect(fetchUsageSummaryForOAuthKind('claude', 'x', neverFetch)).resolves.toBeUndefined();
  });
});

// info fast tier 选择算法
describe('resolveFastTierEligibility', () => {
  it('实时拒绝一票否决', () => {
    expect(
      resolveFastTierEligibility({ liveRefusal: true, advertisedTiers: ['priority'] }),
    ).toEqual({ eligible: false, reason: 'live-refusal' });
  });

  it('账号档位优先于用量门', () => {
    expect(resolveFastTierEligibility({ advertisedTiers: ['priority'] })).toEqual({
      eligible: true,
      reason: 'account-tier',
    });
    expect(resolveFastTierEligibility({ advertisedTiers: ['standard'] })).toEqual({
      eligible: false,
      reason: 'account-tier',
    });
  });

  it('无账号档位时回退 fast-mode 用量门：extra usage 未耗尽才可用', () => {
    expect(resolveFastTierEligibility({ fastMode: true })).toEqual({
      eligible: true,
      reason: 'usage-gate',
    });
    expect(resolveFastTierEligibility({ fastMode: true, extraUsageExhausted: true })).toEqual({
      eligible: false,
      reason: 'usage-gate',
    });
    expect(resolveFastTierEligibility({ fastMode: false })).toEqual({
      eligible: false,
      reason: 'usage-gate',
    });
  });

  it('无任何 gate/账号信息时不做区分', () => {
    expect(resolveFastTierEligibility(undefined)).toEqual({
      eligible: false,
      reason: 'no-gate',
    });
  });
});
