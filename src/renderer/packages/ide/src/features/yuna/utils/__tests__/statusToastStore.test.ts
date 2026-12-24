/**
 * 状态提示数据源测：同 key 合并、跨窗口更新、队列上限淘汰、语气与 TTL。
 */
import {
  STATUS_TOAST_QUEUE_LIMIT,
  dismissAllStatusToasts,
  getStatusToasts,
  showStatusToast,
} from '../../../../../../agent-chat/src/utils/statusToastStore';

/** 推进合并窗口，让缓冲提示落盘 */
function flushToastWindow(): void {
  jest.advanceTimersByTime(200);
}

describe('statusToastStore', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    dismissAllStatusToasts();
  });

  afterEach(() => {
    dismissAllStatusToasts();
    jest.useRealTimers();
  });

  it('同一 dedupeKey 在合并窗口内只保留最新一条', () => {
    showStatusToast({ message: 'v1', dedupeKey: 'sync', ttlMs: 0 });
    showStatusToast({ message: 'v2', dedupeKey: 'sync', ttlMs: 0 });
    flushToastWindow();

    const items = getStatusToasts();
    expect(items).toHaveLength(1);
    expect(items[0].message).toBe('v2');
  });

  it('同一 dedupeKey 跨窗口更新而非叠加', () => {
    showStatusToast({ message: 'v1', dedupeKey: 'sync', ttlMs: 0 });
    flushToastWindow();
    showStatusToast({ message: 'v2', dedupeKey: 'sync', ttlMs: 0 });
    flushToastWindow();

    const items = getStatusToasts();
    expect(items).toHaveLength(1);
    expect(items[0].message).toBe('v2');
  });

  it('队列超过上限时淘汰最旧提示', () => {
    const total = STATUS_TOAST_QUEUE_LIMIT + 1;
    for (let index = 0; index < total; index += 1) {
      showStatusToast({ message: `消息 ${index}`, dedupeKey: `key-${index}`, ttlMs: 0 });
    }
    flushToastWindow();

    const items = getStatusToasts();
    expect(items).toHaveLength(STATUS_TOAST_QUEUE_LIMIT);
    expect(items.some((item) => item.message === '消息 0')).toBe(false);
    expect(items.some((item) => item.message === `消息 ${total - 1}`)).toBe(true);
  });

  it('缺省语气为 info 并保留动作', () => {
    const run = jest.fn();
    showStatusToast({ message: 'done', action: { label: '撤销', run }, ttlMs: 0 });
    flushToastWindow();

    const [item] = getStatusToasts();
    expect(item.tone).toBe('info');
    expect(item.action?.label).toBe('撤销');
  });

  it('TTL 到期后自动移除提示', () => {
    showStatusToast({ message: '短暂提示', ttlMs: 2400 });
    flushToastWindow();
    expect(getStatusToasts()).toHaveLength(1);

    jest.advanceTimersByTime(2400);
    expect(getStatusToasts()).toHaveLength(0);
  });
});
