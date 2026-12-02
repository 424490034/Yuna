/**
 * petWeatherModel / usePetWeather 测试：WMO 码映射、气泡文案、环境行、事件定向消费。
 */
/** 环境天气 RPC 替身（用例注入） */
let mockEnvironmentImpl: (body: { fresh?: boolean }) => Promise<unknown> = async () => ({
  data: { city: '', error: 'unavailable' },
});

jest.mock('../../../../../../apis/ai/petDesktop', () => ({
  usePetEnvironment: () => [
    {},
    (payload: { data: { fresh?: boolean } }) => mockEnvironmentImpl(payload.data ?? {}),
  ],
}));

import { act, renderHook } from '@testing-library/react';
import { PET_WEATHER_REFRESH_EVENT } from '../../petMenuModel';
import {
  buildWeatherBubble,
  buildWeatherEnvLine,
  buildWeatherUnavailableBubble,
  describeWeatherCode,
  isWeatherAvailable,
  type WeatherSummary,
} from '../petWeatherModel';
import { usePetWeather, type UsePetWeatherOptions } from '../usePetWeather';

/** 一份成功实况 */
const makeWeather = (overrides: Partial<WeatherSummary> = {}): WeatherSummary => ({
  city: '杭州',
  tempC: 21.4,
  feelsLikeC: 20.1,
  humidity: 63.2,
  windSpeed: 5.5,
  code: 1,
  ...overrides,
});

/** 构造 hook 入参 */
const makeOptions = (overrides: Partial<UsePetWeatherOptions> = {}): UsePetWeatherOptions => ({
  petId: 'main',
  playSpecial: jest.fn(),
  say: jest.fn(),
  ...overrides,
});

describe('describeWeatherCode', () => {
  it('晴/多云/雨/雪/雷暴各自映射图标与描述', () => {
    expect(describeWeatherCode(0)).toEqual({ icon: '☀️', text: '晴' });
    expect(describeWeatherCode(2)).toEqual({ icon: '⛅', text: '局部多云' });
    expect(describeWeatherCode(61)).toEqual({ icon: '🌧️', text: '下雨' });
    expect(describeWeatherCode(71)).toEqual({ icon: '🌨️', text: '下雪' });
    expect(describeWeatherCode(95)).toEqual({ icon: '⛈️', text: '雷暴' });
  });

  it('未知码回落多云，不抛错', () => {
    expect(describeWeatherCode(999)).toEqual({ icon: '⛅', text: '多云' });
  });
});

describe('buildWeatherBubble 文案', () => {
  it('含城市/描述/气温/体感/湿度/风速与粗估说明', () => {
    const text = buildWeatherBubble(makeWeather());
    expect(text).toContain('杭州');
    expect(text).toContain('大部晴朗');
    expect(text).toContain('21.4℃');
    expect(text).toContain('体感 20.1℃');
    expect(text).toContain('湿度 63.2%');
    expect(text).toContain('风速 5.5 km/h');
    expect(text).toContain('不一定准');
  });

  it('城市为空时用兜底称谓', () => {
    expect(buildWeatherBubble(makeWeather({ city: '' }))).toContain('你所在的城市');
  });

  it('失败文案含「这次没查到」', () => {
    expect(buildWeatherUnavailableBubble()).toContain('这次没查到');
  });
});

describe('buildWeatherEnvLine 环境行', () => {
  it('单行紧凑并带粗估说明', () => {
    const line = buildWeatherEnvLine(makeWeather());
    expect(line).toBe('杭州 大部晴朗 21.4℃（体感 20.1℃）、湿度 63.2%、风速 5.5km/h（城市是粗估的，不一定准）');
    expect(line.includes('\n')).toBe(false);
  });
});

describe('isWeatherAvailable 结构判定', () => {
  it('成功结构为真，失败结构与异常值为假', () => {
    expect(isWeatherAvailable(makeWeather())).toBe(true);
    expect(isWeatherAvailable({ city: '', error: 'unavailable' })).toBe(false);
    expect(isWeatherAvailable(null)).toBe(false);
    expect(isWeatherAvailable({ city: 'x' })).toBe(false);
  });
});

describe('usePetWeather 事件消费', () => {
  beforeEach(() => {
    mockEnvironmentImpl = async () => ({ data: makeWeather() });
  });

  it('启动静默预热只更新环境行，不播气泡与动画', async () => {
    const options = makeOptions();
    const { result } = renderHook(() => usePetWeather(options));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.envLine).toContain('杭州');
    expect(options.playSpecial).not.toHaveBeenCalled();
    expect(options.say).not.toHaveBeenCalled();
  });

  it('右键事件强刷：播「看天气」并给本实例气泡', async () => {
    const options = makeOptions();
    const { result } = renderHook(() => usePetWeather(options));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(PET_WEATHER_REFRESH_EVENT, { detail: { petId: 'main' } }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(options.playSpecial).toHaveBeenCalledWith('看天气');
    expect((options.say as jest.Mock).mock.calls[0][0]).toBe('main');
    expect((options.say as jest.Mock).mock.calls[0][1]).toContain('杭州');
    expect(result.current.envLine).toContain('杭州');
  });

  it('定向到其他实例的事件不响应', async () => {
    const options = makeOptions();
    renderHook(() => usePetWeather(options));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(PET_WEATHER_REFRESH_EVENT, { detail: { petId: 'other' } }),
      );
      await Promise.resolve();
    });

    expect(options.playSpecial).not.toHaveBeenCalled();
    expect(options.say).not.toHaveBeenCalled();
  });

  it('睡觉中查询只缓存环境行不打断睡眠', async () => {
    const options = makeOptions({ phaseRef: { current: 'sleep-loop' } });
    const { result } = renderHook(() => usePetWeather(options));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(PET_WEATHER_REFRESH_EVENT, { detail: { petId: 'main' } }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(options.playSpecial).not.toHaveBeenCalled();
    expect(options.say).not.toHaveBeenCalled();
    expect(result.current.envLine).toContain('杭州');
  });

  it('外部服务失败时右键给出未查到气泡，环境行保持空串', async () => {
    mockEnvironmentImpl = async () => ({ data: { city: '', error: 'unavailable' } });
    const options = makeOptions();
    const { result } = renderHook(() => usePetWeather(options));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(PET_WEATHER_REFRESH_EVENT, { detail: { petId: 'main' } }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    expect((options.say as jest.Mock).mock.calls[0][1]).toContain('这次没查到');
    expect(result.current.envLine).toBe('');
  });
});
