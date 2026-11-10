// info 本地语音模型目录契约测试
import {
  DEFAULT_LOCAL_STT_TIER,
  DEFAULT_LOCAL_TTS_MODEL,
  LOCAL_STT_MODELS,
  LOCAL_TTS_MODELS,
} from '../localVoiceModels';

describe('localVoiceModels 目录契约', () => {
  it('包含三档 STT 模型且字段完整', () => {
    const tiers = ['tiny', 'base', 'small'];
    expect(Object.keys(LOCAL_STT_MODELS).sort()).toEqual(tiers.sort());

    for (const tier of tiers) {
      const spec = LOCAL_STT_MODELS[tier as keyof typeof LOCAL_STT_MODELS];
      expect(spec.tier).toBe(tier);
      expect(spec.repo).toBe(`Xenova/whisper-${tier}`);
      expect(spec.dtype).toBe('q8');
      expect(spec.approxSizeMb).toBeGreaterThan(0);
      expect(typeof spec.multilingual).toBe('boolean');
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.description.length).toBeGreaterThan(0);
    }
  });

  it('STT 体积符合约定量级', () => {
    expect(LOCAL_STT_MODELS.tiny.approxSizeMb).toBe(40);
    expect(LOCAL_STT_MODELS.base.approxSizeMb).toBe(150);
    expect(LOCAL_STT_MODELS.small.approxSizeMb).toBe(500);
  });

  it('包含 Kokoro、MMS 与 GPT-SoVITS 三个 TTS 模型', () => {
    expect(Object.keys(LOCAL_TTS_MODELS).sort()).toEqual(['gptsovits', 'kokoro', 'mms-en']);
    expect(LOCAL_TTS_MODELS.gptsovits.backend).toBe('gptsovits');
    expect(LOCAL_TTS_MODELS.kokoro.backend).toBe('kokoro');
    expect(LOCAL_TTS_MODELS.kokoro.repo).toBe('onnx-community/Kokoro-82M-v1.1-zh-ONNX');
    expect(LOCAL_TTS_MODELS.kokoro.approxSizeMb).toBe(330);
    expect(LOCAL_TTS_MODELS.kokoro.supportsVoice).toBe(true);
    expect(LOCAL_TTS_MODELS['mms-en'].backend).toBe('transformers');
    expect(LOCAL_TTS_MODELS['mms-en'].repo).toBe('Xenova/mms-tts-eng');
  });

  it('默认档位与默认模型符合约定', () => {
    expect(DEFAULT_LOCAL_STT_TIER).toBe('base');
    expect(DEFAULT_LOCAL_TTS_MODEL).toBe('kokoro');
  });
});
