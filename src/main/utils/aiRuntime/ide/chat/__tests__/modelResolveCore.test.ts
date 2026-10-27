/**
 * modelResolveCore 测试 — 模型候选排序 / 凭据感知回退编排 / 子代理思考档位开关合并
 */
import {
  buildCredentialAwareCandidateOrder,
  orchestrateCredentialFallback,
  resolveEffectiveSubagentThinkingLevel,
} from '../modelResolveCore';

describe('buildCredentialAwareCandidateOrder', () => {
  it('显式模型 id 排第一，默认模型排第二，其余按配置顺序', () => {
    expect(
      buildCredentialAwareCandidateOrder({
        explicitModelId: 'm2',
        defaultModelId: 'm3',
        entryIds: ['m1', 'm2', 'm3', 'm4'],
      }),
    ).toEqual(['m2', 'm3', 'm1', 'm4']);
  });

  it('显式 id 缺失时默认模型提至首位', () => {
    expect(
      buildCredentialAwareCandidateOrder({
        defaultModelId: 'm3',
        entryIds: ['m1', 'm2', 'm3'],
      }),
    ).toEqual(['m3', 'm1', 'm2']);
  });

  it('显式 id 与默认模型相同时不重复入列', () => {
    expect(
      buildCredentialAwareCandidateOrder({
        explicitModelId: 'm2',
        defaultModelId: 'm2',
        entryIds: ['m1', 'm2'],
      }),
    ).toEqual(['m2', 'm1']);
  });

  it('显式 id 不在配置表中时不进入候选（不注入虚构条目）', () => {
    expect(
      buildCredentialAwareCandidateOrder({
        explicitModelId: 'ghost',
        defaultModelId: 'm1',
        entryIds: ['m1', 'm2'],
      }),
    ).toEqual(['m1', 'm2']);
  });

  it('空白 id 与重复条目被剔除并保序', () => {
    expect(
      buildCredentialAwareCandidateOrder({
        explicitModelId: '  m2  ',
        entryIds: ['m1', 'm2', 'm1', ''],
      }),
    ).toEqual(['m2', 'm1']);
  });

  it('无显式无默认时按配置原序返回', () => {
    expect(
      buildCredentialAwareCandidateOrder({ entryIds: ['m1', 'm2'] }),
    ).toEqual(['m1', 'm2']);
  });
});

