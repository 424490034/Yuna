/**
 * 音色档案调用方接线测试（tts-voice-profiles Task 3）
 *
 * 覆盖：profile 解析统一入口在档案绑定/未绑定两种形态下的合并语义——
 * 有绑定 → 引擎收到档案合并后的 profile；无绑定 → 与现状逐字段一致（零破坏）
 * @jest-environment node
 */
import { resolveTtsProfile, resolveTtsProfileWithVoiceProfile, DEFAULT_VOICE_TTS_SETTINGS as DEFAULT_VOICE_TTS_SETTINGS_FOR_TEST, type VoiceTtsSettings } from '../../../../../../shared/ide/voiceTtsSettings';

/** 构造含档案绑定的设置（完整形状） */
function makeSettingsWithBinding(): VoiceTtsSettings {
  return {
    ...DEFAULT_VOICE_TTS_SETTINGS_FOR_TEST,
    voiceProfiles: [
      { id: 'vp-edge', label: '晓晓档案', engine: 'edge', edgeVoice: 'zh-CN-YunxiNeural' },
    ],
    voiceBindings: { readAloud: 'vp-edge' },
  };
}

describe('调用方档案接线（resolveTtsProfileWithVoiceProfile 组合语义）', () => {
  it('绑定档案：组合解析覆盖为档案 engine=edge + edgeVoice', () => {
    // info 直接验证组合函数语义（接线实现即此组合）：绑定档案生效
    const settings = makeSettingsWithBinding();
    const merged = resolveTtsProfileWithVoiceProfile(settings, 'readAloud');
    expect(merged.engine).toBe('edge');
    expect(merged.edgeVoice).toBe('zh-CN-YunxiNeural');
    expect(merged.gptsovitsVoiceId).toBeUndefined();
  });

  it('无绑定：合并结果与直接 resolveTtsProfile 一致（零破坏）', () => {
    const settings = { ...makeSettingsWithBinding(), voiceBindings: {} };
    const base = resolveTtsProfile(settings, 'pet');
    const merged = resolveTtsProfileWithVoiceProfile(settings, 'pet');
    expect(merged).toEqual(base);
    expect(merged.gptsovitsVoiceId).toBeUndefined();
  });

  it('悬空绑定（档案被删）静默回落直接解析结果', () => {
    const settings = { ...makeSettingsWithBinding(), voiceBindings: { readAloud: 'vp-gone' } };
    const merged = resolveTtsProfileWithVoiceProfile(settings, 'readAloud');
    expect(merged).toEqual(resolveTtsProfile(settings, 'readAloud'));
  });
});

describe('resolveVoiceProfileForEntry 档案解析链', () => {
  it('explicitId 命中档案；无匹配返回 null；未绑定返回 null', async () => {
    const { resolveVoiceProfileForEntry } = await import('../voiceSettingsCore');
    const settingsRoot = {
      voice: {
        voiceProfiles: [{ id: 'vp-edge', label: '晓晓', engine: 'edge', edgeVoice: 'zh-CN-YunxiNeural' }],
        voiceBindings: { pet: 'vp-edge' },
      },
    };
    expect(resolveVoiceProfileForEntry('pet', undefined, { settingsRoot })?.id).toBe('vp-edge');
    expect(resolveVoiceProfileForEntry('readAloud', 'vp-edge', { settingsRoot })?.id).toBe('vp-edge');
    expect(resolveVoiceProfileForEntry('readAloud', undefined, { settingsRoot })).toBeNull();
    expect(resolveVoiceProfileForEntry('readAloud', 'vp-gone', { settingsRoot })).toBeNull();
  });
});
