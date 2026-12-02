/**
 * usePetAttachment：扩展名白名单、base64 编码、成功/失败归一化。
 */

/** 附件 RPC 桩（用例内重设响应） */
let mockResponse: unknown = { data: { ok: true, attachmentId: 'a1b2c3d4e5f60718.png', relPath: 'pet-attachments/a1b2c3d4e5f60718.png' } };
/** 记录派发请求体 */
const dispatched: unknown[] = [];

jest.mock('../../../../../../apis/ai/petDesktop', () => ({
  usePetAttachmentRpc: () => [
    {},
    jest.fn((config: { data: unknown }) => {
      dispatched.push(config.data);
      return Promise.resolve(mockResponse);
    }),
  ],
}));

import { act, renderHook } from '@testing-library/react';
import {
  bytesToBase64,
  resolveImageExtension,
  usePetAttachment,
} from '../usePetAttachment';

/** 构造文件桩（jsdom 的 Blob 未实现 arrayBuffer，按浏览器 File 形状注入） */
const makeFile = (name: string, bytes: number[]): File =>
  {
    /** 文件字节 */
    const data = new Uint8Array(bytes);
    return {
      name,
      arrayBuffer: async (): Promise<ArrayBuffer> => data.buffer as ArrayBuffer,
    } as unknown as File;
  };

describe('usePetAttachment 纯函数', () => {
  test('扩展名白名单归一化', () => {
    expect(resolveImageExtension('cat.PNG')).toBe('png');
    expect(resolveImageExtension('cat.jpeg')).toBe('jpeg');
    expect(resolveImageExtension('cat.exe')).toBe('');
    expect(resolveImageExtension('noext')).toBe('');
  });

  test('字节转 base64 与 Node 结果一致', () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]);
    expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
  });
});

describe('usePetAttachment 控制器', () => {
  beforeEach(() => {
    dispatched.length = 0;
    mockResponse = {
      data: { ok: true, attachmentId: 'a1b2c3d4e5f60718.png', relPath: 'pet-attachments/a1b2c3d4e5f60718.png' },
    };
  });

  test('saveFromFile 读取字节转 base64 派发并回引用', async () => {
    const { result } = renderHook(() => usePetAttachment());
    /** 保存结果 */
    let saved: { attachmentId: string; relPath: string } | null = null;
    await act(async () => {
      saved = await result.current.saveFromFile(makeFile('cat.png', [1, 2, 3]));
    });
    expect(saved).toEqual({
      attachmentId: 'a1b2c3d4e5f60718.png',
      relPath: 'pet-attachments/a1b2c3d4e5f60718.png',
    });
    expect(dispatched[0]).toEqual({
      action: 'attachment:save',
      dataBase64: Buffer.from([1, 2, 3]).toString('base64'),
      ext: 'png',
    });
    expect(result.current.error).toBe('');
  });

  test('非白名单扩展名直接拒绝且不派发', async () => {
    const { result } = renderHook(() => usePetAttachment());
    let saved: unknown = null;
    await act(async () => {
      saved = await result.current.saveFromFile(makeFile('virus.exe', [1]));
    });
    expect(saved).toBeNull();
    expect(dispatched).toHaveLength(0);
    expect(result.current.error).toBe('仅支持 png/jpg/jpeg/webp/gif 图片');
  });

  test('主进程返回失败时记录可读错误并回 null', async () => {
    mockResponse = { data: { ok: false, error: 'too-large' } };
    const { result } = renderHook(() => usePetAttachment());
    let saved: unknown = null;
    await act(async () => {
      saved = await result.current.saveFromPath('D:/tmp/big.png');
    });
    expect(saved).toBeNull();
    expect(result.current.error).toBe('附件保存失败：too-large');
    expect(dispatched[0]).toEqual({ action: 'attachment:save', sourcePath: 'D:/tmp/big.png' });
  });

  test('空路径拒绝', async () => {
    const { result } = renderHook(() => usePetAttachment());
    let saved: unknown = null;
    await act(async () => {
      saved = await result.current.saveFromPath('   ');
    });
    expect(saved).toBeNull();
    expect(result.current.error).toBe('文件路径为空');
    expect(dispatched).toHaveLength(0);
  });

  test('clearError 清空失败原因', async () => {
    mockResponse = { data: { ok: false, error: 'invalid-request' } };
    const { result } = renderHook(() => usePetAttachment());
    await act(async () => {
      await result.current.saveFromPath('D:/tmp/x.png');
    });
    expect(result.current.error).not.toBe('');
    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBe('');
  });
});
