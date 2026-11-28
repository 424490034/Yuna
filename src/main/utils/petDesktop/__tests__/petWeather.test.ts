/**
 * 桌宠环境天气：30 分钟缓存命中/fresh 强刷/城市覆盖跳过 IP 定位/失败降级/URL 与字段解析
 *
 * @jest-environment node
 */
import { getEnvironment, resetPetWeatherCache } from '../petWeather';

/** 可控环境城市设置（用例内重设，模拟设置页输入） */
let citySetting = '';

// info 设置存储用内存桩替代，仅暴露环境城市字段
jest.mock('../petSettingsStore', () => ({
  getPetSettingsStore: () => ({
    getSettings: () => ({ environmentCity: citySetting }),
  }),
}));

/** 构造 JSON 响应 */
const jsonResponse = (payload: unknown, status = 200): Response =>
  new Response(JSON.stringify(payload), { status });

/** IP 定位响应 */
const ipPayload = { status: 'success', city: '深圳', lat: 22.54, lon: 114.06 };

/** 天气响应 */
const weatherPayload = {
  current: {
    temperature_2m: 21.5,
    apparent_temperature: 20.1,
    relative_humidity_2m: 66,
    wind_speed_10m: 3.4,
    weather_code: 2,
  },
};

/** 地理编码响应 */
const geocodePayload = {
  results: [{ name: '北京市', latitude: 39.9, longitude: 116.4, country: '中国' }],
};

describe('getEnvironment', () => {
  /** 原始 fetch 备份 */
  let originalFetch: typeof globalThis.fetch;
  /** fetch 桩 */
  const fetchMock = jest.fn();
  /** 时间桩 */
  let nowSpy: jest.SpyInstance<number, []>;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
    nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    citySetting = '';
    resetPetWeatherCache();
    fetchMock.mockReset();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    nowSpy.mockRestore();
  });

  test('30 分钟内二次调用命中缓存不发请求', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(ipPayload))
      .mockResolvedValueOnce(jsonResponse(weatherPayload));

    const first = await getEnvironment({});
    const second = await getEnvironment({});

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(second).toEqual(first);
  });

  test('fresh=true 跳过缓存重新拉取', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(ipPayload))
      .mockResolvedValueOnce(jsonResponse(weatherPayload))
      .mockResolvedValueOnce(jsonResponse(ipPayload))
      .mockResolvedValueOnce(jsonResponse(weatherPayload));

    await getEnvironment({});
    await getEnvironment({ fresh: true });

    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  test('超过 30 分钟缓存过期重新拉取', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(ipPayload))
      .mockResolvedValueOnce(jsonResponse(weatherPayload))
      .mockResolvedValueOnce(jsonResponse(ipPayload))
      .mockResolvedValueOnce(jsonResponse(weatherPayload));

    await getEnvironment({});
    nowSpy.mockReturnValue(1_000_000 + 30 * 60 * 1000 + 1);
    await getEnvironment({});

    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  test('environmentCity 非空时跳过 IP 定位走地理编码', async () => {
    citySetting = '北京';
    fetchMock
      .mockResolvedValueOnce(jsonResponse(geocodePayload))
      .mockResolvedValueOnce(jsonResponse(weatherPayload));

    const info = await getEnvironment({});

    /** 首次请求应为地理编码接口 */
    const firstUrl = String(fetchMock.mock.calls[0][0]);
    expect(firstUrl.startsWith('https://geocoding-api.open-meteo.com/v1/search')).toBe(true);
    expect(firstUrl).toContain(`name=${encodeURIComponent('北京')}`);
    /** 不应请求 IP 定位 */
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls.some((url) => url.includes('ip-api.com'))).toBe(false);
    expect(info.city).toBe('北京市');
  });

  test('外部服务失败时降级为 unavailable', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 500));

    const info = await getEnvironment({});

    expect(info).toEqual({ city: '', error: 'unavailable' });
  });

  test('IP 定位与天气请求 URL 及解析字段正确', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(ipPayload))
      .mockResolvedValueOnce(jsonResponse(weatherPayload));

    const info = await getEnvironment({});

    const [ipUrl, weatherUrl] = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(ipUrl).toBe('http://ip-api.com/json?fields=status,city,lat,lon');
    expect(weatherUrl).toBe(
      'https://api.open-meteo.com/v1/forecast?latitude=22.54&longitude=114.06&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code',
    );
    expect(info).toEqual({
      city: '深圳',
      tempC: 21.5,
      feelsLikeC: 20.1,
      humidity: 66,
      windSpeed: 3.4,
      code: 2,
      fetchedAt: 1_000_000,
    });
  });
});
