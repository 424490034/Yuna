// info ResourceList 拖拽排序工具测试
import {
  compareResourceOrderKey,
  buildResourceListItemDropAnchor,
  buildResourceListGroupDropAnchor,
  moveResourceListStringGroupAfterDrop,
  withResourceListGroupIdPrefix,
} from '../resourceListReorder';
import type {
  ResourceListItemReorderPayload,
  ResourceListGroupReorderPayload,
  ResourceListGroup,
  ResourceListItemBase,
} from '../types';

describe('resourceListReorder', () => {
  describe('compareResourceOrderKey', () => {
    it('应按字符串比较', () => {
      expect(compareResourceOrderKey('a', 'b')).toBeLessThan(0);
      expect(compareResourceOrderKey('b', 'a')).toBeGreaterThan(0);
      expect(compareResourceOrderKey('a', 'a')).toBe(0);
    });
  });

  describe('buildResourceListItemDropAnchor', () => {
    it('overType=item + position=before 应返回 before 锚点', () => {
      const payload: ResourceListItemReorderPayload = {
        type: 'item',
        activeId: 'i1',
        overId: 'i2',
        position: 'before',
        overType: 'item',
        sourceGroupId: 'g1',
        targetGroupId: 'g1',
        sourceIndex: 0,
        targetIndex: 1,
      };
      expect(buildResourceListItemDropAnchor(payload)).toEqual({ before: 'i2' });
    });

    it('overType=item + position=after 应返回 after 锚点', () => {
      const payload: ResourceListItemReorderPayload = {
        type: 'item',
        activeId: 'i1',
        overId: 'i2',
        position: 'after',
        overType: 'item',
        sourceGroupId: 'g1',
        targetGroupId: 'g1',
        sourceIndex: 0,
        targetIndex: 1,
      };
      expect(buildResourceListItemDropAnchor(payload)).toEqual({ after: 'i2' });
    });

    it('overType=group 应返回 position:last', () => {
      const payload: ResourceListItemReorderPayload = {
        type: 'item',
        activeId: 'i1',
        overId: 'g2',
        position: 'after',
        overType: 'group',
        sourceGroupId: 'g1',
        targetGroupId: 'g2',
        sourceIndex: 0,
        targetIndex: 0,
      };
      expect(buildResourceListItemDropAnchor(payload)).toEqual({ position: 'last' });
    });
  });

  describe('buildResourceListGroupDropAnchor', () => {
    it('源在目标前面时应返回 after 锚点', () => {
      const payload: ResourceListGroupReorderPayload = {
        type: 'group',
        activeGroupId: 'g1',
        overGroupId: 'g2',
        overType: 'group',
        sourceIndex: 0,
        targetIndex: 1,
      };
      expect(buildResourceListGroupDropAnchor(payload, 'g2')).toEqual({ after: 'g2' });
    });

    it('源在目标后面时应返回 before 锚点', () => {
      const payload: ResourceListGroupReorderPayload = {
        type: 'group',
        activeGroupId: 'g2',
        overGroupId: 'g1',
        overType: 'group',
        sourceIndex: 1,
        targetIndex: 0,
      };
      expect(buildResourceListGroupDropAnchor(payload, 'g1')).toEqual({ before: 'g1' });
    });
  });

  describe('moveResourceListStringGroupAfterDrop', () => {
    it('应正确移动 item 到新位置', () => {
      const ids = ['a', 'b', 'c', 'd'];
      const payload: ResourceListItemReorderPayload = {
        type: 'item',
        activeId: 'a',
        overId: 'c',
        position: 'after',
        overType: 'item',
        sourceGroupId: 'g1',
        targetGroupId: 'g1',
        sourceIndex: 0,
        targetIndex: 2,
      };
      const result = moveResourceListStringGroupAfterDrop(ids, 'a', 'c', payload);
      expect(result).toEqual(['b', 'c', 'a', 'd']);
    });

    it('应正确移动 item 到分组末尾', () => {
      const ids = ['a', 'b', 'c'];
      const payload: ResourceListItemReorderPayload = {
        type: 'item',
        activeId: 'a',
        overId: 'g2',
        position: 'after',
        overType: 'group',
        sourceGroupId: 'g1',
        targetGroupId: 'g2',
        sourceIndex: 0,
        targetIndex: 0,
      };
      const result = moveResourceListStringGroupAfterDrop(ids, 'a', 'g2', payload);
      expect(result[result.length - 1]).toBe('a');
    });
  });

  describe('withResourceListGroupIdPrefix', () => {
    it('应给返回的 group id 加前缀', () => {
      const baseResolver = (): ResourceListGroup | null => ({
        id: 'original',
        label: '原始组',
      });
      const prefixedResolver = withResourceListGroupIdPrefix('section1', baseResolver);
      const item: ResourceListItemBase = { id: 'i1', name: '项1' };
      const result = prefixedResolver(item);
      expect(result?.id).toBe('section1:original');
      expect(result?.label).toBe('原始组');
    });

    it('原 resolver 返回 null 时应返回 null', () => {
      const baseResolver = (): ResourceListGroup | null => null;
      const prefixedResolver = withResourceListGroupIdPrefix('section1', baseResolver);
      const item: ResourceListItemBase = { id: 'i1', name: '项1' };
      expect(prefixedResolver(item)).toBeNull();
    });
  });
});
