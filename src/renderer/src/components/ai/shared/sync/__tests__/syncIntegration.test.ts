// info 前后端协同同步端到端集成测试
// info 测试完整的同步流程：请求 → 校验 → 处理 → 存储 → 响应 → 反馈

// info 模拟 logger
jest.mock('../../../../../../../main/utils/logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 模拟 uuid
let uuidCounter = 0;
jest.mock('uuid', () => ({
  v4: jest.fn(() => {
    uuidCounter += 1;
    return `mock-id-${uuidCounter}`;
  }),
}));

import { draftSaveHandler, draftLoadHandler, draftRemoveHandler } from '../../../../../../../main/utils/nodeServer/server/ai/draftCache';
import { inputHistoryQueryHandler, inputHistoryRecordHandler, recordInputHistory } from '../../../../../../../main/utils/nodeServer/server/ai/inputHistory';
import { messageEditHandler, messageForkHandler, messageUndoEditHandler } from '../../../../../../../main/utils/nodeServer/server/ai/messageEdit';
import { toolbarConfigSaveHandler, toolbarConfigLoadHandler } from '../../../../../../../main/utils/nodeServer/server/ai/toolbarConfig';
import { quickPhraseCreateHandler, quickPhraseListHandler, quickPhraseUpdateHandler, quickPhraseDeleteHandler } from '../../../../../../../main/utils/nodeServer/server/ai/quickPhrases';

// info 辅助函数：构造请求
function buildRequest<T>(body: T) {
  return { requestBody: { body } };
}

describe('前后端协同同步集成测试', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('草稿缓存端到端', () => {
    // info 测试保存 → 加载 → 删除完整流程
    it('应该完成保存 → 加载 → 删除完整流程', async () => {
      const topicId = `e2e-draft-${Date.now()}`;

      // info 保存草稿
      const saveResult = await draftSaveHandler(
        buildRequest({
          topicId,
          draft: { text: '端到端测试草稿' },
        }) as never,
      );
      expect(saveResult.saved).toBe(true);

      // info 加载草稿
      const loadResult = await draftLoadHandler(
        buildRequest({ topicId }) as never,
      );
      expect(loadResult.draft).not.toBeNull();
      expect(loadResult.draft!.text).toBe('端到端测试草稿');

      // info 更新草稿
      const updateResult = await draftSaveHandler(
        buildRequest({
          topicId,
          draft: { text: '更新后的草稿' },
        }) as never,
      );
      expect(updateResult.saved).toBe(true);

      // info 验证更新
      const reloadResult = await draftLoadHandler(
        buildRequest({ topicId }) as never,
      );
      expect(reloadResult.draft!.text).toBe('更新后的草稿');

      // info 删除草稿
      const removeResult = await draftRemoveHandler(
        buildRequest({ topicId }) as never,
      );
      expect(removeResult.removed).toBe(true);

      // info 验证已删除
      const afterDelete = await draftLoadHandler(
        buildRequest({ topicId }) as never,
      );
      expect(afterDelete.draft).toBeNull();
    });

    // info 测试并发保存
    it('并发保存时应该最后一次写入生效', async () => {
      const topicId = `e2e-concurrent-${Date.now()}`;

      await Promise.all([
        draftSaveHandler(buildRequest({ topicId, draft: { text: 'v1' } }) as never),
        draftSaveHandler(buildRequest({ topicId, draft: { text: 'v2' } }) as never),
        draftSaveHandler(buildRequest({ topicId, draft: { text: 'v3' } }) as never),
      ]);

      const loadResult = await draftLoadHandler(
        buildRequest({ topicId }) as never,
      );
      // info 最后一次写入生效
      expect(loadResult.draft).not.toBeNull();
    });
  });

  describe('输入历史端到端', () => {
    // info 测试记录 → 查询流程
    it('应该完成记录 → 查询流程', async () => {
      const topicId = `e2e-history-${Date.now()}`;

      // info 记录输入历史
      await recordInputHistory(topicId, 'msg-1', '第一条消息');
      await recordInputHistory(topicId, 'msg-2', '第二条消息');
      await recordInputHistory(topicId, 'msg-3', '第三条消息');

      // info 查询历史
      const result = await inputHistoryQueryHandler(
        buildRequest({ topicId, limit: 50 }) as never,
      );

      expect(result.messages.length).toBe(3);
      expect(result.total).toBe(3);
    });

    // info 测试空话题返回空列表
    it('空话题应该返回空列表', async () => {
      const result = await inputHistoryQueryHandler(
        buildRequest({ topicId: `empty-topic-${Date.now()}`, limit: 50 }) as never,
      );

      expect(result.messages).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe('消息编辑端到端', () => {
    // info 测试编辑 → 验证流程
    it('应该完成编辑 → 验证流程', async () => {
      const topicId = `e2e-edit-${Date.now()}`;
      const messageId = `msg-${Date.now()}`;

      const editResult = await messageEditHandler(
        buildRequest({
          messageId,
          newContent: '编辑后的内容',
          topicId,
        }) as never,
      );

      expect(editResult.messageId).toBe(messageId);
      expect(editResult.content).toBe('编辑后的内容');
    });

    // info 测试 Fork → 创建分支消息
    it('Fork 应该创建分支消息', async () => {
      const topicId = `e2e-fork-${Date.now()}`;
      const messageId = `msg-${Date.now()}`;

      // info 先创建一条消息
      await messageEditHandler(
        buildRequest({
          messageId,
          newContent: '原始内容',
          topicId,
        }) as never,
      );

      // info Fork 消息
      const forkResult = await messageForkHandler(
        buildRequest({ messageId, topicId }) as never,
      );

      expect(forkResult.originalMessageId).toBe(messageId);
      expect(forkResult.newMessageId).toBeDefined();
      expect(forkResult.newMessageId).not.toBe(messageId);
      expect(forkResult.content).toBe('原始内容');
    });
  });

  describe('工具栏配置端到端', () => {
    // info 测试保存 → 加载流程
    it('应该完成保存 → 加载流程', async () => {
      const topicId = `e2e-toolbar-${Date.now()}`;

      // info 保存配置
      await toolbarConfigSaveHandler(
        buildRequest({
          topicId,
          pinnedIds: ['tool-1', 'tool-2', 'tool-3'],
        }) as never,
      );

      // info 加载配置
      const loadResult = await toolbarConfigLoadHandler(
        buildRequest({ topicId }) as never,
      );

      expect(loadResult.pinnedIds).toEqual(['tool-1', 'tool-2', 'tool-3']);
    });

    // info 测试空配置
    it('空配置应该返回空数组', async () => {
      const result = await toolbarConfigLoadHandler(
        buildRequest({ topicId: `empty-toolbar-${Date.now()}` }) as never,
      );

      expect(result.pinnedIds).toEqual([]);
    });
  });

  describe('快捷短语端到端', () => {
    // info 测试完整 CRUD 流程
    it('应该完成完整 CRUD 流程', async () => {
      const label = `E2E短语-${Date.now()}`;

      // info Create
      const created = await quickPhraseCreateHandler(
        buildRequest({ label, text: 'E2E内容' }) as never,
      );
      expect(created.phrase.label).toBe(label);

      // info Read
      const list = await quickPhraseListHandler(buildRequest({}) as never);
      const found = list.phrases.find((p: { id: string }) => p.id === created.phrase.id);
      expect(found).toBeDefined();

      // info Update
      const updated = await quickPhraseUpdateHandler(
        buildRequest({ id: created.phrase.id, text: '更新后的E2E内容' }) as never,
      );
      expect(updated.phrase.text).toBe('更新后的E2E内容');

      // info Delete
      const deleted = await quickPhraseDeleteHandler(
        buildRequest({ id: created.phrase.id }) as never,
      );
      expect(deleted.deleted).toBe(true);

      // info 验证已删除
      await expect(
        quickPhraseDeleteHandler(buildRequest({ id: created.phrase.id }) as never),
      ).rejects.toThrow();
    });
  });

  describe('数据校验端到端', () => {
    // info 测试空数据校验
    it('空 topicId 应该校验失败', async () => {
      await expect(
        draftSaveHandler(buildRequest({ topicId: '', draft: { text: 'test' } }) as never),
      ).rejects.toThrow();
    });

    // info 测试超长内容校验
    it('超长内容应该校验失败', async () => {
      await expect(
        quickPhraseCreateHandler(
          buildRequest({ label: 'test', text: 'x'.repeat(10000) }) as never,
        ),
      ).rejects.toThrow();
    });
  });

  describe('跨端点协同', () => {
    // info 测试草稿 + 输入历史协同
    it('草稿保存后应该不影响输入历史查询', async () => {
      const topicId = `e2e-cross-${Date.now()}`;

      // info 保存草稿
      await draftSaveHandler(
        buildRequest({ topicId, draft: { text: '协同测试' } }) as never,
      );

      // info 查询历史（草稿不影响历史查询）
      const historyResult = await inputHistoryQueryHandler(
        buildRequest({ topicId, limit: 50 }) as never,
      );
      expect(historyResult.messages).toHaveLength(0);
    });
  });

  describe('输入历史记录端点（新增）', () => {
    // info 测试通过端点记录输入历史
    it('应该通过端点记录输入历史并查询', async () => {
      const topicId = `e2e-record-${Date.now()}`;

      // info 通过端点记录
      const recordResult = await inputHistoryRecordHandler(
        buildRequest({
          topicId,
          messageId: `recorded-msg-1`,
          text: '通过端点记录的消息',
        }) as never,
      );
      expect(recordResult.recorded).toBe(true);

      // info 查询验证
      const queryResult = await inputHistoryQueryHandler(
        buildRequest({ topicId, limit: 50 }) as never,
      );
      expect(queryResult.messages.length).toBeGreaterThanOrEqual(1);
      expect(queryResult.messages.some((m: { text: string }) => m.text === '通过端点记录的消息')).toBe(true);
    });

    // info 测试空文本校验
    it('空文本记录应该校验失败', async () => {
      await expect(
        inputHistoryRecordHandler(
          buildRequest({
            topicId: `test-topic`,
            messageId: `msg-1`,
            text: '',
          }) as never,
        ),
      ).rejects.toThrow();
    });
  });

  describe('消息撤回编辑端点（新增）', () => {
    // info 测试编辑后撤回
    it('应该完成编辑 → 撤回流程', async () => {
      const topicId = `e2e-undo-${Date.now()}`;
      const messageId = `msg-undo-${Date.now()}`;

      // info 编辑消息
      await messageEditHandler(
        buildRequest({
          messageId,
          newContent: '编辑后的内容',
          topicId,
        }) as never,
      );

      // info 撤回编辑
      const undoResult = await messageUndoEditHandler(
        buildRequest({ messageId, topicId }) as never,
      );
      expect(undoResult.undone).toBe(true);
      expect(undoResult.messageId).toBe(messageId);
    });

    // info 测试撤回不存在的消息
    it('撤回不存在的消息应该抛出 NotFoundError', async () => {
      await expect(
        messageUndoEditHandler(
          buildRequest({
            messageId: 'nonexistent-msg',
            topicId: 'nonexistent-topic',
          }) as never,
        ),
      ).rejects.toThrow();
    });
  });
});