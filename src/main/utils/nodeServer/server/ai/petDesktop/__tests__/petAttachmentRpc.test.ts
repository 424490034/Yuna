/**
 * petAttachmentRpc — 附件保存/删除/解析动作分发与错误码透传。
 *
 * @jest-environment node
 */

// info 附件库以桩替代，断言 handler 的参数归一化与响应形状
jest.mock('../../../../../petDesktop/petAttachments', () => ({
  savePetAttachment: jest.fn(),
  deletePetAttachment: jest.fn(),
  resolvePetAttachment: jest.fn(),
  readPetAttachmentDataUrl: jest.fn(),
  PET_ATTACHMENT_RELPATH_PREFIX: 'pet-attachments/',
}));

import petAttachmentRpc from '../petAttachmentRpc';
import * as attachments from '../../../../../petDesktop/petAttachments';

/** 构造请求（body 直传） */
const call = (body: Record<string, unknown>) =>
  petAttachmentRpc({
    requestBody: { body },
    responseBody: {},
  } as never);

describe('petAttachmentRpc 动作分发', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('attachment:save 以 sourcePath 保存并回附件引用', async () => {
    (attachments.savePetAttachment as jest.Mock).mockResolvedValue({
      ok: true,
      attachmentId: 'a1b2c3d4e5f60718.png',
      relPath: 'pet-attachments/a1b2c3d4e5f60718.png',
      size: 12,
      sha256: 'full-sha',
    });
    const resp = await call({ action: 'attachment:save', sourcePath: 'D:/tmp/a.png' });
    expect(attachments.savePetAttachment).toHaveBeenCalledWith({ sourcePath: 'D:/tmp/a.png' });
    expect(resp).toEqual({
      ok: true,
      attachmentId: 'a1b2c3d4e5f60718.png',
      relPath: 'pet-attachments/a1b2c3d4e5f60718.png',
      size: 12,
      sha256: 'full-sha',
    });
  });

  test('attachment:save 以 dataBase64 解码后保存', async () => {
    (attachments.savePetAttachment as jest.Mock).mockResolvedValue({
      ok: true,
      attachmentId: 'ffffffffffffffff.png',
      relPath: 'pet-attachments/ffffffffffffffff.png',
      size: 3,
      sha256: 'sha',
    });
    const resp = await call({
      action: 'attachment:save',
      dataBase64: Buffer.from([1, 2, 3]).toString('base64'),
      ext: 'png',
    });
    const arg = (attachments.savePetAttachment as jest.Mock).mock.calls[0][0] as {
      data: Uint8Array;
      ext: string;
    };
    expect(arg.ext).toBe('png');
    expect([...arg.data]).toEqual([1, 2, 3]);
    expect(resp).toMatchObject({ ok: true, attachmentId: 'ffffffffffffffff.png' });
  });

  test('attachment:save 错误码透传', async () => {
    (attachments.savePetAttachment as jest.Mock).mockResolvedValue({
      ok: false,
      error: 'too-large',
    });
    expect(await call({ action: 'attachment:save', dataBase64: 'AA==', ext: 'png' })).toEqual({
      ok: false,
      error: 'too-large',
    });
  });

  test('attachment:save 非法入参直接拒绝（不带 sourcePath 与 dataBase64）', async () => {
    expect(await call({ action: 'attachment:save', ext: 'png' })).toEqual({
      ok: false,
      error: 'invalid-request',
    });
    expect(await call({ action: 'attachment:save', dataBase64: '', ext: 'png' })).toEqual({
      ok: false,
      error: 'invalid-request',
    });
    expect(await call({ action: 'attachment:save', dataBase64: 'AA==', ext: '' })).toEqual({
      ok: false,
      error: 'invalid-request',
    });
    expect(attachments.savePetAttachment).not.toHaveBeenCalled();
  });

  test('attachment:delete 删除并回 ok', async () => {
    (attachments.deletePetAttachment as jest.Mock).mockResolvedValue(true);
    expect(await call({ action: 'attachment:delete', attachmentId: 'a1b2c3d4e5f60718.png' })).toEqual({
      ok: true,
    });
    expect(attachments.deletePetAttachment).toHaveBeenCalledWith('a1b2c3d4e5f60718.png');
  });

  test('attachment:delete 缺少 id 拒绝', async () => {
    expect(await call({ action: 'attachment:delete' })).toEqual({
      ok: false,
      error: 'invalid-request',
    });
    expect(attachments.deletePetAttachment).not.toHaveBeenCalled();
  });

  test('attachment:resolve 命中返回绝对路径，未命中回 not-found', async () => {
    (attachments.resolvePetAttachment as jest.Mock).mockResolvedValueOnce('D:/ud/pet/a.png');
    expect(await call({ action: 'attachment:resolve', attachmentId: 'a1b2c3d4e5f60718.png' })).toEqual({
      ok: true,
      path: 'D:/ud/pet/a.png',
    });
    (attachments.resolvePetAttachment as jest.Mock).mockResolvedValueOnce(null);
    expect(await call({ action: 'attachment:resolve', attachmentId: 'a1b2c3d4e5f60718.png' })).toEqual({
      ok: false,
      error: 'not-found',
    });
  });

  test('attachment:dataUrl 读取压缩后的 dataURL 供历史面板展示', async () => {
    (attachments.readPetAttachmentDataUrl as jest.Mock).mockResolvedValueOnce({
      dataUrl: 'data:image/png;base64,AAAA',
      stale: false,
    });
    expect(await call({ action: 'attachment:dataUrl', attachmentId: 'a1b2c3d4e5f60718.png' })).toEqual({
      ok: true,
      dataUrl: 'data:image/png;base64,AAAA',
    });
    expect(attachments.readPetAttachmentDataUrl).toHaveBeenCalledWith(
      'pet-attachments/a1b2c3d4e5f60718.png',
    );

    (attachments.readPetAttachmentDataUrl as jest.Mock).mockResolvedValueOnce({
      dataUrl: null,
      stale: false,
    });
    expect(await call({ action: 'attachment:dataUrl', attachmentId: 'missing.png' })).toEqual({
      ok: false,
      error: 'not-found',
    });
  });

  test('attachment:dataUrl 缺少 id 拒绝', async () => {
    expect(await call({ action: 'attachment:dataUrl' })).toEqual({
      ok: false,
      error: 'invalid-request',
    });
    expect(attachments.readPetAttachmentDataUrl).not.toHaveBeenCalled();
  });

  test('未知动作显式报错', async () => {
    expect(await call({ action: 'nope' })).toEqual({ ok: false, error: 'invalid-action' });
  });
});
