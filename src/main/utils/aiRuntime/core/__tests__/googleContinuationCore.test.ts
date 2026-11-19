/**
 * googleContinuationCore 单测：续段帧重写、令牌注入与增量 SSE 分帧。
 */
import {
  formatSseFrame,
  inspectGoogleContinuationFrame,
  SseFramer,
  withGoogleContinuationToken,
} from '../googleContinuationCore';

describe('inspectGoogleContinuationFrame', () => {
  it('携带令牌的 CONTINUATION 帧清除终态并返回令牌', () => {
    const data = JSON.stringify({
      candidates: [{ finishReason: 'CONTINUATION', continuationToken: 'token-1' }],
      usageMetadata: { candidatesTokenCount: 65536 },
    });
    const decision = inspectGoogleContinuationFrame(data);
    expect(decision.token).toBe('token-1');
    const rewritten = JSON.parse(decision.data) as {
      candidates: Array<Record<string, unknown>>;
      usageMetadata: Record<string, unknown>;
    };
    expect(rewritten.candidates[0].finishReason).toBeUndefined();
    expect(rewritten.candidates[0].continuationToken).toBeUndefined();
    // info 本段用量保留，最终用量由后续段覆盖，不累加
    expect(rewritten.usageMetadata).toEqual({ candidatesTokenCount: 65536 });
  });

  it('无令牌的 CONTINUATION 映射为长度终态', () => {
    const data = JSON.stringify({ candidates: [{ finishReason: 'CONTINUATION' }] });
    const decision = inspectGoogleContinuationFrame(data);
    expect(decision.token).toBeUndefined();
    const rewritten = JSON.parse(decision.data) as { candidates: Array<Record<string, unknown>> };
    expect(rewritten.candidates[0].finishReason).toBe('MAX_TOKENS');
  });

  it('非续段帧与非 JSON 负载原样返回', () => {
    const stop = JSON.stringify({ candidates: [{ finishReason: 'STOP' }] });
    expect(inspectGoogleContinuationFrame(stop)).toEqual({ data: stop });
    expect(inspectGoogleContinuationFrame('[DONE]')).toEqual({ data: '[DONE]' });
    expect(inspectGoogleContinuationFrame('not-json')).toEqual({ data: 'not-json' });
  });
});

describe('withGoogleContinuationToken', () => {
  it('标准 Gemini 请求写顶层 continuationToken', () => {
    const next = withGoogleContinuationToken({ contents: [] }, 'token-1');
    expect(next.continuationToken).toBe('token-1');
    expect(next.contents).toEqual([]);
  });

  it('Cloud Code Assist 信封写入 request.continuationToken', () => {
    const next = withGoogleContinuationToken(
      { model: 'gemini', project: 'p', request: { contents: [] } },
      'token-2',
    );
    expect(next.continuationToken).toBeUndefined();
    expect(next.request).toEqual({ contents: [], continuationToken: 'token-2' });
  });
});

describe('SseFramer', () => {
  it('处理跨块边界与多行 data', () => {
    const framer = new SseFramer();
    const frames = [
      ...framer.push('data: {"a":'),
      ...framer.push('1}\n\ndata: line-1\ndata: line-2\n\n'),
    ];
    expect(frames).toEqual([
      { data: '{"a":1}' },
      { data: 'line-1\nline-2' },
    ]);
  });

  it('处理 CRLF 与注释行', () => {
    const framer = new SseFramer();
    const frames = framer.push(': keepalive\r\ndata: {"ok":true}\r\n\r\n');
    expect(frames).toEqual([{ data: '{"ok":true}' }]);
  });

  it('冲刷残留事件', () => {
    const framer = new SseFramer();
    expect(framer.push('data: tail')).toEqual([]);
    expect(framer.flush()).toEqual([{ data: 'tail' }]);
  });

  it('保留事件名并序列化回 SSE', () => {
    const framer = new SseFramer();
    const frames = framer.push('event: message\ndata: {"ok":true}\n\n');
    expect(frames).toEqual([{ event: 'message', data: '{"ok":true}' }]);
    expect(formatSseFrame(frames[0])).toBe('event: message\ndata: {"ok":true}\n\n');
  });
});
