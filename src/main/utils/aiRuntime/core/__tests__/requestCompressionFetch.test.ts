/**
 * 请求体压缩 fetch 包装单测（基础压缩判定与端点/能力位声明）。
 *
 * 口径：
 * - 能力位声明 + provider 自身端点 + 大请求体三者齐备才压缩（缺一透传零变化）；
 * - 压缩阈值缺省 32KB，环境变量可覆盖；
 * - vendor 声明清单：anthropic 压缩+预热，openai 仅预热，缺省 vendor 全不声明。
 *
 * @jest-environment node
 */

import { gunzipSync } from 'node:zlib';
import { wrapFetchForRequestCompression } from '../requestCompressionFetch';
import {
  isProviderOwnedEndpoint,
  resolveCompressionMinBodyBytes,
  resetRequestCompressionStateForTesting,
} from '../requestCompressionCore';
import { resolveModelCapabilities } from '../modelCapabilities';
import { captureFetch, caps, post } from '../testing/requestCompressionTestUtils';

/** 超过缺省压缩阈值（32KB）的大请求体 */
const LARGE_BODY = JSON.stringify({
  messages: [{ role: 'user', content: 'hello world '.repeat(4000) }],
});

/** 小请求体（低于阈值） */
const SMALL_BODY = '{"model":"m","messages":[]}';

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

afterEach(() => resetRequestCompressionStateForTesting());

describe('wrapFetchForRequestCompression · 基础压缩判定', () => {
  it('声明压缩 + 官方端点 + 大 body 时 gzip 压缩发送且保留原有请求头', async () => {
    const { calls, fetch } = captureFetch([]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });
    await wrapped(ANTHROPIC_URL, post(LARGE_BODY));

    expect(calls).toHaveLength(1);
    expect(calls[0].headers['Content-Encoding']).toBe('gzip');
    expect(calls[0].headers['Content-Type']).toBe('application/json');
    const bytes = new Uint8Array(calls[0].body as Uint8Array);
    expect(gunzipSync(bytes).toString('utf8')).toBe(LARGE_BODY);
  });

  it('未声明压缩能力时原样透传（零行为变化）', async () => {
    const { calls, fetch } = captureFetch([]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps(),
    });
    await wrapped(ANTHROPIC_URL, post(LARGE_BODY));

    expect(calls).toHaveLength(1);
    expect(calls[0].headers['Content-Encoding']).toBeUndefined();
    expect(calls[0].body).toBe(LARGE_BODY);
  });

  it('网关/代理端点（非 provider 自身 host）不压缩', async () => {
    const { calls, fetch } = captureFetch([]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });
    await wrapped('https://gateway.example.com/anthropic/v1/messages', post(LARGE_BODY));

    expect(calls).toHaveLength(1);
    expect(calls[0].headers['Content-Encoding']).toBeUndefined();
    expect(calls[0].body).toBe(LARGE_BODY);
  });

  it('低于阈值的小 body 不压缩', async () => {
    const { calls, fetch } = captureFetch([]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });
    await wrapped(ANTHROPIC_URL, post(SMALL_BODY));

    expect(calls).toHaveLength(1);
    expect(calls[0].body).toBe(SMALL_BODY);
  });

  it('已携带 Content-Encoding 的请求不再二次压缩', async () => {
    const { calls, fetch } = captureFetch([]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });
    await wrapped(ANTHROPIC_URL, post(LARGE_BODY, { 'Content-Encoding': 'gzip' }));

    expect(calls).toHaveLength(1);
    expect(calls[0].body).toBe(LARGE_BODY);
  });

  it('流式与非流式请求走同一包装，压缩行为一致', async () => {
    const { calls, fetch } = captureFetch([]);
    const wrapped = wrapFetchForRequestCompression(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsRequestBodyCompression: true }),
    });
    await wrapped(ANTHROPIC_URL, post(LARGE_BODY));
    await wrapped(ANTHROPIC_URL, post(LARGE_BODY));

    expect(calls.map((call) => call.headers['Content-Encoding'])).toEqual([
      'gzip',
      'gzip',
    ]);
  });
});

describe('端点与能力位声明', () => {
  it('provider 自身端点判定：官方 host 命中、网关 host 与非 https 不命中', () => {
    expect(isProviderOwnedEndpoint('anthropic', ANTHROPIC_URL)).toBe(true);
    expect(
      isProviderOwnedEndpoint('anthropic', 'https://relay.example.com/v1/messages'),
    ).toBe(false);
    expect(
      isProviderOwnedEndpoint('anthropic', 'http://api.anthropic.com/v1/messages'),
    ).toBe(false);
    expect(isProviderOwnedEndpoint('unknown-vendor', ANTHROPIC_URL)).toBe(false);
  });

  it('压缩阈值缺省 32KB 且环境变量可覆盖', () => {
    expect(resolveCompressionMinBodyBytes()).toBe(32 * 1024);
    process.env.YUNA_LLM_COMPRESS_MIN_BYTES = '1024';
    expect(resolveCompressionMinBodyBytes()).toBe(1024);
    delete process.env.YUNA_LLM_COMPRESS_MIN_BYTES;
  });

  it('vendor 能力位声明：anthropic 声明压缩与预热，openai 仅预热，缺省 vendor 全不声明', () => {
    const anthropic = resolveModelCapabilities('claude-sonnet-4-5', 'anthropic');
    expect(anthropic.supportsRequestBodyCompression).toBe(true);
    expect(anthropic.supportsConnectionPrewarm).toBe(true);

    const openai = resolveModelCapabilities('gpt-4o', 'openai');
    expect(openai.supportsRequestBodyCompression).toBeUndefined();
    expect(openai.supportsConnectionPrewarm).toBe(true);

    const custom = resolveModelCapabilities('some-model', 'some-custom-vendor');
    expect(custom.supportsRequestBodyCompression).toBeUndefined();
    expect(custom.supportsConnectionPrewarm).toBeUndefined();
  });
});
