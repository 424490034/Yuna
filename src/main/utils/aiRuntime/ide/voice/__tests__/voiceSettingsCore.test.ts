/**
 * voiceSettingsCore 语音转写设置解析单测
 * @jest-environment node
 */
import {
  DEFAULT_EDGE_VOICE,
  DEFAULT_VOICE_STT_SETTINGS,
  DEFAULT_VOICE_TTS_SETTINGS,
  isDshSttEngine,
  isLocalSttEngine,
  normalizeVoiceSttSettings,
  normalizeVoiceTtsSettings,
  resolveStreamReadAloudEnabled,
  resolveTtsDuckGain,
  resolveTtsEngine,
  resolveTtsProfileForEntry,
  resolveVoiceSttLanguageCode,
  resolveVoiceSttSettings,
  resolveVoiceTtsSettings,
  VOICE_STT_ENGINE_VALUES,
  VOICE_STT_LANGUAGE_VALUES,
  VOICE_STT_MODEL_VALUES,
} from '../voiceSettingsCore';

describe('voiceSettingsCore 语音转写设置', () => {
  it('无设置时返回默认值（本地/base/自动）', () => {
    expect(normalizeVoiceSttSettings(undefined)).toEqual(DEFAULT_VOICE_STT_SETTINGS);
    expect(resolveVoiceSttSettings({ settingsRoot: {} })).toEqual(DEFAULT_VOICE_STT_SETTINGS);
  });

  it('合法设置原样保留', () => {
    expect(
      resolveVoiceSttSettings({
        settingsRoot: {
          voice: { sttEngine: 'cloud', sttLocalModel: 'small', sttLanguage: 'en' },
        },
      }),
    ).toEqual({ sttEngine: 'cloud', sttLocalModel: 'small', sttLanguage: 'en' });
  });

  it('非法字段逐项回落默认值', () => {
    expect(
      normalizeVoiceSttSettings({
        sttEngine: 'remote',
        sttLocalModel: 'large',
        sttLanguage: 'fr',
      }),
    ).toEqual(DEFAULT_VOICE_STT_SETTINGS);
  });

  it('非法设置形状整体回落默认值', () => {
    expect(normalizeVoiceSttSettings('broken')).toEqual(DEFAULT_VOICE_STT_SETTINGS);
    expect(resolveVoiceSttSettings({ settingsRoot: { voice: [] } })).toEqual(
      DEFAULT_VOICE_STT_SETTINGS,
    );
  });

  it('语言映射：auto 返回 undefined，zh/en 原样返回', () => {
    expect(resolveVoiceSttLanguageCode('auto')).toBeUndefined();
    expect(resolveVoiceSttLanguageCode('zh')).toBe('zh');
    expect(resolveVoiceSttLanguageCode('en')).toBe('en');
  });

  it('引擎判定与渲染映射值稳定', () => {
    expect(isLocalSttEngine({ ...DEFAULT_VOICE_STT_SETTINGS, sttEngine: 'local' })).toBe(true);
    expect(isLocalSttEngine({ ...DEFAULT_VOICE_STT_SETTINGS, sttEngine: 'cloud' })).toBe(false);
    expect(isDshSttEngine({ ...DEFAULT_VOICE_STT_SETTINGS, sttEngine: 'dsh' })).toBe(true);
    expect(isDshSttEngine({ ...DEFAULT_VOICE_STT_SETTINGS, sttEngine: 'local' })).toBe(false);
    expect(VOICE_STT_ENGINE_VALUES).toEqual(['local', 'cloud', 'dsh']);
    expect(VOICE_STT_MODEL_VALUES).toEqual(['tiny', 'base', 'small']);
    expect(VOICE_STT_LANGUAGE_VALUES).toEqual(['auto', 'zh', 'en']);
  });
});

