import {
  DEFAULT_EDGE_VOICE,
  DEFAULT_TTS_VOLUME,
  DEFAULT_VOICE_TTS_ENGINE,
  hasTtsOverride,
  isTtsEntryId,
  normalizeVoiceTtsSettings,
  resolveTtsProfile,
} from '../voiceTtsSettings';

describe('normalizeVoiceTtsSettings 全局字段', () => {
  it('空输入回落默认值', () => {
    const settings = normalizeVoiceTtsSettings(undefined);
    expect(settings.ttsEngine).toBe(DEFAULT_VOICE_TTS_ENGINE);
    expect(settings.edgeVoice).toBe(DEFAULT_EDGE_VOICE);
    expect(settings.systemVoice).toBe('');
    expect(settings.rate).toBeNull();
    expect(settings.volume).toBe(DEFAULT_TTS_VOLUME);
    expect(settings.duckGain).toBe(25);
    expect(settings.streamReadAloud).toBe(false);
    expect(settings.overrides).toEqual({});
  });

  it('流式朗读开关仅显式 true 生效', () => {
    expect(normalizeVoiceTtsSettings({ streamReadAloud: true }).streamReadAloud).toBe(true);
    expect(normalizeVoiceTtsSettings({ streamReadAloud: 'true' }).streamReadAloud).toBe(false);
  });

  it('读取新字段并夹取音量', () => {
    const settings = normalizeVoiceTtsSettings({
      ttsEngine: 'edge',
      edgeVoice: 'zh-CN-YunxiNeural',
      systemVoice: ' Microsoft Huihui ',
      ttsRate: 4,
      ttsVolume: 180,
    });
    expect(settings.ttsEngine).toBe('edge');
    expect(settings.systemVoice).toBe('Microsoft Huihui');
    expect(settings.rate).toBe(4);
    expect(settings.volume).toBe(100);
  });

  it('旧 tts 域仅在新字段缺失时兜底', () => {
    const legacy = { voice: 'Microsoft Huihui', rate: -3 };
    const fallback = normalizeVoiceTtsSettings({ ttsEngine: 'system' }, legacy);
    expect(fallback.systemVoice).toBe('Microsoft Huihui');
    expect(fallback.rate).toBe(-3);
    const preferred = normalizeVoiceTtsSettings(
      { systemVoice: 'Microsoft Yaoyao', ttsRate: 2 },
      legacy,
    );
    expect(preferred.systemVoice).toBe('Microsoft Yaoyao');
    expect(preferred.rate).toBe(2);
  });
});

describe('normalizeVoiceTtsSettings 入口覆盖', () => {
  it('只保留显式合法字段，非法入口剔除', () => {
    const settings = normalizeVoiceTtsSettings({
      ttsEngine: 'edge',
      ttsOverrides: {
        pet: { engine: 'local', localTtsModel: 'gptsovits', volume: 40, rate: -2 },
        readAloud: { engine: 'bogus', edgeVoice: '  ' },
        unknown: { engine: 'edge' },
      },
    });
    expect(settings.overrides.pet).toEqual({
      engine: 'local',
      localTtsModel: 'gptsovits',
      volume: 40,
      rate: -2,
    });
    expect(settings.overrides.readAloud).toBeUndefined();
    expect(settings.overrides.unknown).toBeUndefined();
  });

  it('空覆盖对象直接剔除', () => {
    const settings = normalizeVoiceTtsSettings({ ttsOverrides: { pet: {} } });
    expect(settings.overrides).toEqual({});
  });

  it('Kokoro 模型与音色写入设置后归一保留', () => {
    const settings = normalizeVoiceTtsSettings({
      ttsEngine: 'local',
      localTtsModel: 'kokoro',
      localTtsVoice: ' af_bella ',
      ttsRate: 3,
    });
    expect(settings.ttsEngine).toBe('local');
    expect(settings.localTtsModel).toBe('kokoro');
    expect(settings.localTtsVoice).toBe('af_bella');
    expect(settings.rate).toBe(3);
  });
});

describe('resolveTtsProfile', () => {
  const settings = normalizeVoiceTtsSettings({
    ttsEngine: 'edge',
    edgeVoice: 'zh-CN-YunxiNeural',
    localTtsModel: 'mms-en',
    localTtsVoice: 'af_heart',
    systemVoice: 'Microsoft Huihui',
    ttsRate: 1,
    ttsVolume: 80,
    ttsOverrides: {
      pet: { engine: 'local', localTtsModel: 'gptsovits', volume: 50 },
      onebot: { engine: 'system' },
    },
  });

  it('无入口时返回全局值', () => {
    expect(resolveTtsProfile(settings)).toEqual({
      engine: 'edge',
      edgeVoice: 'zh-CN-YunxiNeural',
      localTtsModel: 'mms-en',
      localTtsVoice: 'af_heart',
      systemVoice: 'Microsoft Huihui',
      rate: 1,
      volume: 80,
    });
  });

  it('入口覆盖与全局逐字段合并', () => {
    expect(resolveTtsProfile(settings, 'pet')).toMatchObject({
      engine: 'local',
      localTtsModel: 'gptsovits',
      volume: 50,
      edgeVoice: 'zh-CN-YunxiNeural',
      rate: 1,
    });
  });

  it('未配置的入口跟随全局', () => {
    expect(resolveTtsProfile(settings, 'readAloud').engine).toBe('edge');
    expect(hasTtsOverride(settings, 'readAloud')).toBe(false);
    expect(hasTtsOverride(settings, 'pet')).toBe(true);
  });
});

describe('isTtsEntryId', () => {
  it('仅接受三个入口标识', () => {
    expect(isTtsEntryId('readAloud')).toBe(true);
    expect(isTtsEntryId('pet')).toBe(true);
    expect(isTtsEntryId('onebot')).toBe(true);
    expect(isTtsEntryId('other')).toBe(false);
  });
});
