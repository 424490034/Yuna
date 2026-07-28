// info ResourceList 分组工具测试
import {
  getResourceTimeBucket,
  composeResourceListGroupResolvers,
  createPinnedGroupResolver,
  createTimeGroupResolver,
  createPinnedFirstSorter,
  sortByResourceGroupRank,
  sortRankedResourceItems,
  compareResourceRecency,
} from '../resourceListGrouping';
import type { ResourceListItemBase, ResourceListGroup } from '../types';

// info 测试用 item 类型
interface TestItem extends ResourceListItemBase {
  pinned: boolean;
  updatedAt: number;
}

// info 当前时间基准（固定值避免测试波动）
const NOW = new Date('2025-06-15T10:00:00').getTime();
const ONE_DAY = 86400000;

describe('resourceListGrouping', () => {
  describe('getResourceTimeBucket', () => {
    it('今天的项应归入 today', () => {
      const ts = NOW - 3600000;
      expect(getResourceTimeBucket(ts, NOW)).toBe('today');
    });

    it('昨天的项应归入 yesterday', () => {
      const ts = NOW - ONE_DAY - 3600000;
      expect(getResourceTimeBucket(ts, NOW)).toBe('yesterday');
    });

    it('本周更早的项应归入 this-week', () => {
      const ts = NOW - 3 * ONE_DAY;
      expect(getResourceTimeBucket(ts, NOW)).toBe('this-week');
    });

    it('更久以前的项应归入 earlier', () => {
      const ts = NOW - 30 * ONE_DAY;
      expect(getResourceTimeBucket(ts, NOW)).toBe('earlier');
    });

    it('未来时间应归入 today', () => {
      const ts = NOW + 3600000;
      expect(getResourceTimeBucket(ts, NOW)).toBe('today');
    });
  });

  describe('composeResourceListGroupResolvers', () => {
    it('应返回第一个非 null 的 resolver 结果', () => {
      const r1 = () => null;
      const r2 = (_item: TestItem) => ({ id: 'g2', label: '组2' } as ResourceListGroup);
      const r3 = (_item: TestItem) => ({ id: 'g3', label: '组3' } as ResourceListGroup);
      const composed = composeResourceListGroupResolvers(r1, r2, r3);
      const item: TestItem = { id: 'i1', name: '项1', pinned: false, updatedAt: NOW };
      expect(composed(item)).toEqual({ id: 'g2', label: '组2' });
    });

    it('所有 resolver 都返回 null 时应返回 null', () => {
      const composed = composeResourceListGroupResolvers<TestItem>(
        () => null,
        () => null,
      );
      const item: TestItem = { id: 'i1', name: '项1', pinned: false, updatedAt: NOW };
      expect(composed(item)).toBeNull();
    });

    it('空 resolver 数组应返回 null', () => {
      const composed = composeResourceListGroupResolvers<TestItem>();
      const item: TestItem = { id: 'i1', name: '项1', pinned: false, updatedAt: NOW };
      expect(composed(item)).toBeNull();
    });
  });

  describe('createPinnedGroupResolver', () => {
    it('置顶项应返回置顶分组', () => {
      const resolver = createPinnedGroupResolver<TestItem>({
        group: { id: 'pinned', label: '置顶' },
        isPinned: (item) => item.pinned,
      });
      const item: TestItem = { id: 'i1', name: '项1', pinned: true, updatedAt: NOW };
      expect(resolver(item)).toEqual({ id: 'pinned', label: '置顶' });
    });

    it('非置顶项应返回 null', () => {
      const resolver = createPinnedGroupResolver<TestItem>({
        group: { id: 'pinned', label: '置顶' },
        isPinned: (item) => item.pinned,
      });
      const item: TestItem = { id: 'i1', name: '项1', pinned: false, updatedAt: NOW };
      expect(resolver(item)).toBeNull();
    });
  });

  describe('createTimeGroupResolver', () => {
    it('应根据时间戳映射到对应分组', () => {
      const resolver = createTimeGroupResolver<TestItem>({
        getTimestamp: (item) => item.updatedAt,
        now: NOW,
      });
      const todayItem: TestItem = { id: 'i1', name: '今天', pinned: false, updatedAt: NOW - 3600000 };
      const yesterdayItem: TestItem = { id: 'i2', name: '昨天', pinned: false, updatedAt: NOW - ONE_DAY - 3600000 };

      expect(resolver(todayItem)?.id).toBe('today');
      expect(resolver(yesterdayItem)?.id).toBe('yesterday');
    });

    it('应支持自定义标签', () => {
      const resolver = createTimeGroupResolver<TestItem>({
        getTimestamp: (item) => item.updatedAt,
        now: NOW,
        labels: { today: '今天', yesterday: '昨天', 'this-week': '本周', earlier: '更早' },
      });
      const item: TestItem = { id: 'i1', name: '项1', pinned: false, updatedAt: NOW - 3600000 };
      expect(resolver(item)?.label).toBe('今天');
    });
  });

  describe('createPinnedFirstSorter', () => {
    it('置顶项应排在非置顶项前面', () => {
      const sorter = createPinnedFirstSorter<TestItem>({ isPinned: (i) => i.pinned });
      const pinned: TestItem = { id: 'i1', name: '置顶', pinned: true, updatedAt: NOW };
      const normal: TestItem = { id: 'i2', name: '普通', pinned: false, updatedAt: NOW };
      expect(sorter(pinned, normal)).toBeLessThan(0);
      expect(sorter(normal, pinned)).toBeGreaterThan(0);
    });

    it('两个置顶项应返回 0', () => {
      const sorter = createPinnedFirstSorter<TestItem>({ isPinned: (i) => i.pinned });
      const a: TestItem = { id: 'i1', name: 'A', pinned: true, updatedAt: NOW };
      const b: TestItem = { id: 'i2', name: 'B', pinned: true, updatedAt: NOW };
      expect(sorter(a, b)).toBe(0);
    });

    it('两个非置顶项应返回 0', () => {
      const sorter = createPinnedFirstSorter<TestItem>({ isPinned: (i) => i.pinned });
      const a: TestItem = { id: 'i1', name: 'A', pinned: false, updatedAt: NOW };
      const b: TestItem = { id: 'i2', name: 'B', pinned: false, updatedAt: NOW };
      expect(sorter(a, b)).toBe(0);
    });
  });

  describe('sortByResourceGroupRank', () => {
    it('应按 rank 排序', () => {
      const items: TestItem[] = [
        { id: 'i3', name: 'C', pinned: false, updatedAt: NOW },
        { id: 'i1', name: 'A', pinned: false, updatedAt: NOW },
        { id: 'i2', name: 'B', pinned: false, updatedAt: NOW },
      ];
      const getRank = (item: TestItem) => parseInt(item.id.slice(1));
      const sorted = sortByResourceGroupRank(items, getRank);
      expect(sorted.map((i) => i.id)).toEqual(['i1', 'i2', 'i3']);
    });

    it('同 rank 时应保持原始顺序（稳定排序）', () => {
      const items: TestItem[] = [
        { id: 'i1', name: 'A', pinned: false, updatedAt: NOW },
        { id: 'i2', name: 'B', pinned: false, updatedAt: NOW },
        { id: 'i3', name: 'C', pinned: false, updatedAt: NOW },
      ];
      const sorted = sortByResourceGroupRank(items, () => 0);
      expect(sorted.map((i) => i.id)).toEqual(['i1', 'i2', 'i3']);
    });
  });

  describe('sortRankedResourceItems', () => {
    it('应按四级优先级排序（rank -> pinned -> comparator -> index）', () => {
      const items: TestItem[] = [
        { id: 'i1', name: 'C', pinned: false, updatedAt: NOW - 3000 },
        { id: 'i2', name: 'A', pinned: true, updatedAt: NOW - 1000 },
        { id: 'i3', name: 'B', pinned: false, updatedAt: NOW - 2000 },
        { id: 'i4', name: 'D', pinned: true, updatedAt: NOW - 4000 },
      ];
      const sorted = sortRankedResourceItems(items, {
        getRank: () => 0,
        isPinned: (i) => i.pinned,
        compareWithinGroup: (a, b) => a.name.localeCompare(b.name),
      });
      // info pinned 在前，组内按 name 排序：A(置顶), D(置顶), B(非置顶), C(非置顶)
      expect(sorted.map((i) => i.id)).toEqual(['i2', 'i4', 'i3', 'i1']);
    });
  });

  describe('compareResourceRecency', () => {
    it('应按 updatedAt 倒序排列（新的在前）', () => {
      const cmp = compareResourceRecency<TestItem>((i) => i.updatedAt);
      const newer: TestItem = { id: 'i1', name: '新', pinned: false, updatedAt: NOW };
      const older: TestItem = { id: 'i2', name: '旧', pinned: false, updatedAt: NOW - 1000 };
      expect(cmp(newer, older)).toBeLessThan(0);
      expect(cmp(older, newer)).toBeGreaterThan(0);
    });

    it('相同时间应返回 0', () => {
      const cmp = compareResourceRecency<TestItem>((i) => i.updatedAt);
      const a: TestItem = { id: 'i1', name: 'A', pinned: false, updatedAt: NOW };
      const b: TestItem = { id: 'i2', name: 'B', pinned: false, updatedAt: NOW };
      expect(cmp(a, b)).toBe(0);
    });
  });
});
