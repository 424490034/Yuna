import {
  DEFAULT_DISCUSSION_STT_SETTINGS,
  DEFAULT_DISCUSSION_TTS_SETTINGS,
  normalizeDiscussionVoiceSettings,
} from '../discussionVoiceSettings';

describe('discussionVoiceSettings', () => {
  it('空入参返回默认值', () => {
    const next = normalizeDiscussionVoiceSettings(undefined);
    expect(next.stt).toEqual(DEFAULT_DISCUSSION_STT_SETTINGS);
    expect(next.tts).toEqual(DEFAULT_DISCUSSION_TTS_SETTINGS);
    expect(next.guideSeen).toBe(false);
  });

  it('非法字段逐键回落默认（mode/protocol/speed）', () => {
    const next = normalizeDiscussionVoiceSettings({
      stt: { mode: 'hack', protocol: 'ws', baseUrl: 123 },
      tts: { mode: 'quantum', speed: 'fast' },
    });
    expect(next.stt.mode).toBe(DEFAULT_DISCUSSION_STT_SETTINGS.mode);
    expect(next.stt.protocol).toBe('openai');
    expect(next.tts.mode).toBe('system');
    expect(next.tts.speed).toBe(1);
  });

  it('合法配置透传', () => {
    const next = normalizeDiscussionVoiceSettings({
      stt: { mode: 'online', protocol: 'funasr', baseUrl: 'http://127.0.0.1:8765', apiKey: 'k', model: 'paraformer', language: 'zh' },
      tts: { mode: 'online', baseUrl: 'https://api.example.com/v1', apiKey: 'k2', model: 'tts-1', voice: 'alloy', speed: 1.2 },
      guideSeen: true,
    });
    expect(next.stt.mode).toBe('online');
    expect(next.stt.protocol).toBe('funasr');
    expect(next.tts.speed).toBeCloseTo(1.2);
    expect(next.guideSeen).toBe(true);
  });
});
