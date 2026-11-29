/**
 * 音色档案契约测试（tts-voice-profiles Task 1/2）
 *
 * 覆盖：归一化回落矩阵 / 档案合并矩阵 / resolve 解析链（explicitId > 绑定 > 无档案）
 */
import {
  DEFAULT_VOICE_TTS_SETTINGS,
  normalizeVoiceTtsSettings,
  resolveTtsProfile,
  resolveTtsProfileWithVoiceProfile,
  mergeVoiceProfile,
  type VoiceProfile,
  type VoiceTtsSettings,
} from '../../../../../../shared/ide/voiceTtsSettings';

/** 构造 edge 档案 */
function makeEdgeProfile(patch: Partial<VoiceProfile> = {}): VoiceProfile {
  return { id: 'vp-edge', label: '晓晓档案', engine: 'edge', edgeVoice: 'zh-CN-YunxiNeural', ...patch };
}

/** 构造 gptsovits 档案 */
function makeSovitsProfile(patch: Partial<VoiceProfile> = {}): VoiceProfile {
  return { id: 'vp-sovits', label: '声优档案', engine: 'gptsovits', gptsovitsVoiceId: 'voice-xiaobei', ...patch };
}

/** 构造带档案的设置 */
function makeSettings(profiles: VoiceProfile[], bindings: VoiceTtsSettings['voiceBindings'] = {}): VoiceTtsSettings {
  return { ...DEFAULT_VOICE_TTS_SETTINGS, voiceProfiles: profiles, voiceBindings: bindings };
}

describe('normalizeVoiceTtsSettings 档案归一化', () => {
  it('合法档案全保留：edge 与 gptsovits 各字段落位', () => {
    const settings = normalizeVoiceTtsSettings({
      voiceProfiles: [makeEdgeProfile(), makeSovitsProfile()],
      voiceBindings: { readAloud: 'vp-edge' },
    });
    expect(settings.voiceProfiles).toHaveLength(2);
    expect(settings.voiceBindings.readAloud).toBe('vp-edge');
  });

  it('非法档案逐条剔除：空 id / 空 label / 非法引擎 / 对应音色字段缺失', () => {
    const settings = normalizeVoiceTtsSettings({
      voiceProfiles: [
        makeEdgeProfile({ id: '' }),
        makeEdgeProfile({ label: '  ' }),
        makeEdgeProfile({ engine: 'system' as VoiceProfile['engine'] }),
        makeEdgeProfile({ edgeVoice: '' }),
        makeSovitsProfile({ gptsovitsVoiceId: '' }),
        makeEdgeProfile(),
      ],
    });
    expect(settings.voiceProfiles).toHaveLength(1);
    expect(settings.voiceProfiles[0]?.id).toBe('vp-edge');
  });

  it('档案 rate 非法回落 null；volume 超界夹取 0-100', () => {
    const settings = normalizeVoiceTtsSettings({
      voiceProfiles: [makeEdgeProfile({ rate: 'x' as unknown as number, volume: 250 })],
    });
    expect(settings.voiceProfiles[0]?.rate).toBeNull();
    expect(settings.voiceProfiles[0]?.volume).toBe(100);
  });

  it('绑定剔除：指向不存在档案 / 非法入口键', () => {
    const settings = normalizeVoiceTtsSettings({
      voiceProfiles: [makeEdgeProfile()],
      voiceBindings: { readAloud: 'vp-gone', unknownEntry: 'vp-edge', pet: 'vp-edge' },
    } as unknown as { voiceProfiles: VoiceProfile[]; voiceBindings: Record<string, string> });
    expect(settings.voiceBindings.readAloud).toBeUndefined();
    expect(settings.voiceBindings.pet).toBe('vp-edge');
    expect((settings.voiceBindings as Record<string, unknown>).unknownEntry).toBeUndefined();
  });

  it('缺省回空：旧配置零迁移（无字段时默认空列表空绑定）', () => {
    const settings = normalizeVoiceTtsSettings(undefined);
    expect(settings.voiceProfiles).toEqual([]);
    expect(settings.voiceBindings).toEqual({});
  });
});

describe('mergeVoiceProfile 档案合并矩阵', () => {
  /** 构造本地引擎基础 profile（模拟入口 overrides 结果） */
  function makeBaseProfile(): ReturnType<typeof resolveTtsProfile> {
    return { ...resolveTtsProfile(DEFAULT_VOICE_TTS_SETTINGS, 'readAloud'), engine: 'local', localTtsModel: 'kokoro', rate: 2, volume: 60 };
  }

  it('edge 档案全量覆盖：engine 切 edge + edgeVoice 覆盖；rate undefined 跟随 base；volume 显式覆盖', () => {
    const merged = mergeVoiceProfile(makeBaseProfile(), makeEdgeProfile({ volume: 80 }));
    expect(merged.engine).toBe('edge');
    expect(merged.edgeVoice).toBe('zh-CN-YunxiNeural');
    expect(merged.rate).toBe(2);
    expect(merged.volume).toBe(80);
    expect(merged.gptsovitsVoiceId).toBeUndefined();
  });

  it('gptsovits 档案覆盖：engine 切 local(gptsovits 模型语义由引擎消费) + 写 gptsovitsVoiceId；档案 rate 显式覆盖 base', () => {
    const merged = mergeVoiceProfile(makeBaseProfile(), makeSovitsProfile({ rate: 4 }));
    expect(merged.gptsovitsVoiceId).toBe('voice-xiaobei');
    expect(merged.rate).toBe(4);
  });

  it('档案 rate=null 表示显式重置为引擎默认', () => {
    const merged = mergeVoiceProfile(makeBaseProfile(), makeEdgeProfile({ rate: null }));
    expect(merged.rate).toBeNull();
  });
});

describe('resolveTtsProfileWithVoiceProfile 解析链', () => {
  it('explicitId 优先于入口绑定', () => {
    const settings = makeSettings([makeEdgeProfile(), makeSovitsProfile()], { readAloud: 'vp-edge' });
    const merged = resolveTtsProfileWithVoiceProfile(settings, 'readAloud', 'vp-sovits');
    expect(merged.gptsovitsVoiceId).toBe('voice-xiaobei');
  });

  it('无 explicitId 时用入口绑定', () => {
    const settings = makeSettings([makeEdgeProfile()], { readAloud: 'vp-edge' });
    const merged = resolveTtsProfileWithVoiceProfile(settings, 'readAloud');
    expect(merged.engine).toBe('edge');
    expect(merged.edgeVoice).toBe('zh-CN-YunxiNeural');
  });

  it('无绑定无档案：返回与 resolveTtsProfile 一致的结果（gptsovitsVoiceId undefined）', () => {
    const settings = makeSettings([]);
    const base = resolveTtsProfile(settings, 'pet');
    const merged = resolveTtsProfileWithVoiceProfile(settings, 'pet');
    expect(merged).toEqual(base);
    expect(merged.gptsovitsVoiceId).toBeUndefined();
  });

  it('悬空 explicitId（档案已删）静默回落原 profile', () => {
    const settings = makeSettings([makeEdgeProfile()], { readAloud: 'vp-edge' });
    const base = resolveTtsProfile(settings, 'readAloud');
    const merged = resolveTtsProfileWithVoiceProfile(settings, 'readAloud', 'vp-gone');
    expect(merged).toEqual(base);
  });
});
