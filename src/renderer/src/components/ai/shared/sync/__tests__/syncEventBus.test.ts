// info 同步事件总线单元测试
// info 测试 syncEventBus 的订阅/发布/取消/历史记录功能

import {
  syncEventBus,
  SyncEventType,
  SyncEventPayload,
} from '../syncEventBus';

describe('SyncEventBus', () => {
  beforeEach(() => {
    // info 清除所有监听器（通过内部访问）
    (syncEventBus as unknown as { clearListeners: () => void }).clearListeners?.();
  });

  describe('subscribe', () => {
    // info 测试订阅事件
    it('应该成功订阅事件并返回取消函数', () => {
      const listener = jest.fn();
      const unsubscribe = syncEventBus.subscribe(
        SyncEventType.DRAFT_SYNCED,
        listener,
      );

      expect(typeof unsubscribe).toBe('function');

      // info 触发事件
      syncEventBus.emit(SyncEventType.DRAFT_SYNCED, { content: 'test' });

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({
          type: SyncEventType.DRAFT_SYNCED,
          data: { content: 'test' },
        }),
      );
    });

    // info 测试取消订阅
    it('取消订阅后不应再收到事件', () => {
      const listener = jest.fn();
      const unsubscribe = syncEventBus.subscribe(
        SyncEventType.DRAFT_SYNCED,
        listener,
      );

      unsubscribe();

      syncEventBus.emit(SyncEventType.DRAFT_SYNCED, { content: 'test' });

      expect(listener).not.toHaveBeenCalled();
    });

    // info 测试多个订阅者
    it('多个订阅者应该都收到事件', () => {
      const listener1 = jest.fn();
      const listener2 = jest.fn();

      syncEventBus.subscribe(SyncEventType.DRAFT_SYNCED, listener1);
      syncEventBus.subscribe(SyncEventType.DRAFT_SYNCED, listener2);

      syncEventBus.emit(SyncEventType.DRAFT_SYNCED, { content: 'test' });

      expect(listener1).toHaveBeenCalledTimes(1);
      expect(listener2).toHaveBeenCalledTimes(1);
    });
  });

  describe('emit', () => {
    // info 测试事件类型隔离
    it('不同事件类型不应互相触发', () => {
      const draftListener = jest.fn();
      const historyListener = jest.fn();

      syncEventBus.subscribe(SyncEventType.DRAFT_SYNCED, draftListener);
      syncEventBus.subscribe(SyncEventType.INPUT_HISTORY_SYNCED, historyListener);

      syncEventBus.emit(SyncEventType.DRAFT_SYNCED, { content: 'test' });

      expect(draftListener).toHaveBeenCalledTimes(1);
      expect(historyListener).not.toHaveBeenCalled();
    });

    // info 测试事件携带 source 信息
    it('应该携带 source 信息', () => {
      const listener = jest.fn();

      syncEventBus.subscribe(SyncEventType.QUICK_PHRASE_SYNCED, listener);

      syncEventBus.emit(
        SyncEventType.QUICK_PHRASE_SYNCED,
        { id: 'phrase-1' },
        'useQuickPhraseSync',
      );

      const payload: SyncEventPayload = listener.mock.calls[0][0];
      expect(payload.source).toBe('useQuickPhraseSync');
      expect(payload.timestamp).toBeGreaterThan(0);
    });

    // info 测试空数据事件
    it('应该支持空数据事件', () => {
      const listener = jest.fn();

      syncEventBus.subscribe(SyncEventType.SYNC_STATE_CHANGED, listener);

      syncEventBus.emit(SyncEventType.SYNC_STATE_CHANGED);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({
          type: SyncEventType.SYNC_STATE_CHANGED,
          data: undefined,
        }),
      );
    });
  });

  describe('history', () => {
    // info 测试历史记录
    it('应该记录事件历史', () => {
      syncEventBus.emit(SyncEventType.DRAFT_SYNCED, { id: 'd1' });
      syncEventBus.emit(SyncEventType.QUICK_PHRASE_SYNCED, { id: 'p1' });

      const history = syncEventBus.getHistory();

      expect(history.length).toBeGreaterThanOrEqual(2);
      expect(history.some((e) => e.type === SyncEventType.DRAFT_SYNCED)).toBe(true);
      expect(history.some((e) => e.type === SyncEventType.QUICK_PHRASE_SYNCED)).toBe(true);
    });
  });

  describe('所有事件类型', () => {
    // info 测试所有事件类型都能正确触发
    const eventTypes = [
      SyncEventType.DRAFT_SYNCED,
      SyncEventType.DRAFT_SYNC_FAILED,
      SyncEventType.QUICK_PHRASE_SYNCED,
      SyncEventType.MESSAGE_EDIT_SYNCED,
      SyncEventType.INPUT_HISTORY_SYNCED,
      SyncEventType.TOOLBAR_CONFIG_SYNCED,
      SyncEventType.OFFLINE_QUEUE_REPLAYED,
      SyncEventType.SYNC_CONFLICT_DETECTED,
      SyncEventType.SYNC_CONFLICT_RESOLVED,
      SyncEventType.SYNC_STATE_CHANGED,
    ];

    eventTypes.forEach((eventType) => {
      it(`事件类型 ${eventType} 应该能触发`, () => {
        const listener = jest.fn();

        syncEventBus.subscribe(eventType, listener);
        syncEventBus.emit(eventType, { test: true });

        expect(listener).toHaveBeenCalledTimes(1);
      });
    });
  });
});