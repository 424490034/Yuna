// info 消息等待队列纯逻辑单测：FIFO 入队 / 重排校验 / 删除 / 取出盾 / 清空 / 崩溃对账
import {
  enqueueItem,
  reconcileOnLoad,
  removeItem,
  reorderItems,
  selectThreadsWithDrainableHead,
  takeItem,
  takeQueued,
  type IdeChatQueueItem,
} from '../ideChatQueue';

/** 构造队列项（可覆盖字段） */
function item(id: string, overrides: Partial<IdeChatQueueItem> = {}): IdeChatQueueItem {
  return { id, createdAt: 0, status: 'queued', text: id, ...overrides };
}

describe('ideChatQueue 纯逻辑', () => {
  describe('enqueueItem', () => {
    it('按 FIFO 追加队尾且不改动入参', () => {
      const base = [item('a'), item('b')];
      const next = enqueueItem(base, item('c'));
      expect(next.map((i) => i.id)).toEqual(['a', 'b', 'c']);
      expect(base.map((i) => i.id)).toEqual(['a', 'b']);
    });
  });

  describe('reorderItems', () => {
    it('同集合排列时按有序 id 重排', () => {
      const list = [item('a'), item('b'), item('c')];
      const next = reorderItems(list, ['c', 'a', 'b']);
      expect(next?.map((i) => i.id)).toEqual(['c', 'a', 'b']);
    });

    it('长度不一致返回 null', () => {
      expect(reorderItems([item('a'), item('b')], ['a'])).toBeNull();
    });

    it('含未知 id 返回 null', () => {
      expect(reorderItems([item('a'), item('b')], ['a', 'x'])).toBeNull();
    });

    it('含重复 id 返回 null', () => {
      expect(reorderItems([item('a'), item('b')], ['a', 'a'])).toBeNull();
    });
  });

  describe('removeItem', () => {
    it('删除指定 id 且不改动入参', () => {
      const base = [item('a'), item('b')];
      const next = removeItem(base, 'a');
      expect(next.map((i) => i.id)).toEqual(['b']);
      expect(base).toHaveLength(2);
    });

    it('id 不存在时原样返回', () => {
      const base = [item('a')];
      expect(removeItem(base, 'x')).toEqual(base);
    });
  });

  describe('takeItem', () => {
    it('取出 queued 项并返回剩余列表', () => {
      const base = [item('a'), item('b')];
      const taken = takeItem(base, 'b');
      expect(taken?.item.id).toBe('b');
      expect(taken?.list.map((i) => i.id)).toEqual(['a']);
    });

    it('拒绝 dispatching 项', () => {
      const base = [item('a', { status: 'dispatching' })];
      expect(takeItem(base, 'a')).toBeNull();
    });

    it('id 不存在返回 null', () => {
      expect(takeItem([item('a')], 'x')).toBeNull();
    });
  });

  describe('takeQueued', () => {
    it('取出全部非 dispatching 项并返回剩余盾位', () => {
      const base = [
        item('a', { status: 'dispatching' }),
        item('b'),
        item('c', { status: 'promoted' }),
      ];
      const taken = takeQueued(base);
      expect(taken.items.map((i) => i.id)).toEqual(['b', 'c']);
      expect(taken.list.map((i) => i.id)).toEqual(['a']);
    });

    it('全为等待项时清空列表且不丢顺序', () => {
      const base = [item('a'), item('b')];
      const taken = takeQueued(base);
      expect(taken.items.map((i) => i.id)).toEqual(['a', 'b']);
      expect(taken.list).toEqual([]);
    });

    it('空列表返回空取出项与空剩余', () => {
      const taken = takeQueued([]);
      expect(taken.items).toEqual([]);
      expect(taken.list).toEqual([]);
    });
  });

  describe('reconcileOnLoad', () => {
    it('dispatching/promoted 归位 queued', () => {
      const list = [
        item('a', { status: 'dispatching' }),
        item('b', { status: 'promoted' }),
      ];
      const next = reconcileOnLoad(list, () => false);
      expect(next.map((i) => i.status)).toEqual(['queued', 'queued']);
    });

    it('尾部已有等值用户消息时丢弃该条', () => {
      const list = [
        item('a', { status: 'dispatching' }),
        item('b', { status: 'promoted' }),
        item('c'),
      ];
      const next = reconcileOnLoad(list, (i) => i.id === 'a');
      expect(next.map((i) => i.id)).toEqual(['b', 'c']);
      expect(next.map((i) => i.status)).toEqual(['queued', 'queued']);
    });

    it('queued 项不查询谓词且保持原状', () => {
      const predicate = jest.fn(() => true);
      const next = reconcileOnLoad([item('a')], predicate);
      expect(next.map((i) => i.id)).toEqual(['a']);
      expect(predicate).not.toHaveBeenCalled();
    });
  });

  describe('selectThreadsWithDrainableHead', () => {
    it('收集队首可派发的线程，跳过在飞盾队首', () => {
      const next = selectThreadsWithDrainableHead({
        'thread-a': [item('a1')],
        'thread-b': [item('b1', { status: 'dispatching' }), item('b2')],
        'thread-c': [item('c1', { status: 'promoted' })],
      });
      expect(next.sort()).toEqual(['thread-a', 'thread-c']);
    });

    it('跳过空队列且不改动入参', () => {
      const queues = { 'thread-a': [] as IdeChatQueueItem[], 'thread-b': [item('b1')] };
      expect(selectThreadsWithDrainableHead(queues)).toEqual(['thread-b']);
      expect(Object.keys(queues)).toEqual(['thread-a', 'thread-b']);
    });

    it('无待发队列时返回空数组', () => {
      expect(selectThreadsWithDrainableHead({})).toEqual([]);
    });
  });
});
