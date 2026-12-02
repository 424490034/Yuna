/**
 * petApiChatRpc — 对话通道分发（生成/读窗口/删轮次/清空）与记忆残留。
 *
 * @jest-environment node
 */
jest.mock('../../../../../petDesktop/petApiEventBridge', () => ({
  requestPetApiReply: jest.fn(),
  emitPetApiEvent: jest.fn(() => true),
}));

const mockMemory = {
  messages: [] as Array<{ ts: number; role: 'user' | 'assistant'; text: string }>,
};
jest.mock('../../../../../petDesktop/petChatMemory', () => ({
  listPetMemory: jest.fn(() => mockMemory.messages),
  clearPetMemory: jest.fn(),
  deletePetMemoryPairs: jest.fn(),
  listResidualMemory: jest.fn(() => ['ghost']),
  clearResidualMemory: jest.fn(),
}));

jest.mock('../../../../../petDesktop/petAttachments', () => ({
  savePetAttachment: jest.fn(),
}));

import petApiChatRpc, { handleChatMemory, trimMemoryByRounds } from '../petApiChatRpc';
import * as memory from '../../../../../petDesktop/petChatMemory';
import * as attachments from '../../../../../petDesktop/petAttachments';
import { requestPetApiReply } from '../../../../../petDesktop/petApiEventBridge';

/** 构造请求 */
const call = (body: Record<string, unknown>) =>
  petApiChatRpc({ requestBody: { body }, responseBody: {} } as never);

beforeEach(() => {
  jest.clearAllMocks();
  mockMemory.messages = [];
});

describe('trimMemoryByRounds', () => {
  test('按最近 N 轮裁剪，0 轮返回空', () => {
    const history = [
      { ts: 1, role: 'user' as const, text: 'a' },
      { ts: 1, role: 'assistant' as const, text: 'A' },
      { ts: 2, role: 'user' as const, text: 'b' },
    ];
    expect(trimMemoryByRounds(history, 1).map((m) => m.text)).toEqual(['b']);
    expect(trimMemoryByRounds(history, 5)).toHaveLength(3);
    expect(trimMemoryByRounds(history, 0)).toEqual([]);
  });
});

describe('petApiChatRpc 分发', () => {
  test('read 返回全部记忆，带 rounds 时裁剪', async () => {
    mockMemory.messages = [
      { ts: 1, role: 'user', text: 'a' },
      { ts: 1, role: 'assistant', text: 'A' },
      { ts: 2, role: 'user', text: 'b' },
    ];
    expect((await call({ op: 'read', petId: 'main' })).messages).toHaveLength(3);
    expect((await call({ op: 'read', petId: 'main', rounds: 1 })).messages?.map((m) => m.text)).toEqual([
      'b',
    ]);
  });

  test('delete 缺 tsList 拒绝，有则成对删', async () => {
    expect((await call({ op: 'delete', petId: 'main' })).error).toBe('invalid-ts-list');
    await call({ op: 'delete', petId: 'main', tsList: [1, 'x', 2] });
    expect(memory.deletePetMemoryPairs).toHaveBeenCalledWith('main', [1, 2]);
  });

  test('clear 清空整只记忆', async () => {
    await call({ op: 'clear', petId: 'main' });
    expect(memory.clearPetMemory).toHaveBeenCalledWith('main');
  });

  test('send 空文本拒绝', async () => {
    expect((await call({ op: 'send', petId: 'main', text: '  ' })).error).toBe('invalid-text');
  });

  test('send 正常回传正文与动作', async () => {
    (requestPetApiReply as jest.Mock).mockResolvedValue({
      requestId: 'r',
      ok: true,
      text: '好呀',
      action: '女仆屈膝礼仪',
    });
    expect(await call({ op: 'send', petId: 'main', text: '在吗' })).toEqual({
      ok: true,
      text: '好呀',
      action: '女仆屈膝礼仪',
    });
  });

  test('send 附件先落盘并随本轮派发 sha256 引用', async () => {
    (attachments.savePetAttachment as jest.Mock).mockResolvedValue({
      ok: true,
      attachmentId: 'a1b2c3d4e5f60718.png',
      relPath: 'pet-attachments/a1b2c3d4e5f60718.png',
      size: 3,
      sha256: 'full-sha',
    });
    (requestPetApiReply as jest.Mock).mockResolvedValue({ requestId: 'r', ok: true, text: '看到啦' });
    const resp = await call({
      op: 'send',
      petId: 'main',
      text: '看这个',
      attachmentBase64: Buffer.from([1, 2, 3]).toString('base64'),
      ext: 'png',
    });
    expect(resp.ok).toBe(true);
    /** 派发负载带附件引用 */
    const payload = (requestPetApiReply as jest.Mock).mock.calls[0][0];
    expect(payload.attachment).toEqual({
      attachmentId: 'a1b2c3d4e5f60718.png',
      relPath: 'pet-attachments/a1b2c3d4e5f60718.png',
      sha256: 'full-sha',
      kind: 'image_ref',
    });
  });

  test('附件落盘失败显式拒绝', async () => {
    (attachments.savePetAttachment as jest.Mock).mockResolvedValue({ ok: false, error: 'too-large' });
    expect(
      await call({ op: 'send', petId: 'main', text: 'x', attachmentBase64: 'AQID', ext: 'png' }),
    ).toEqual({ ok: false, error: 'invalid-attachment' });
  });

  test('未知 op 拒绝', async () => {
    expect((await call({ op: 'what' })).error).toBe('invalid-op');
  });
});

describe('handleChatMemory 残留', () => {
  test('默认列残留，residual-clear 清空', async () => {
    const listResp = await handleChatMemory({
      requestBody: { body: { alivePetIds: ['main'] } },
      responseBody: {},
    } as never);
    expect(listResp).toEqual({ ok: true, petIds: ['ghost'] });
    await handleChatMemory({
      requestBody: { body: { op: 'residual-clear', alivePetIds: ['main'] } },
      responseBody: {},
    } as never);
    expect(memory.clearResidualMemory).toHaveBeenCalledWith(['main']);
  });
});
