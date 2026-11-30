/**
 * 主持人模式音色映射单测：固定角色确定性映射 / custom 轮转 / 缺失静默回退
 *
 * @jest-environment node
 */
import { DEFAULT_VOICE_ID, MODERATOR_VOICE_MAP, MODERATOR_VOICE_POOL, resolveSpeakerVoice } from '../moderatorVoices';
import type { DiscussionVoiceSettings } from '../../../../../../../shared/ide/discussionVoiceSettings';

/** 构造生效配置（用户默认音色 default-voice；resolveSpeakerVoice 取 tts 段） */
function makeVoices(voice = 'default-voice'): DiscussionVoiceSettings {
  return {
    stt: { mode: 'local', protocol: 'openai', baseUrl: '', apiKey: '', model: '', language: 'zh' },
    tts: { mode: 'online', baseUrl: 'https://127.0.0.1:1', apiKey: 'k', model: 'm', voice, speed: 1 },
  };
}

/** 取生效 tts 配置（resolveSpeakerVoice voices 参数类型） */
function ttsOf(voices: DiscussionVoiceSettings): DiscussionVoiceSettings['tts'] {
  return voices.tts;
}

/** 主持人映射固定表第一项 */
test('主持人音色取固定表第一项', () => {
  expect(resolveSpeakerVoice({ id: 'm', name: '主持人', roleType: 'moderator' }, ttsOf(makeVoices()))).toBe(
    MODERATOR_VOICE_MAP.moderator,
  );
  expect(MODERATOR_VOICE_POOL[0]).toBe(MODERATOR_VOICE_MAP.moderator);
});

/** 固定角色确定性映射：同 roleType 两次解析结果一致 */
test('frontend 音色确定性映射', () => {
  const speaker = { id: 'e1', name: '前端专家', roleType: 'frontend' };
  expect(resolveSpeakerVoice(speaker, ttsOf(makeVoices()))).toBe(resolveSpeakerVoice(speaker, ttsOf(makeVoices())));
  expect(resolveSpeakerVoice(speaker, ttsOf(makeVoices()))).toBe(MODERATOR_VOICE_MAP.frontend);
});

/** team_lead 归入主持人音色 */
test('team_lead 使用主持人音色', () => {
  expect(resolveSpeakerVoice({ id: 'e2', name: '队长', roleType: 'team_lead' }, ttsOf(makeVoices()))).toBe(
    MODERATOR_VOICE_MAP.moderator,
  );
});

/** custom/未知按名字哈希在候选池内轮转且结果确定 */
test('custom 音色哈希轮转且确定', () => {
  const a = resolveSpeakerVoice({ id: 'e9', name: '写手', roleType: 'custom' }, ttsOf(makeVoices()));
  const b = resolveSpeakerVoice({ id: 'e9', name: '写手', roleType: 'custom' }, ttsOf(makeVoices()));
  expect(a).toBe(b);
  expect(MODERATOR_VOICE_POOL).toContain(a);
});

/** 不同 id 轮转可命中不同音色（哈希分布性） */
test('不同 id 轮转分布', () => {
  const values = new Set(
    Array.from({ length: 12 }, (_, i) => resolveSpeakerVoice({ id: `e${i}`, name: `写手${i}`, roleType: 'custom' }, ttsOf(makeVoices()))),
  );
  expect(values.size).toBeGreaterThan(1);
});

/** 映射指向不存在音色时静默回默认，不抛错 */
test('音色缺失回退默认', () => {
  const broken = { ...MODERATOR_VOICE_MAP, frontend: 'not-exist-voice' };
  expect(resolveSpeakerVoice({ id: 'e1', name: 'x', roleType: 'frontend' }, ttsOf(makeVoices()), broken)).toBe(DEFAULT_VOICE_ID);
});

/** 固定映射表项为空串时回默认 */
test('映射空串回默认', () => {
  const broken = { ...MODERATOR_VOICE_MAP, qa: '' };
  expect(resolveSpeakerVoice({ id: 'e1', name: 'x', roleType: 'qa' }, ttsOf(makeVoices()), broken)).toBe(DEFAULT_VOICE_ID);
});

/** speaker 缺省时回默认音色（单助手路径） */
test('speaker 缺省回默认', () => {
  expect(resolveSpeakerVoice(undefined, ttsOf(makeVoices()))).toBe(DEFAULT_VOICE_ID);
});
