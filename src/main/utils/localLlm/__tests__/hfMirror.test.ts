/**
 * hf-mirror 回退的单元测试。
 */
import {
  HF_MIRROR_ORIGIN,
  HF_ORIGIN,
  fetchWithHfFallback,
  resetHfMirrorPreference,
  toHfMirrorUrl,
} from '../hfMirror';

// 构造 JSON 响应桩
function jsonResponse(ok: boolean, status = 200): Response {
  return { ok, status, json: async () => ([]) } as unknown as Response;
}

describe('toHfMirrorUrl', () => {
  it('主域换成镜像域', () => {
    expect(toHfMirrorUrl(`${HF_ORIGIN}/api/models?search=x`)).toBe(
      `${HF_MIRROR_ORIGIN}/api/models?search=x`,
    );
  });

  it('非主域原样返回', () => {
    expect(toHfMirrorUrl('https://openrouter.ai/api/v1')).toBe('https://openrouter.ai/api/v1');
  });
});

describe('fetchWithHfFallback', () => {
  // 每个用例前重置熔断状态，避免模块级状态互相干扰
  beforeEach(() => {
    resetHfMirrorPreference();
  });

  it('主域成功时不请求镜像', async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string): Promise<Response> => {
      calls.push(url);
      return jsonResponse(true);
    };
    const res = await fetchWithHfFallback(fetchImpl, `${HF_ORIGIN}/api/models`);
    expect(res.ok).toBe(true);
    expect(calls).toEqual([`${HF_ORIGIN}/api/models`]);
  });

  it('主域抛错时用镜像域重试并成功', async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string): Promise<Response> => {
      calls.push(url);
      if (url.startsWith(HF_ORIGIN)) {
        throw new Error('connection refused');
      }
      return jsonResponse(true);
    };
    const res = await fetchWithHfFallback(fetchImpl, `${HF_ORIGIN}/api/models?search=a`);
    expect(res.ok).toBe(true);
    expect(calls).toEqual([`${HF_ORIGIN}/api/models?search=a`, `${HF_MIRROR_ORIGIN}/api/models?search=a`]);
  });

  it('主域非 2xx 时也回退镜像', async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string): Promise<Response> => {
      calls.push(url);
      if (url.startsWith(HF_ORIGIN)) {
        return jsonResponse(false, 502);
      }
      return jsonResponse(true);
    };
    const res = await fetchWithHfFallback(fetchImpl, `${HF_ORIGIN}/api/models`);
    expect(res.ok).toBe(true);
    expect(calls.length).toBe(2);
  });

  it('用户取消不触发回退', async () => {
    const controller = new AbortController();
    const calls: string[] = [];
    const fetchImpl = async (url: string): Promise<Response> => {
      calls.push(url);
      controller.abort();
      throw new Error('aborted');
    };
    await expect(
      fetchWithHfFallback(fetchImpl, `${HF_ORIGIN}/api/models`, { signal: controller.signal }),
    ).rejects.toThrow('aborted');
    expect(calls.length).toBe(1);
  });

  it('非 HF 域失败不回退，直接返回原响应', async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string): Promise<Response> => {
      calls.push(url);
      return jsonResponse(false, 404);
    };
    const res = await fetchWithHfFallback(fetchImpl, 'https://example.com/x');
    expect(res.ok).toBe(false);
    expect(calls.length).toBe(1);
  });

  it('主域网络失败开启熔断：后续请求镜像优先', async () => {
    const calls: string[] = [];
    const flaky = async (url: string): Promise<Response> => {
      calls.push(url);
      if (url.startsWith(HF_ORIGIN)) {
        throw new Error('connection refused');
      }
      return jsonResponse(true);
    };
    // 第一次：主域失败 → 镜像成功
    await fetchWithHfFallback(flaky, `${HF_ORIGIN}/api/models`);
    // 第二次：熔断生效，镜像优先且只请求镜像
    const before = calls.length;
    const res = await fetchWithHfFallback(flaky, `${HF_ORIGIN}/api/models?search=b`);
    expect(res.ok).toBe(true);
    expect(calls.slice(before)).toEqual([`${HF_MIRROR_ORIGIN}/api/models?search=b`]);
  });

  it('主域恢复后解除熔断', async () => {
    let failPrimary = true;
    const calls: string[] = [];
    const fetchImpl = async (url: string): Promise<Response> => {
      calls.push(url);
      if (url.startsWith(HF_ORIGIN)) {
        if (failPrimary) {
          throw new Error('refused');
        }
        return jsonResponse(true);
      }
      return jsonResponse(true);
    };
    await fetchWithHfFallback(fetchImpl, `${HF_ORIGIN}/a`);
    failPrimary = false;
    // 熔断期内走镜像
    await fetchWithHfFallback(fetchImpl, `${HF_ORIGIN}/b`);
    // 主域被显式请求过一次（镜像优先时不会请求主域），再请求主域成功场景需要新调用直接主域
    // 通过镜像失败来触发主域请求并解除熔断
    calls.length = 0;
    const broken = async (url: string): Promise<Response> => {
      calls.push(url);
      if (!url.startsWith(HF_ORIGIN)) {
        throw new Error('mirror down');
      }
      return jsonResponse(true);
    };
    const res = await fetchWithHfFallback(broken, `${HF_ORIGIN}/c`);
    expect(res.ok).toBe(true);
    expect(calls).toEqual([`${HF_MIRROR_ORIGIN}/c`, `${HF_ORIGIN}/c`]);
  });
});
