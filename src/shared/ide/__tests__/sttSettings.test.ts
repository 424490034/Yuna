import {
  DEFAULT_STT_SETTINGS,
  normalizeSttSettings,
  resolveSttLanguageCode,
} from '../sttSettings';

describe('normalizeSttSettings', () => {
  it('缺省返回默认设置（含默认提交策略）', () => {
    expect(normalizeSttSettings(undefined)).toEqual(DEFAULT_STT_SETTINGS);
    expect(normalizeSttSettings(null)).toEqual(DEFAULT_STT_SETTINGS);
  });

  it('保留合法提交策略', () => {
    expect(normalizeSttSettings({ enabled: true, language: 'zh', submitTrigger: 'say-submit' })).toEqual({
      enabled: true,
      language: 'zh',
      submitTrigger: 'say-submit',
    });
  });

  it('旧快照缺少提交策略时回落默认值', () => {
    expect(normalizeSttSettings({ enabled: true, language: 'en' })).toEqual({
      enabled: true,
      language: 'en',
      submitTrigger: DEFAULT_STT_SETTINGS.submitTrigger,
    });
  });

  it('非法策略与语言回落默认值', () => {
    expect(
      normalizeSttSettings({ enabled: 'yes', language: 'fr', submitTrigger: 'always' }),
    ).toEqual({
      enabled: false,
      language: 'auto',
      submitTrigger: DEFAULT_STT_SETTINGS.submitTrigger,
    });
  });
});

describe('resolveSttLanguageCode', () => {
  it('自动检测不传语言码', () => {
    expect(resolveSttLanguageCode('auto')).toBeUndefined();
  });

  it('固定语种返回语言码', () => {
    expect(resolveSttLanguageCode('zh')).toBe('zh');
    expect(resolveSttLanguageCode('en')).toBe('en');
  });
});
