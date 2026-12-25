/**
 * knowledgeWritebackApply / ApplyUpdate 单测：note 知识项创建、追加/修订、版本与冲突保护。
 */
jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    checkIdempotency: jest.fn(),
    getItemsByBaseId: jest.fn(),
    updateItem: jest.fn(),
  },
}));
jest.mock('../../../../nodeServer/store/ai/knowledgeItemVersionStore', () => ({
  KnowledgeItemVersionStore: {
    getId: jest.fn(() => 'ver-new'),
    getLatestItemVersion: jest.fn(),
    createItemVersion: jest.fn(),
  },
}));
jest.mock('../../../../ai/tools/repository/KnowledgeWorkflowService', () => ({
  knowledgeWorkflowService: { addItems: jest.fn() },
}));
jest.mock('../../../../ai/tools/repository/JobManager', () => ({
  jobManager: { enqueueJob: jest.fn() },
}));

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeItemVersionStore } from '../../../../nodeServer/store/ai/knowledgeItemVersionStore';
import { knowledgeWorkflowService } from '../../../../ai/tools/repository/KnowledgeWorkflowService';
import { jobManager } from '../../../../ai/tools/repository/JobManager';
import { computeContentHash } from '../knowledgeWritebackPolicyCore';
import {
  createWritebackNoteItem,
  inspectWritebackTarget,
} from '../knowledgeWritebackApply';
import { updateWritebackNoteItem } from '../knowledgeWritebackApplyUpdate';
import type { AIKnowledgeItem, AIKnowledgeModel } from '../../../../nodeServer/types/ai/knowledgeType';

const checkIdempotencyMock = AIKnowledgeStore.checkIdempotency as jest.Mock;
const getItemsMock = AIKnowledgeStore.getItemsByBaseId as jest.Mock;
const updateItemMock = AIKnowledgeStore.updateItem as jest.Mock;
const latestVersionMock = KnowledgeItemVersionStore.getLatestItemVersion as jest.Mock;
const createVersionMock = KnowledgeItemVersionStore.createItemVersion as jest.Mock;
const addItemsMock = knowledgeWorkflowService.addItems as jest.Mock;
const enqueueJobMock = jobManager.enqueueJob as jest.Mock;

// info 构造落地上下文
const context = {
  threadId: 'thread-1',
  assistantMessageId: 'assistant-1',
  jobId: 'job-1',
  dedupeKey: 'dedupe-1',
};

// info 构造知识库与 note 知识项
function makeBase(rootDir: string): AIKnowledgeModel {
  return {
    id: 1, name: '项目规范', description: '', rootPath: path.join(rootDir, 'kb', '1'),
    createTime: 1, updateTime: 1, chunkSize: 1024, chunkOverlap: 200, threshold: 0,
    documentCount: 10, searchMode: 'hybrid', hybridAlpha: 0.7, status: 'completed',
  };
}

function makeNoteItem(overrides: Partial<AIKnowledgeItem> = {}): AIKnowledgeItem {
  return {
    id: 'item-1', baseId: 1, type: 'note', path: 'note_1.md', name: 'Docker 部署端口',
    status: 'completed', source: 'note', chunkCount: 2, createdAt: 1, updatedAt: 1, ...overrides,
  };
}

// info 写入快照文件并返回路径
function writeSnapshot(rootDir: string, content: string): string {
  const sourceDir = path.join(rootDir, 'kb', '1', 'source');
  fs.mkdirSync(sourceDir, { recursive: true });
  const filePath = path.join(sourceDir, 'note_1.md');
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
}