describe('voiceSettingsCore 语音合成设置', () => {
  it('无设置时返回默认值（系统/晓晓/MMS/空音色/100 音量）', () => {
    expect(normalizeVoiceTtsSettings(undefined)).toEqual(DEFAULT_VOICE_TTS_SETTINGS);
    expect(resolveVoiceTtsSettings({ settingsRoot: {} })).toEqual(DEFAULT_VOICE_TTS_SETTINGS);
    expect(DEFAULT_VOICE_TTS_SETTINGS).toEqual({
      ttsEngine: 'system',
      edgeVoice: DEFAULT_EDGE_VOICE,
      localTtsModel: 'mms-en',
      localTtsVoice: '',
      systemVoice: '',
      rate: null,
      volume: 100,
      duckGain: 25,
      streamReadAloud: false,
      overrides: {},
      ttsCacheEnabled: false,
      ttsCacheLimitMb: 200,
      voiceProfiles: [],
      voiceBindings: {},
    });
  });

  it('合法设置原样保留', () => {
    expect(
      resolveVoiceTtsSettings({
        settingsRoot: {
          voice: {
            ttsEngine: 'local',
            edgeVoice: 'en-US-AriaNeural',
            localTtsModel: 'mms-en',
            localTtsVoice: '  am_female  ',
            systemVoice: ' Microsoft Huihui ',
            ttsRate: 3,
            ttsVolume: 60,
            ttsCacheEnabled: true,
            ttsCacheLimitMb: 512,
          },
        },
      }),
    ).toEqual({
      ttsEngine: 'local',
      edgeVoice: 'en-US-AriaNeural',
      localTtsModel: 'mms-en',
      localTtsVoice: 'am_female',
      systemVoice: 'Microsoft Huihui',
      rate: 3,
      volume: 60,
      duckGain: 25,
      streamReadAloud: false,
      overrides: {},
      ttsCacheEnabled: true,
      ttsCacheLimitMb: 512,
      voiceProfiles: [],
      voiceBindings: {},
    });
  });

  it('非法字段逐项回落默认值', () => {
    expect(
      normalizeVoiceTtsSettings({
        ttsEngine: 'cloud',
        edgeVoice: '   ',
        localTtsModel: 'large',
        localTtsVoice: 42,
        ttsRate: 'fast',
        ttsVolume: 'loud',
      }),
    ).toEqual(DEFAULT_VOICE_TTS_SETTINGS);
  });

  it('非法设置形状整体回落默认值', () => {
    expect(normalizeVoiceTtsSettings('broken')).toEqual(DEFAULT_VOICE_TTS_SETTINGS);
    expect(resolveVoiceTtsSettings({ settingsRoot: { voice: [] } })).toEqual(
      DEFAULT_VOICE_TTS_SETTINGS,
    );
  });

  it('避让增益按百分比换算为 0-1 增益', () => {
    expect(resolveTtsDuckGain({ settingsRoot: {} })).toBeCloseTo(0.25);
    expect(resolveTtsDuckGain({ settingsRoot: { voice: { duckGain: 40 } } })).toBeCloseTo(0.4);
    expect(resolveTtsDuckGain({ settingsRoot: { voice: { duckGain: 180 } } })).toBeCloseTo(1);
  });

  it('缓存开关仅显式 true 生效，容量夹取到 16~4096', () => {
    expect(
      normalizeVoiceTtsSettings({ ttsCacheEnabled: 'yes', ttsCacheLimitMb: 1 }),
    ).toMatchObject({ ttsCacheEnabled: false, ttsCacheLimitMb: 16 });
    expect(
      normalizeVoiceTtsSettings({ ttsCacheEnabled: true, ttsCacheLimitMb: 99999 }),
    ).toMatchObject({ ttsCacheEnabled: true, ttsCacheLimitMb: 4096 });
    expect(
      normalizeVoiceTtsSettings({ ttsCacheEnabled: true, ttsCacheLimitMb: 256 }),
    ).toMatchObject({ ttsCacheEnabled: true, ttsCacheLimitMb: 256 });
  });

  it('流式朗读开关默认关闭且仅显式 true 生效', () => {
    expect(resolveStreamReadAloudEnabled({ settingsRoot: {} })).toBe(false);
    expect(
      resolveStreamReadAloudEnabled({ settingsRoot: { voice: { streamReadAloud: 'yes' } } }),
    ).toBe(false);
    expect(
      resolveStreamReadAloudEnabled({ settingsRoot: { voice: { streamReadAloud: true } } }),
    ).toBe(true);
  });

  it('旧 tts 域作为系统音色/语速兜底', () => {
    expect(
      resolveVoiceTtsSettings({
        settingsRoot: { voice: {}, tts: { voice: 'Microsoft Huihui', rate: -2 } },
      }),
    ).toMatchObject({ systemVoice: 'Microsoft Huihui', rate: -2 });
  });

  it('入口覆盖优先于全局', () => {
    expect(
      resolveTtsProfileForEntry('pet', {
        settingsRoot: {
          voice: {
            ttsEngine: 'edge',
            ttsVolume: 70,
            ttsOverrides: { pet: { engine: 'local', volume: 30 } },
          },
        },
      }),
    ).toMatchObject({ engine: 'local', volume: 30, edgeVoice: DEFAULT_EDGE_VOICE });
  });

  it('系统音色/语速未设置时回退环境变量', () => {
    expect(
      resolveTtsProfileForEntry(undefined, {
        settingsRoot: { voice: { ttsEngine: 'system' } },
        env: { YUAN_TTS_VOICE: 'Env Voice', YUAN_TTS_RATE: '4' },
      }),
    ).toMatchObject({ systemVoice: 'Env Voice', rate: 4 });
  });

  it('resolveTtsEngine 读取当前引擎', () => {
    expect(resolveTtsEngine({ settingsRoot: {} })).toBe('system');
    expect(resolveTtsEngine({ settingsRoot: { voice: { ttsEngine: 'edge' } } })).toBe('edge');
    expect(resolveTtsEngine({ settingsRoot: { voice: { ttsEngine: 'local' } } })).toBe('local');
  });
});
