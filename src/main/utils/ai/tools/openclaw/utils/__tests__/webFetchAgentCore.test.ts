/**
 * 动态 UA 阶梯与 Sec-Fetch 导航头
 * @jest-environment node
 */
import {
  agentLadder,
  chromeMajorAt,
  navigationHeaders,
  resolveFetchUserAgent,
} from '../webShared';

// Chrome 131 稳定版发布日期（毫秒）
const BASE = 1_731_369_600_000;
// 四周发布时间
const RELEASE = 28 * 86_400_000;

describe('chromeMajorAt 动态主版本', () => {
  it('起始日为 131，按四周递进', () => {
    expect(chromeMajorAt(BASE)).toBe(131);
    expect(chromeMajorAt(BASE + RELEASE)).toBe(132);
    expect(chromeMajorAt(BASE + 3 * RELEASE)).toBe(134);
    expect(chromeMajorAt(0)).toBe(131);
  });
});

describe('agentLadder UA 阶梯', () => {
  it('末级为当前 Chrome 稳定版', () => {
    const ladder = agentLadder(BASE);
    expect(ladder).toHaveLength(3);
    expect(ladder[2]).toContain('Chrome/131.0.0.0');
    expect(agentLadder(BASE + 3 * RELEASE)[2]).toContain('Chrome/134.0.0.0');
  });
});

describe('resolveFetchUserAgent 覆盖解析', () => {
  it('显式覆盖优先，否则取动态浏览器级', () => {
    expect(resolveFetchUserAgent('  custom/1.0 ', BASE)).toBe('custom/1.0');
    expect(resolveFetchUserAgent(undefined, BASE)).toContain('Chrome/131.0.0.0');
  });
});

describe('navigationHeaders 导航头', () => {
  it('浏览器 UA 携带 Sec-Fetch 与升级不安全请求', () => {
    const headers = navigationHeaders(agentLadder(BASE)[2]);
    expect(headers).toMatchObject({
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
      'Sec-Fetch-User': '?1',
      'Upgrade-Insecure-Requests': '1',
    });
  });

  it('非浏览器 UA 不发送导航头', () => {
    expect(navigationHeaders('curl/8.0')).toEqual({});
  });
});
