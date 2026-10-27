/**
 * 请求体压缩拒绝回退与禁用记忆单测。
 *
 * 口径：
 * - 压缩请求收到代理/host 类拒绝时未压缩重发一次，重发成功才锁存禁压；
 * - 真实业务错误（未压缩同样失败）不锁存，保持后续重试机会；
 * - 代理对未压缩请求同样拒绝时锁存跳过重发，避免每请求双重失败。
 *
 * @jest-environment node
 */

import { wrapFetchForRequestCompression } from '../requestCompressionFetch';
import { resetRequestCompressionStateForTesting } from '../requestCompressionCore';
import {
  captureFetch,
  caps,
  encodingRejection,
  post,
  proxyRejection,
} from '../testing/requestCompressionTestUtils';

/** 超过缺省压缩阈值（32KB）的大请求体 */
const LARGE_BODY = JSON.stringify({
  messages: [{ role: 'user', content: 'hello world '.repeat(4000) }],
});

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

afterEach(() => resetRequestCompressionStateForTesting());

describe('wrapFetchForRequestCompression · 拒绝回退与禁用记忆', () => {
  it('host 编码拒绝时未压缩重发一次，成功后锁存该端点禁压', async () => {
    const { calls, fetch } = captureFetch([encodingRejection()]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });

    const first = await wrapped(ANTHROPIC_URL, post(LARGE_BODY));
    await wrapped(ANTHROPIC_URL, post(LARGE_BODY));

    expect(first.status).toBe(200);
    expect(calls.map((call) => call.headers['Content-Encoding'])).toEqual([
      'gzip',
      undefined,
      undefined,
    ]);
    expect(calls[1].body).toBe(LARGE_BODY);
  });

  it('代理非 JSON 拒绝（403）时未压缩重发一次，成功后锁存禁压', async () => {
    const { calls, fetch } = captureFetch([proxyRejection(403)]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });

    const first = await wrapped(ANTHROPIC_URL, post(LARGE_BODY));
    await wrapped(ANTHROPIC_URL, post(LARGE_BODY));

    expect(first.status).toBe(200);
    expect(calls.map((call) => call.headers['Content-Encoding'])).toEqual([
      'gzip',
      undefined,
      undefined,
    ]);
  });

  it('host JSON 400 但未压缩重发同样失败时不锁存，下个请求仍尝试压缩', async () => {
    const { calls, fetch } = captureFetch([encodingRejection(), encodingRejection()]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });

    const first = await wrapped(ANTHROPIC_URL, post(LARGE_BODY));
    await wrapped(ANTHROPIC_URL, post(LARGE_BODY));

    expect(first.status).toBe(400);
    expect(calls.map((call) => call.headers['Content-Encoding'])).toEqual([
      'gzip',
      undefined,
      'gzip',
    ]);
  });

  it('代理对未压缩请求同样拒绝时锁存跳过重发，避免每请求双重失败', async () => {
    const { calls, fetch } = captureFetch([proxyRejection(403), proxyRejection(403), proxyRejection(403)]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });

    const first = await wrapped(ANTHROPIC_URL, post(LARGE_BODY));
    const second = await wrapped(ANTHROPIC_URL, post(LARGE_BODY));

    expect([first.status, second.status]).toEqual([403, 403]);
    expect(calls.map((call) => call.headers['Content-Encoding'])).toEqual([
      'gzip',
      undefined,
      'gzip',
    ]);
  });

  it('代理拒绝后未压缩重发到达 provider 自身 JSON 错误时保持每次重发', async () => {
    const denied = new Response('{"error":{"message":"model not accessible"}}', {
      status: 403,
    });
    const { calls, fetch } = captureFetch([
      proxyRejection(403),
      denied,
      proxyRejection(403),
    ]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });

    const first = await wrapped(ANTHROPIC_URL, post(LARGE_BODY));
    const second = await wrapped(ANTHROPIC_URL, post(LARGE_BODY));

    expect([first.status, second.status]).toEqual([403, 200]);
    expect(calls.map((call) => call.headers['Content-Encoding'])).toEqual([
      'gzip',
      undefined,
      'gzip',
      undefined,
    ]);
  });

  it('host 自身 JSON 403（权限类业务错误）不算编码拒绝，不触发重发', async () => {
    const error = '{"error":{"message":"workspace access denied"}}';
    const { calls, fetch } = captureFetch([new Response(error, { status: 403 })]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });

    const response = await wrapped(ANTHROPIC_URL, post(LARGE_BODY));

    expect(calls).toHaveLength(1);
    expect(calls[0].headers['Content-Encoding']).toBe('gzip');
    expect(await response.text()).toBe(error);
  });

  it('禁压锁存按 origin 隔离：同 vendor 另一官方端点不受牵连', async () => {
    const { calls, fetch } = captureFetch([encodingRejection()]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'zai',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });

    // api.z.ai 拒绝后锁存；同 vendor 的 open.bigmodel.cn 端点不受影响
    const first = await wrapped('https://api.z.ai/api/paas/v4/chat/completions', post(LARGE_BODY));
    await wrapped('https://api.z.ai/api/paas/v4/chat/completions', post(LARGE_BODY));
    await wrapped('https://open.bigmodel.cn/api/paas/v4/chat/completions', post(LARGE_BODY));

    expect(first.status).toBe(200);
    expect(calls.map((call) => call.headers['Content-Encoding'])).toEqual([
      'gzip',
      undefined,
      undefined,
      'gzip',
    ]);
  });
});