describe('knowledgeWritebackApply', () => {
  let tmpDir: string;

  beforeEach(() => {
    jest.clearAllMocks();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kbwb-test-'));
    updateItemMock.mockResolvedValue(undefined);
    createVersionMock.mockResolvedValue(undefined);
    enqueueJobMock.mockResolvedValue({});
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('创建 note 知识项：调用 addItems 并记录 v1 版本；幂等命中按标题找回既有项', async () => {
    checkIdempotencyMock.mockResolvedValue(false);
    addItemsMock.mockResolvedValue({ success: true, data: { itemId: 'new-item-1' } });
    latestVersionMock.mockResolvedValue(undefined);
    const created = await createWritebackNoteItem({
      baseId: 1, title: 'Docker 部署端口', markdown: '生产监听 3080。', context,
    });
    expect(created).toEqual({ ok: true, appliedItemId: 'new-item-1', version: 1 });
    expect(addItemsMock).toHaveBeenCalledWith(expect.objectContaining({
      baseId: 1, source: 'note', name: 'Docker 部署端口', noteContent: '生产监听 3080。',
      idempotencyKey: 'kbwb:job-1:dedupe-1',
    }));
    expect(createVersionMock).toHaveBeenCalledWith(expect.objectContaining({
      itemId: 'new-item-1', version: 1, changeKind: 'create',
    }));

    // info 幂等命中：按标题找回既有项
    checkIdempotencyMock.mockResolvedValue(true);
    getItemsMock.mockResolvedValue([makeNoteItem({ id: 'existing-9', name: 'Docker 部署端口' })]);
    const recovered = await createWritebackNoteItem({
      baseId: 1, title: 'Docker 部署端口', markdown: '内容', context,
    });
    expect(recovered).toEqual({ ok: true, appliedItemId: 'existing-9', version: 1, skipped: true });
    expect(addItemsMock).toHaveBeenCalledTimes(1);

    // info addItems 失败返回错误
    checkIdempotencyMock.mockResolvedValue(false);
    addItemsMock.mockResolvedValue({ success: false, error: 'boom' });
    expect(await createWritebackNoteItem({ baseId: 1, title: 'x', markdown: 'y', context }))
      .toEqual({ ok: false, conflict: false, error: 'boom' });
  });

  it('inspectWritebackTarget 区分 note/非 note 与可读正文', async () => {
    const base = makeBase(tmpDir);
    const note = makeNoteItem();
    const content = '已有正文';
    writeSnapshot(tmpDir, content);
    latestVersionMock.mockResolvedValue({ version: 3 });
    const inspected = await inspectWritebackTarget(base, note);
    expect(inspected).toEqual({
      isNote: true, version: 3, hash: computeContentHash(content), content,
    });
    const fileItem = makeNoteItem({ type: 'file', source: 'file' });
    expect(await inspectWritebackTarget(base, fileItem)).toEqual({
      isNote: false, version: null, hash: null, content: null,
    });
    fs.rmSync(path.join(tmpDir, 'kb', '1', 'source', 'note_1.md'));
    const missing = await inspectWritebackTarget(base, note);
    expect(missing).toMatchObject({ isNote: true, hash: null, content: null });
  });

  it('append 校验版本/哈希后原子写快照、记录新版本并入队重索引', async () => {
    const base = makeBase(tmpDir);
    const item = makeNoteItem();
    const initial = '已有正文';
    const filePath = writeSnapshot(tmpDir, initial);
    latestVersionMock.mockResolvedValue({ version: 2 });
    const result = await updateWritebackNoteItem({
      candidate: {
        baseId: 1, action: 'append', targetItemId: 'item-1', title: null,
        markdown: '追加段落', oldText: null, reason: '用户确认', confidence: 0.9,
        baseVersion: 2, baseHash: computeContentHash(initial),
      },
      base, item, context,
    });
    expect(result).toEqual({ ok: true, appliedItemId: 'item-1', version: 3 });
    expect(fs.readFileSync(filePath, 'utf8')).toBe('已有正文\n\n追加段落');
    expect(createVersionMock).toHaveBeenCalledWith(expect.objectContaining({
      itemId: 'item-1', version: 3, changeKind: 'append',
      content: '已有正文\n\n追加段落',
    }));
    expect(updateItemMock).toHaveBeenCalledWith('item-1', expect.objectContaining({ updatedAt: expect.any(Number) }));
    expect(enqueueJobMock).toHaveBeenCalledWith(
      'reindex-item', 1, 'item-1', expect.stringContaining('kbwb-reindex-'),
    );

    // info 重复追加幂等跳过
    latestVersionMock.mockResolvedValue({ version: 3 });
    const duplicate = await updateWritebackNoteItem({
      candidate: {
        baseId: 1, action: 'append', targetItemId: 'item-1', title: null,
        markdown: '追加段落', oldText: null, reason: '重复', confidence: 0.9,
        baseVersion: 3, baseHash: computeContentHash('已有正文\n\n追加段落'),
      },
      base, item, context,
    });
    expect(duplicate).toEqual({ ok: true, appliedItemId: 'item-1', version: 3, skipped: true });
  });

  it('append 版本或哈希不一致返回冲突，不修改文件', async () => {
    const base = makeBase(tmpDir);
    const item = makeNoteItem();
    const initial = '已有正文';
    const filePath = writeSnapshot(tmpDir, initial);
    latestVersionMock.mockResolvedValue({ version: 2 });
    const staleVersion = await updateWritebackNoteItem({
      candidate: {
        baseId: 1, action: 'append', targetItemId: 'item-1', title: null,
        markdown: '新内容', oldText: null, reason: 'r', confidence: 0.9,
        baseVersion: 1, baseHash: computeContentHash(initial),
      },
      base, item, context,
    });
    expect(staleVersion).toEqual({ ok: false, conflict: true, reason: expect.stringContaining('版本已变化') });
    const staleHash = await updateWritebackNoteItem({
      candidate: {
        baseId: 1, action: 'append', targetItemId: 'item-1', title: null,
        markdown: '新内容', oldText: null, reason: 'r', confidence: 0.9,
        baseVersion: 2, baseHash: computeContentHash('其他内容'),
      },
      base, item, context,
    });
    expect(staleHash).toEqual({ ok: false, conflict: true, reason: expect.stringContaining('内容已变化') });
    expect(fs.readFileSync(filePath, 'utf8')).toBe(initial);
    expect(createVersionMock).not.toHaveBeenCalled();
  });

  it('revise 唯一锚点替换成功；锚点失效/非 note 返回冲突', async () => {
    const base = makeBase(tmpDir);
    const item = makeNoteItem();
    const initial = '端口 3000，其余不变';
    const filePath = writeSnapshot(tmpDir, initial);
    latestVersionMock.mockResolvedValue({ version: 1 });
    const revised = await updateWritebackNoteItem({
      candidate: {
        baseId: 1, action: 'revise', targetItemId: 'item-1', title: null,
        markdown: '3080', oldText: '3000', reason: '更新端口', confidence: 0.9,
        baseVersion: 1, baseHash: computeContentHash(initial),
      },
      base, item, context,
    });
    expect(revised).toEqual({ ok: true, appliedItemId: 'item-1', version: 2 });
    expect(fs.readFileSync(filePath, 'utf8')).toBe('端口 3080，其余不变');

    // info 锚点失效
    latestVersionMock.mockResolvedValue({ version: 2 });
    const failed = await updateWritebackNoteItem({
      candidate: {
        baseId: 1, action: 'revise', targetItemId: 'item-1', title: null,
        markdown: 'x', oldText: '不存在', reason: 'r', confidence: 0.9,
        baseVersion: 2, baseHash: computeContentHash('端口 3080，其余不变'),
      },
      base, item, context,
    });
    expect(failed).toMatchObject({ ok: false, conflict: true });

    // info 非 note 目标不允许
    const nonNote = await updateWritebackNoteItem({
      candidate: {
        baseId: 1, action: 'append', targetItemId: 'item-1', title: null,
        markdown: 'x', oldText: null, reason: 'r', confidence: 0.9,
        baseVersion: null, baseHash: null,
      },
      base, item: makeNoteItem({ type: 'file', source: 'file' }), context,
    });
    expect(nonNote).toMatchObject({ ok: false, conflict: true });
  });
});
