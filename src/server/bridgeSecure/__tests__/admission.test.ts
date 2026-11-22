/**
 * @jest-environment node
 */

import type { IncomingMessage } from 'node:http';
import type { ServerConfig } from '../../core/types';
import { evaluateBridgeUpgrade } from '../admission';
import { NonceService } from '../nonceService';
import { BRIDGE_SUBPROTOCOL } from '../protocol';

/** 合法 Chromium 扩展来源 */
const CHROMIUM_ORIGIN = 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
/** 另一合法 Chromium 扩展来源 */
const OTHER_CHROMIUM_ORIGIN =
  'chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
/** 合法 Firefox 扩展来源 */
const FIREFOX_ORIGIN =
  'moz-extension://123e4567-e89b-42d3-a456-426614174000';

/** 构造准入测试配置 */
const createConfig = (allowedOrigins?: string[]): ServerConfig =>
  ({
    remoteExtensionEnabled: true,
    remoteExtensionPublicUrl: '',
    remoteExtensionAllowedOrigins: allowedOrigins,
  }) as ServerConfig;

/** 构造 WebSocket 升级请求 */
const createRequest = (origin: string | undefined): IncomingMessage =>
  ({
    url: '/bridge/v1',
    headers: {
      'sec-websocket-protocol': BRIDGE_SUBPROTOCOL,
      host: '127.0.0.1:17800',
      ...(origin === undefined ? {} : { origin }),
    },
  }) as unknown as IncomingMessage;

/** 执行一次准入判定 */
const evaluate = (origin: string | undefined, allowedOrigins?: string[]) =>
  evaluateBridgeUpgrade(
    createRequest(origin),
    createConfig(allowedOrigins),
    new NonceService(),
  );

describe('远程扩展准入来源校验', () => {
  it('未配置白名单时合法扩展来源通过并提取扩展 ID', () => {
    expect(evaluate(CHROMIUM_ORIGIN)).toMatchObject({
      ok: true,
      browser: 'chromium',
      origin: CHROMIUM_ORIGIN,
      extensionId: 'a'.repeat(32),
    });
    expect(evaluate(FIREFOX_ORIGIN)).toMatchObject({
      ok: true,
      browser: 'firefox',
      origin: FIREFOX_ORIGIN,
      extensionId: '123e4567-e89b-42d3-a456-426614174000',
    });
  });

  it('配置白名单后只允许精确匹配来源', () => {
    expect(evaluate(CHROMIUM_ORIGIN, [CHROMIUM_ORIGIN])).toMatchObject({
      ok: true,
      origin: CHROMIUM_ORIGIN,
    });
    expect(evaluate(FIREFOX_ORIGIN, [FIREFOX_ORIGIN])).toMatchObject({
      ok: true,
      origin: FIREFOX_ORIGIN,
    });
  });

  it('配置白名单后拒绝未匹配来源', () => {
    const result = evaluate(OTHER_CHROMIUM_ORIGIN, [CHROMIUM_ORIGIN]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.reason).toBe('origin-not-allowed');
    }
  });

  it('Firefox 来源大小写不敏感并归一化为小写', () => {
    const uppercaseOrigin =
      'moz-extension://123E4567-E89B-42D3-A456-426614174000';
    expect(evaluate(uppercaseOrigin, [FIREFOX_ORIGIN])).toMatchObject({
      ok: true,
      browser: 'firefox',
      origin: FIREFOX_ORIGIN,
    });
  });

  it('拒绝非法 Chromium 扩展标识', () => {
    const invalidOrigins = [
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaz',
      'chrome-extension://AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      'chrome-extension://abc',
    ];
    for (const origin of invalidOrigins) {
      const result = evaluate(origin);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(403);
        expect(result.reason).toBe('invalid-origin');
      }
    }
  });

  it('拒绝非法 Firefox 扩展标识', () => {
    const invalidOrigins = [
      'moz-extension://not-a-uuid',
      'moz-extension://123e4567-e89b-42d3-a456-42661417400',
      'moz-extension://123e4567e89b42d3a456426614174000',
      'moz-extension://123e4567-e89b-42d3-a456-4266141740000',
    ];
    for (const origin of invalidOrigins) {
      const result = evaluate(origin);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('invalid-origin');
      }
    }
  });

  it('拒绝带路径查询片段与用户信息的来源', () => {
    const invalidOrigins = [
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/path',
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa?x=1',
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa#frag',
      'chrome-extension://user:pass@aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:8080',
      'https://example.com',
    ];
    for (const origin of invalidOrigins) {
      const result = evaluate(origin);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('invalid-origin');
      }
    }
  });

  it('缺少来源时拒绝', () => {
    const result = evaluate(undefined, [CHROMIUM_ORIGIN]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('invalid-origin');
    }
  });
});
