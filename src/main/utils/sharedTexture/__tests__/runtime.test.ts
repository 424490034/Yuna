/**
 * @jest-environment node
 */
/**
 * 共享纹理主进程运行时请求校验测试。
 */
import { parseSharedTextureHostRequest } from '../runtime';

describe('parseSharedTextureHostRequest', () => {
  it('接受能力查询并拒绝非法结构', () => {
    expect(parseSharedTextureHostRequest({ op: 'capabilities' })).toEqual({ op: 'capabilities' });
    expect(() => parseSharedTextureHostRequest(null)).toThrow('无效的共享纹理控制请求');
    expect(() => parseSharedTextureHostRequest({ op: 'unknown' })).toThrow('未知的共享纹理控制操作');
  });

  it('适配器请求校验超时整数范围并收敛到上限', () => {
    expect(parseSharedTextureHostRequest({ op: 'adapter-luid', timeoutMs: 50 })).toEqual({
      op: 'adapter-luid',
      timeoutMs: 50,
    });
    expect(parseSharedTextureHostRequest({ op: 'adapter-luid', timeoutMs: 999999 })).toEqual({
      op: 'adapter-luid',
      timeoutMs: 30_000,
    });
    expect(() => parseSharedTextureHostRequest({ op: 'adapter-luid', timeoutMs: 0 })).toThrow('无效的共享纹理超时参数');
    expect(() => parseSharedTextureHostRequest({ op: 'adapter-luid', timeoutMs: 1.5 })).toThrow('无效的共享纹理超时参数');
    expect(() => parseSharedTextureHostRequest({ op: 'adapter-luid', timeoutMs: 3_000_000_000 })).toThrow('无效的共享纹理超时参数');
  });
});