describe('orchestrateCredentialFallback', () => {
  const display = (id: string) => `名称-${id}`;

  it('首选候选有凭据时直接成功且不触发降级回调', () => {
    const calls: string[] = [];
    const outcome = orchestrateCredentialFallback({
      candidates: ['a', 'b'],
      displayNameOf: display,
      noCandidateError: '无候选',
      attempt: (id) => {
        calls.push(id);
        return { ok: true, value: `cfg-${id}` };
      },
    });
    expect(outcome).toEqual({
      ok: true,
      value: 'cfg-a',
      degraded: false,
      selectedId: 'a',
    });
    expect(calls).toEqual(['a']);
  });

  it('首选无凭据时降级到后续有凭据候选并回调降级信息', () => {
    let degraded: { fromId: string; toId: string } | undefined;
    const outcome = orchestrateCredentialFallback({
      candidates: ['a', 'b', 'c'],
      displayNameOf: display,
      noCandidateError: '无候选',
      attempt: (id) =>
        id === 'a'
          ? { ok: false, failure: { kind: 'credential-missing' as const, reason: '未配置 API Key' } }
          : { ok: true, value: `cfg-${id}` },
      onDegraded: (info) => {
        degraded = info;
      },
    });
    expect(outcome).toEqual({
      ok: true,
      value: 'cfg-b',
      degraded: true,
      selectedId: 'b',
    });
    expect(degraded).toEqual({ fromId: 'a', toId: 'b' });
  });

  it('首选失败为非凭据类时立即失败不回退（保持显式指定失败语义）', () => {
    const outcome = orchestrateCredentialFallback({
      candidates: ['a', 'b'],
      displayNameOf: display,
      noCandidateError: '无候选',
      attempt: (id) =>
        id === 'a'
          ? { ok: false, failure: { kind: 'provider-missing' as const, reason: '缺少 Provider 配置' } }
          : { ok: true, value: `cfg-${id}` },
    });
    expect(outcome).toEqual({ ok: false, error: '缺少 Provider 配置' });
  });

  it('全部候选无凭据时返回聚合错误并列出各模型失败原因', () => {
    const outcome = orchestrateCredentialFallback({
      candidates: ['a', 'b'],
      displayNameOf: display,
      noCandidateError: '无候选',
      attempt: (id) => ({
        ok: false,
        failure: {
          kind: 'credential-missing' as const,
          reason: `Provider-${id} 未配置 API Key`,
        },
      }),
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error).toContain('名称-a');
      expect(outcome.error).toContain('Provider-a 未配置 API Key');
      expect(outcome.error).toContain('名称-b');
      expect(outcome.error).toContain('Provider-b 未配置 API Key');
    }
  });

  it('非首选候选失败（任意原因）时跳过继续尝试后续候选', () => {
    const outcome = orchestrateCredentialFallback({
      candidates: ['a', 'b', 'c'],
      displayNameOf: display,
      noCandidateError: '无候选',
      attempt: (id) => {
        if (id === 'a') {
          return { ok: false, failure: { kind: 'credential-missing' as const, reason: '未配置 API Key' } };
        }
        if (id === 'b') {
          return { ok: false, failure: { kind: 'request-name-missing' as const, reason: '未配置请求名称' } };
        }
        return { ok: true, value: `cfg-${id}` };
      },
    });
    expect(outcome).toEqual({
      ok: true,
      value: 'cfg-c',
      degraded: true,
      selectedId: 'c',
    });
  });

  it('候选列表为空时返回空候选错误', () => {
    const outcome = orchestrateCredentialFallback({
      candidates: [],
      displayNameOf: display,
      noCandidateError: 'IDE 设置中尚未配置任何模型',
      attempt: () => ({ ok: true, value: 'x' }),
    });
    expect(outcome).toEqual({ ok: false, error: 'IDE 设置中尚未配置任何模型' });
  });
});

describe('resolveEffectiveSubagentThinkingLevel', () => {
  it('设置档显式 off 时忽略定义档位（开关关闭以设置档为准）', () => {
    expect(
      resolveEffectiveSubagentThinkingLevel({
        settingRawLevel: 'off',
        definedLevel: 'high',
        fallbackLevel: 'high',
      }),
    ).toBe('off');
  });

  it('设置档未配置时定义档位合法则优先', () => {
    expect(
      resolveEffectiveSubagentThinkingLevel({
        settingRawLevel: undefined,
        definedLevel: 'low',
        fallbackLevel: 'high',
      }),
    ).toBe('low');
  });

  it('设置档开启（非 off）时维持定义优先覆盖', () => {
    expect(
      resolveEffectiveSubagentThinkingLevel({
        settingRawLevel: 'medium',
        definedLevel: 'low',
        fallbackLevel: 'medium',
      }),
    ).toBe('low');
  });

  it('定义档位缺失或非法时回落解析链档位', () => {
    expect(
      resolveEffectiveSubagentThinkingLevel({
        settingRawLevel: undefined,
        definedLevel: '',
        fallbackLevel: 'max',
      }),
    ).toBe('max');
    expect(
      resolveEffectiveSubagentThinkingLevel({
        settingRawLevel: undefined,
        definedLevel: 'bogus',
        fallbackLevel: 'medium',
      }),
    ).toBe('medium');
  });

  it('设置档条目不存在（非 off 值）不触发关闭语义', () => {
    expect(
      resolveEffectiveSubagentThinkingLevel({
        settingRawLevel: undefined,
        definedLevel: 'low',
        fallbackLevel: 'high',
      }),
    ).toBe('low');
  });
});
