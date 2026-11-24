/**
 * 会话 raw 双写收口测试
 *
 * 覆盖：新写入不再落 raw、新旧 entry round-trip、旧 raw 缺失兼容与磁盘体积收窄。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import {
  appendMessageEntry,
  buildEntriesFromMessages,
  entryToStoreMessage,
  loadSession,
  migrateSnapshotToJsonl,
  sessionFilePath,
  storedEntryFromMessage,
  type SessionStoreMessage,
  type StoredMessageEntry,
} from '../sessionStoreCore';

/** 完整消息夹具（覆盖可规范化字段） */
function fullMessage(id: string): SessionStoreMessage {
  return {
    id,
    role: 'assistant',
    content: '正文',
    status: 'done',
    thinking: '思考',
    parts: [{ kind: 'image_ref', relPath: 'a.png', sha256: 'sha' }],
    blocks: [{ type: 'image-ref', relPath: 'a.png', sha256: 'sha' }],
    meta: { model: 'm1' },
    usage: { inputTokens: 12, outputTokens: 3 },
  };
}

describe('会话 raw 双写收口', () => {
  it('新写入 entry 不携带 raw，且可无损 round-trip', () => {
    const message = fullMessage('m1');
    const entry = storedEntryFromMessage({
      message,
      fallbackId: 'm1',
      parentId: null,
      timestamp: 1,
    });
    expect('raw' in entry).toBe(false);
    expect(entryToStoreMessage(entry)).toEqual(message);
  });

  it('规范化 entry 体积明显小于旧 raw 双写', () => {
    const message = fullMessage('m1');
    const entry = storedEntryFromMessage({
      message,
      fallbackId: 'm1',
      parentId: null,
      timestamp: 1,
    });
    const legacy = { ...entry, raw: message };
    expect(JSON.stringify(legacy).length).toBeGreaterThan(JSON.stringify(entry).length * 1.8);
  });

  it('旧 entry 带 raw 时优先还原 raw 原文', () => {
    const legacy = {
      id: 'm1',
      parentId: null,
      timestamp: 1,
      kind: 'message',
      role: 'assistant',
      content: '外层正文',
      raw: { id: 'm1', role: 'assistant', content: '原文', extra: 'legacy-only' },
    } as StoredMessageEntry;
    const message = entryToStoreMessage(legacy);
    expect(message.content).toBe('原文');
    expect((message as unknown as { extra?: string }).extra).toBe('legacy-only');
  });

  it('旧 raw 缺少 blocks 时由 entry 补齐', () => {
    const blocks = [{ type: 'image-ref', relPath: 'a.png' }];
    const legacy = {
      id: 'm1',
      parentId: null,
      timestamp: 1,
      kind: 'message',
      role: 'user',
      content: '看图',
      blocks,
      raw: { id: 'm1', role: 'user', content: '看图' },
    } as StoredMessageEntry;
    expect(entryToStoreMessage(legacy).blocks).toEqual(blocks);
  });

  it('迁移落盘不写 raw，加载仍完整还原', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-raw-'));
    const meta = { workspaceKey: 'ws', title: '会话', createdAt: 1 };
    try {
      const message = fullMessage('m1');
      await migrateSnapshotToJsonl({ root, meta, threadId: 't1', messages: [message] });
      const file = sessionFilePath({ root, workspaceKey: 'ws', threadId: 't1' });
      const text = fs.readFileSync(file, 'utf-8');
      expect(text).not.toContain('"raw"');
      const loaded = await loadSession({ root, meta, threadId: 't1' });
      expect(loaded.messages[0]).toEqual(message);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('旧会话 raw 文件可加载，追加新消息不重写旧 raw', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-raw-legacy-'));
    const meta = { workspaceKey: 'ws', title: '会话', createdAt: 1 };
    try {
      const legacyMessage: SessionStoreMessage = { id: 'm1', role: 'user', content: '旧正文' };
      const legacyEntry = {
        ...buildEntriesFromMessages([legacyMessage], 1)[0],
        raw: { id: 'm1', role: 'user', content: '旧原文', legacy: true },
      };
      const file = sessionFilePath({ root, workspaceKey: 'ws', threadId: 't1' });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        `${JSON.stringify({ v: 1, threadId: 't1', workspaceKey: 'ws', title: '会话', createdAt: 1 })}\n${JSON.stringify(legacyEntry)}\n`,
        'utf-8',
      );
      const oldText = fs.readFileSync(file, 'utf-8');
      await appendMessageEntry({
        root,
        meta,
        threadId: 't1',
        message: { id: 'm2', role: 'assistant', content: '新正文' },
      });
      const newText = fs.readFileSync(file, 'utf-8');
      expect(newText.startsWith(oldText)).toBe(true);
      const loaded = await loadSession({ root, meta, threadId: 't1' });
      expect(loaded.messages.find((message) => message.id === 'm1')?.content).toBe('旧原文');
      expect(loaded.messages.find((message) => message.id === 'm2')?.content).toBe('新正文');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
