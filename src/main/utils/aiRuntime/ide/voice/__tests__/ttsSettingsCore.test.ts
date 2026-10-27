/**
 * 朗读参数解析核心单测（设置项 > 环境变量 > 内置缺省）
 *
 * @jest-environment node
 */
import {
  TTS_RATE_ENV,
  TTS_VOICE_ENV,
  resolveTtsOptions,
} from '../ttsSettingsCore';

describe('ttsSettingsCore 朗读参数解析', () => {
  it('无设置无环境变量时返回空参数（内置缺省不覆盖系统默认）', () => {
    expect(resolveTtsOptions({ settingsRoot: {}, env: {} })).toEqual({});
  });

  it('环境变量单独生效', () => {
    expect(
      resolveTtsOptions({
        settingsRoot: {},
        env: { [TTS_VOICE_ENV]: 'Microsoft Xiaoxiao', [TTS_RATE_ENV]: '3' },
      }),
    ).toEqual({ voice: 'Microsoft Xiaoxiao', rate: 3 });
  });

  it('设置项优先于环境变量', () => {
    expect(
      resolveTtsOptions({
        settingsRoot: { tts: { voice: '设置音色', rate: -2 } },
        env: { [TTS_VOICE_ENV]: '环境音色', [TTS_RATE_ENV]: '5' },
      }),
    ).toEqual({ voice: '设置音色', rate: -2 });
  });

  it('设置项未设置的字段逐项回落环境变量', () => {
    expect(
      resolveTtsOptions({
        settingsRoot: { tts: { voice: '', rate: null } },
        env: { [TTS_VOICE_ENV]: '  环境音色  ', [TTS_RATE_ENV]: '1.6' },
      }),
    ).toEqual({ voice: '环境音色', rate: 2 });
  });

  it('非法环境变量语速被忽略', () => {
    expect(
      resolveTtsOptions({
        settingsRoot: {},
        env: { [TTS_RATE_ENV]: 'abc' },
      }),
    ).toEqual({});
  });

  it('环境变量语速超出区间被 clamp', () => {
    expect(
      resolveTtsOptions({ settingsRoot: {}, env: { [TTS_RATE_ENV]: '99' } }),
    ).toEqual({ rate: 10 });
  });

  it('非法设置形状整体回落环境变量', () => {
    expect(
      resolveTtsOptions({
        settingsRoot: { tts: 'broken' },
        env: { [TTS_VOICE_ENV]: '环境音色' },
      }),
    ).toEqual({ voice: '环境音色' });
  });

  it('设置项音色为空白视为未设置并回落环境变量', () => {
    expect(
      resolveTtsOptions({
        settingsRoot: { tts: { voice: '   ', rate: 4 } },
        env: { [TTS_VOICE_ENV]: '环境音色' },
      }),
    ).toEqual({ voice: '环境音色', rate: 4 });
  });
});
