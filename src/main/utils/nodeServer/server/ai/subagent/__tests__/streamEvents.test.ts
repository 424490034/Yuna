/**
 * @jest-environment node
 */
// info streamEvents 测试 — 验证 SSE 流式事件订阅/发布/取消订阅逻辑

// info 模块无外部依赖，无需 mock

describe('streamEvents', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  describe('subscribeStreamEvents / publishStreamEvent', () => {
    it('订阅后能收到发布的事件', () => {
      const { subscribeStreamEvents, publishStreamEvent } =
        jest.requireActual('../streamEvents');
      const callback = jest.fn();
      subscribeStreamEvents('part-1', callback);
      publishStreamEvent('part-1', { type: 'text-delta', content: 'hello' });
      expect(callback).toHaveBeenCalledTimes(1);
      expect(callback).toHaveBeenCalledWith({
        type: 'text-delta',
        content: 'hello',
      });
    });

    it('多个订阅者都能收到同一事件', () => {
      const {
        subscribeStreamEvents,
        publishStreamEvent,
      } = jest.requireActual('../streamEvents');
      const callback1 = jest.fn();
      const callback2 = jest.fn();
      subscribeStreamEvents('part-1', callback1);
      subscribeStreamEvents('part-1', callback2);
      publishStreamEvent('part-1', { type: 'text-delta', content: 'hello' });
      expect(callback1).toHaveBeenCalledTimes(1);
      expect(callback2).toHaveBeenCalledTimes(1);
    });

    it('不匹配 partId 的订阅者不会收到事件', () => {
      const {
        subscribeStreamEvents,
        publishStreamEvent,
      } = jest.requireActual('../streamEvents');
      const callback = jest.fn();
      subscribeStreamEvents('part-1', callback);
      publishStreamEvent('part-2', { type: 'text-delta', content: 'hello' });
      expect(callback).not.toHaveBeenCalled();
    });

    it('无订阅者时发布事件不会报错', () => {
      const { publishStreamEvent } = jest.requireActual('../streamEvents');
      expect(() => {
        publishStreamEvent('part-1', { type: 'text-delta', content: 'hello' });
      }).not.toThrow();
    });

    it('取消订阅后不再收到事件', () => {
      const {
        subscribeStreamEvents,
        publishStreamEvent,
      } = jest.requireActual('../streamEvents');
      const callback = jest.fn();
      const unsubscribe = subscribeStreamEvents('part-1', callback);
      unsubscribe();
      publishStreamEvent('part-1', { type: 'text-delta', content: 'hello' });
      expect(callback).not.toHaveBeenCalled();
    });

    it('取消订阅后清理空的 Set', () => {
      const {
        subscribeStreamEvents,
        publishStreamEvent,
      } = jest.requireActual('../streamEvents');
      const callback = jest.fn();
      const unsubscribe = subscribeStreamEvents('part-1', callback);
      unsubscribe();
      // 再次订阅同一 partId 能正常工作
      const callback2 = jest.fn();
      subscribeStreamEvents('part-1', callback2);
      publishStreamEvent('part-1', { type: 'text-delta', content: 'hello' });
      expect(callback2).toHaveBeenCalledTimes(1);
    });

    it('多个 partId 的事件互不干扰', () => {
      const {
        subscribeStreamEvents,
        publishStreamEvent,
      } = jest.requireActual('../streamEvents');
      const callback1 = jest.fn();
      const callback2 = jest.fn();
      subscribeStreamEvents('part-a', callback1);
      subscribeStreamEvents('part-b', callback2);
      publishStreamEvent('part-a', { type: 'text-delta', content: 'for A' });
      publishStreamEvent('part-b', { type: 'text-delta', content: 'for B' });
      expect(callback1).toHaveBeenCalledWith({
        type: 'text-delta',
        content: 'for A',
      });
      expect(callback2).toHaveBeenCalledWith({
        type: 'text-delta',
        content: 'for B',
      });
    });

    it('单个订阅者异常不影响其他订阅者', () => {
      const {
        subscribeStreamEvents,
        publishStreamEvent,
      } = jest.requireActual('../streamEvents');
      const throwingCallback = jest.fn(() => {
        throw new Error('callback error');
      });
      const normalCallback = jest.fn();
      subscribeStreamEvents('part-1', throwingCallback);
      subscribeStreamEvents('part-1', normalCallback);
      expect(() => {
        publishStreamEvent('part-1', { type: 'text-delta', content: 'hello' });
      }).not.toThrow();
      expect(normalCallback).toHaveBeenCalledTimes(1);
    });
  });
});
