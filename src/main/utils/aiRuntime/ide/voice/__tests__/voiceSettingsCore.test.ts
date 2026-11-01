/**
 * voiceSettingsCore 语音转写设置解析单测
 * @jest-environment node
 */
import {
  DEFAULT_EDGE_VOICE,
  DEFAULT_VOICE_STT_SETTINGS,
  DEFAULT_VOICE_TTS_SETTINGS,
  isLocalSttEngine,
  normalizeVoiceSttSettings,
  normalizeVoiceTtsSettings,
  resolveTtsEngine,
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
    expect(VOICE_STT_ENGINE_VALUES).toEqual(['local', 'cloud']);
    expect(VOICE_STT_MODEL_VALUES).toEqual(['tiny', 'base', 'small']);
    expect(VOICE_STT_LANGUAGE_VALUES).toEqual(['auto', 'zh', 'en']);
  });
});

describe('voiceSettingsCore 语音合成设置', () => {
  it('无设置时返回默认值（系统/晓晓/kokoro/空音色）', () => {
    expect(normalizeVoiceTtsSettings(undefined)).toEqual(DEFAULT_VOICE_TTS_SETTINGS);
    expect(resolveVoiceTtsSettings({ settingsRoot: {} })).toEqual(DEFAULT_VOICE_TTS_SETTINGS);
    expect(DEFAULT_VOICE_TTS_SETTINGS).toEqual({
      ttsEngine: 'system',
      edgeVoice: DEFAULT_EDGE_VOICE,
      localTtsModel: 'kokoro',
      localTtsVoice: '',
    });
  });

  it('合法设置原样保留', () => {
    expect(
      resolveVoiceTtsSettings({
        settingsRoot: {
          voice: {
            ttsEngine: 'local',
            edgeVoice: 'en-US-AriaNeural',
            localTtsModel: 'speecht5',
            localTtsVoice: '  am_female  ',
          },
        },
      }),
    ).toEqual({
      ttsEngine: 'local',
      edgeVoice: 'en-US-AriaNeural',
      localTtsModel: 'speecht5',
      localTtsVoice: 'am_female',
    });
  });

  it('非法字段逐项回落默认值', () => {
    expect(
      normalizeVoiceTtsSettings({
        ttsEngine: 'cloud',
        edgeVoice: '   ',
        localTtsModel: 'large',
        localTtsVoice: 42,
      }),
    ).toEqual(DEFAULT_VOICE_TTS_SETTINGS);
  });

  it('非法设置形状整体回落默认值', () => {
    expect(normalizeVoiceTtsSettings('broken')).toEqual(DEFAULT_VOICE_TTS_SETTINGS);
    expect(resolveVoiceTtsSettings({ settingsRoot: { voice: [] } })).toEqual(
      DEFAULT_VOICE_TTS_SETTINGS,
    );
  });

  it('resolveTtsEngine 读取当前引擎', () => {
    expect(resolveTtsEngine({ settingsRoot: {} })).toBe('system');
    expect(resolveTtsEngine({ settingsRoot: { voice: { ttsEngine: 'edge' } } })).toBe('edge');
    expect(resolveTtsEngine({ settingsRoot: { voice: { ttsEngine: 'local' } } })).toBe('local');
  });
});
