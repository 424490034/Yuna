/**
 * hf-mirror 回退的单元测试。
 */
import { HF_MIRROR_ORIGIN, HF_ORIGIN, fetchWithHfFallback, toHfMirrorUrl } from '../hfMirror';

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
});
