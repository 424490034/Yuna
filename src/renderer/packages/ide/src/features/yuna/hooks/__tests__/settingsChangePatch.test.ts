// info 设置变更补丁应用单测：10 窗保存顺序、乱序丢弃、跳号/缺补丁回退全量
import {
  applySettingsChangePatch,
  mergeSettingsDomains,
  readSettingsChangeDomains,
} from '../../../../../../agent-chat/src/hooks/settingsChangePatch';

describe('readSettingsChangeDomains', () => {
  it('优先域集合，旧版 path 回退到首段域', () => {
    expect(readSettingsChangeDomains({ domains: ['agent', 'models'] })).toEqual(['agent', 'models']);
    expect(readSettingsChangeDomains({ path: 'agent.referencesEditable' })).toEqual(['agent']);
    expect(readSettingsChangeDomains({ path: '' })).toEqual([]);
    expect(readSettingsChangeDomains(null)).toEqual([]);
  });
});

describe('mergeSettingsDomains', () => {
  it('对象域逐子键合并，数组整体替换', () => {
    const merged = mergeSettingsDomains(
      { agent: { a: 1, b: 2 }, models: { entries: [1, 2] } },
      { agent: { b: 3 }, models: { entries: [3] } },
    );
    expect(merged.agent).toEqual({ a: 1, b: 3 });
    expect(merged.models).toEqual({ entries: [3] });
  });
});

describe('applySettingsChangePatch', () => {
  it('10 窗保存顺序应用：每步只合并本次变更域', () => {
    let current: Record<string, unknown> = {};
    let lastVersion: number | null = null;
    for (let i = 1; i <= 10; i += 1) {
      const result = applySettingsChangePatch({
        current,
        payload: {
          domains: ['language'],
          version: i,
          patch: { language: `lang-${i}` },
        },
        lastVersion,
      });
      expect(result.mode).toBe('patch');
      if (result.mode === 'patch') {
        current = result.settings;
        lastVersion = result.version;
      }
    }
    expect(current.language).toBe('lang-10');
    expect(lastVersion).toBe(10);
  });

  it('乱序/重复版本丢弃，不覆盖较新状态', () => {
    const newer = applySettingsChangePatch({
      current: { language: 'new' },
      payload: { domains: ['language'], version: 5, patch: { language: 'new' } },
      lastVersion: null,
    });
    expect(newer.mode).toBe('patch');
    const stale = applySettingsChangePatch({
      current: { language: 'new' },
      payload: { domains: ['language'], version: 4, patch: { language: 'old' } },
      lastVersion: 5,
    });
    expect(stale).toEqual({ mode: 'skip', reason: 'stale' });
  });

  it('版本跳号回退全量（可能漏补丁或外部写入）', () => {
    const result = applySettingsChangePatch({
      current: { language: 'old' },
      payload: { domains: ['language'], version: 8, patch: { language: 'new' } },
      lastVersion: 5,
    });
    expect(result).toEqual({ mode: 'full', reason: 'version-gap' });
  });

  it('旧版无版本或无补丁载荷回退全量', () => {
    expect(
      applySettingsChangePatch({
        current: {},
        payload: { path: 'language' },
        lastVersion: null,
      }),
    ).toEqual({ mode: 'full', reason: 'legacy' });
    expect(
      applySettingsChangePatch({
        current: {},
        payload: { domains: ['language'], version: 2 },
        lastVersion: 1,
      }),
    ).toEqual({ mode: 'full', reason: 'legacy' });
  });

  it('外部变更（版本跳号）对账后重置基线，下一次补丁正常合并', () => {
    const external = applySettingsChangePatch({
      current: { language: 'old' },
      payload: { domains: ['language'], version: 9, patch: { language: 'external' } },
      lastVersion: 3,
    });
    expect(external.mode).toBe('full');
    const next = applySettingsChangePatch({
      current: { language: 'external' },
      payload: { domains: ['language'], version: 10, patch: { language: 'after' } },
      lastVersion: null,
    });
    expect(next.mode).toBe('patch');
    if (next.mode === 'patch') {
      expect(next.settings.language).toBe('after');
    }
  });

  it('关注域未命中直接跳过（避免无关窗口刷新）', () => {
    const result = applySettingsChangePatch({
      current: {},
      payload: { domains: ['models'], version: 2, patch: { models: {} } },
      lastVersion: 1,
      wantedDomains: ['stt'],
    });
    expect(result).toEqual({ mode: 'skip', reason: 'no-domain' });
  });

  it('补丁只取变更域，未变更域保持原值', () => {
    const result = applySettingsChangePatch({
      current: { agent: { a: 1 }, models: { entries: ['x'] } },
      payload: {
        domains: ['agent'],
        version: 2,
        patch: { agent: { b: 2 }, models: { entries: ['hijack'] } },
      },
      lastVersion: 1,
    });
    expect(result.mode).toBe('patch');
    if (result.mode === 'patch') {
      expect(result.settings.agent).toEqual({ a: 1, b: 2 });
      expect(result.settings.models).toEqual({ entries: ['x'] });
    }
  });
});
