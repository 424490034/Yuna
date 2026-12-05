/**
 * @jest-environment node
 */
// info legacy 回退状态码与 GET SSE 监听判定的纯函数测试

import { isLegacyFallbackHttpStatus } from '../peers';
import { resolveSseListenerOutcome } from '../remoteHttp';

describe('legacy HTTP 回退状态码', () => {
  it('把 rmcp 的 415/422 与现代解析失败状态一并视为可回退', () => {
    expect(isLegacyFallbackHttpStatus(400)).toBe(true);
    expect(isLegacyFallbackHttpStatus(404)).toBe(true);
    expect(isLegacyFallbackHttpStatus(405)).toBe(true);
    expect(isLegacyFallbackHttpStatus(415)).toBe(true);
    expect(isLegacyFallbackHttpStatus(422)).toBe(true);
  });

  it('鉴权挑战与正常状态不触发 legacy 回退', () => {
    expect(isLegacyFallbackHttpStatus(401)).toBe(false);
    expect(isLegacyFallbackHttpStatus(403)).toBe(false);
    expect(isLegacyFallbackHttpStatus(200)).toBe(false);
    expect(isLegacyFallbackHttpStatus(500)).toBe(false);
  });
});

describe('GET SSE 监听建立判定', () => {
  it('仅当响应成功、有 body 且为事件流时建立监听', () => {
    expect(resolveSseListenerOutcome({ ok: true, hasBody: true, contentType: 'text/event-stream' })).toBe('listen');
    expect(
      resolveSseListenerOutcome({ ok: true, hasBody: true, contentType: 'text/event-stream; charset=utf-8' }),
    ).toBe('listen');
  });

  it('JSON 响应、失败响应或无 body 时只丢弃监听器', () => {
    expect(resolveSseListenerOutcome({ ok: true, hasBody: true, contentType: 'application/json' })).toBe('drop');
    expect(resolveSseListenerOutcome({ ok: false, hasBody: true, contentType: 'text/event-stream' })).toBe('drop');
    expect(resolveSseListenerOutcome({ ok: true, hasBody: false, contentType: 'text/event-stream' })).toBe('drop');
  });
});
