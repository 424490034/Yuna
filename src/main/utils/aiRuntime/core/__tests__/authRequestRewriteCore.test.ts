/**
 * 鉴权请求 Key 识别与改写单测（重叠 Key / 无关头部）
 *
 * @jest-environment node
 */

import { extractRequestKey, rewriteRequestKey } from '../authRequestRewriteCore';

/** 构造请求头 */
function makeHeaders(entries: Record<string, string>): Headers {
  return new Headers(entries);
}

describe('extractRequestKey', () => {
  it('Authorization 中重叠 Key 取最长精确匹配', () => {
    const headers = makeHeaders({ authorization: 'Bearer sk-abcdef' });
    expect(extractRequestKey('https://api.test/v1', headers, ['sk-abc', 'sk-abcdef'])).toBe(
      'sk-abcdef',
    );
  });

  it('x-api-key 整值精确匹配', () => {
    const headers = makeHeaders({ 'x-api-key': 'sk-abc' });
    expect(extractRequestKey('https://api.test/v1', headers, ['sk-abc', 'sk-abcdef'])).toBe(
      'sk-abc',
    );
  });

  it('回退匹配要求词边界，不在更长标识符内部命中', () => {
    const headers = makeHeaders({ authorization: 'Token sk-abcdef' });
    expect(extractRequestKey('https://api.test/v1', headers, ['sk-abc', 'sk-abcdef'])).toBe(
      'sk-abcdef',
    );
  });

  it('无关头部即使整值等于 Key 也不参与识别', () => {
    const headers = makeHeaders({ 'user-agent': 'sk-abc' });
    expect(extractRequestKey('https://api.test/v1', headers, ['sk-abc'])).toBeUndefined();
  });

  it('URL 查询参数 key 精确匹配', () => {
    expect(
      extractRequestKey('https://api.test/v1?key=sk-abc', new Headers(), [
        'sk-abc',
        'sk-abcdef',
      ]),
    ).toBe('sk-abc');
  });
});

describe('rewriteRequestKey', () => {
  it('仅交换 Authorization 的 Key，保留 Bearer 前缀', () => {
    const headers = makeHeaders({
      authorization: 'Bearer sk-abcdef',
      'user-agent': 'sk-abc-agent',
    });
    const result = rewriteRequestKey('https://api.test/v1', headers, 'sk-abcdef', 'sk-new');
    expect(result.headers.get('authorization')).toBe('Bearer sk-new');
  });

  it('重叠 Key 改写不影响更短 Key 片段', () => {
    const headers = makeHeaders({ authorization: 'Bearer sk-abcdef' });
    const result = rewriteRequestKey('https://api.test/v1', headers, 'sk-abcdef', 'sk-new');
    expect(result.headers.get('authorization')).toBe('Bearer sk-new');
  });

  it('绝不改写无关头部（即使包含完整 Key）', () => {
    const headers = makeHeaders({
      authorization: 'Bearer sk-abc',
      'user-agent': 'client/sk-abc',
      'x-request-note': 'sk-abc',
    });
    const result = rewriteRequestKey('https://api.test/v1', headers, 'sk-abc', 'sk-new');
    expect(result.headers.get('authorization')).toBe('Bearer sk-new');
    expect(result.headers.get('user-agent')).toBe('client/sk-abc');
    expect(result.headers.get('x-request-note')).toBe('sk-abc');
  });

  it('x-api-key 整值交换', () => {
    const headers = makeHeaders({ 'x-api-key': 'sk-abc', 'user-agent': 'sk-abc' });
    const result = rewriteRequestKey('https://api.test/v1', headers, 'sk-abc', 'sk-new');
    expect(result.headers.get('x-api-key')).toBe('sk-new');
    expect(result.headers.get('user-agent')).toBe('sk-abc');
  });

  it('回退匹配按词边界替换并保留非 Bearer 方案', () => {
    const headers = makeHeaders({ authorization: 'Token sk-abc;trace=1' });
    const result = rewriteRequestKey('https://api.test/v1', headers, 'sk-abc', 'sk-new');
    expect(result.headers.get('authorization')).toBe('Token sk-new;trace=1');
  });

  it('URL 查询参数 key 精确交换', () => {
    const result = rewriteRequestKey('https://api.test/v1?key=sk-abc&x=1', new Headers(), 'sk-abc', 'sk-new');
    expect(new URL(result.url).searchParams.get('key')).toBe('sk-new');
    expect(new URL(result.url).searchParams.get('x')).toBe('1');
  });
});
