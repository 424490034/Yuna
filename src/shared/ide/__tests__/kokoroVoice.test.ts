// info Kokoro 音色与语速契约测试
import {
  DEFAULT_KOKORO_VOICE,
  KOKORO_VOICES,
  rateToKokoroSpeed,
  resolveKokoroVoice,
} from '../kokoroVoice';
import { LOCAL_TTS_MODELS } from '../localVoiceModels';

describe('Kokoro 音色契约', () => {
  it('默认音色在精选清单内', () => {
    expect(KOKORO_VOICES.some((voice) => voice.id === DEFAULT_KOKORO_VOICE)).toBe(true);
  });

  it('已登记音色原样返回（去除空白）', () => {
    expect(resolveKokoroVoice('  af_bella  ')).toBe('af_bella');
  });

  it('未知或非字符串回落默认音色', () => {
    expect(resolveKokoroVoice('unknown')).toBe(DEFAULT_KOKORO_VOICE);
    expect(resolveKokoroVoice('')).toBe(DEFAULT_KOKORO_VOICE);
    expect(resolveKokoroVoice(42)).toBe(DEFAULT_KOKORO_VOICE);
  });

  it('本地模型目录登记 Kokoro 后端', () => {
    expect(LOCAL_TTS_MODELS.kokoro.backend).toBe('kokoro');
    expect(LOCAL_TTS_MODELS.kokoro.repo).toBe('onnx-community/Kokoro-82M-v1.0-ONNX');
    expect(LOCAL_TTS_MODELS.kokoro.supportsVoice).toBe(true);
  });
});

describe('Kokoro 语速映射', () => {
  it('未设置或 0 表示原速', () => {
    expect(rateToKokoroSpeed(null)).toBe(1);
    expect(rateToKokoroSpeed(undefined)).toBe(1);
    expect(rateToKokoroSpeed(0)).toBe(1);
  });

  it('按 -10~10 对称映射到 0.5~2 倍并夹取', () => {
    expect(rateToKokoroSpeed(10)).toBe(2);
    expect(rateToKokoroSpeed(-10)).toBe(0.5);
    expect(rateToKokoroSpeed(5)).toBe(1.5);
    expect(rateToKokoroSpeed(-5)).toBeCloseTo(1 / 1.5);
    expect(rateToKokoroSpeed(99)).toBe(2);
  });
});
