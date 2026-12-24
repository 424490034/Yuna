/** 会话水位线 Hook：分批展开、关注抬升不回退、折叠与搜索重置及项目隔离。 */
import { act, renderHook } from '@testing-library/react';
import type { ThreadInfo } from '../../../../../../agent-chat/src/types/threadTypes';
import {
  useSessionListWatermarks,
  type SessionWatermarkGroup,
} from '../useSessionListWatermarks';

/** 生成测试会话行。 */
function makeThreads(prefix: string, count: number): ThreadInfo[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index + 1}`,
    title: `${prefix}${index + 1}`,
    updatedAt: index,
    previewCount: 0,
  }));
}

/** Hook 测试用属性。 */
type Props = {
  groups: SessionWatermarkGroup[];
  currentId: string | null;
  attentionIds: ReadonlySet<string>;
  disabled: boolean;
};

describe('useSessionListWatermarks', () => {
  it('默认 5 条，逐批展开 5 条，全部显示后收起回到默认', () => {
    const groups = [{ key: 'g', sessions: makeThreads('s', 12) }];
    const initial: Props = { groups, currentId: null, attentionIds: new Set(), disabled: false };
    const { result, rerender } = renderHook(
      (props: Props) => useSessionListWatermarks(props),
      { initialProps: initial },
    );
    expect(result.current.visibleFor('g')).toHaveLength(5);
    expect(result.current.hiddenCountFor('g')).toBe(7);
    expect(result.current.canToggle('g')).toBe(true);

    act(() => result.current.toggle('g'));
    expect(result.current.visibleFor('g')).toHaveLength(10);
    expect(result.current.hiddenCountFor('g')).toBe(2);
    act(() => result.current.toggle('g'));
    expect(result.current.expandedFor('g')).toBe(true);
    expect(result.current.hiddenCountFor('g')).toBe(0);
    act(() => result.current.toggle('g'));
    expect(result.current.visibleFor('g')).toHaveLength(5);
    rerender(initial);
  });

  it('当前与关注会话自动露出；关注结束后已有展开量不回退', () => {
    const groups = [{ key: 'g', sessions: makeThreads('s', 8) }];
    const initial: Props = { groups, currentId: 's7', attentionIds: new Set(), disabled: false };
    const { result, rerender } = renderHook(
      (props: Props) => useSessionListWatermarks(props),
      { initialProps: initial },
    );
    expect(result.current.visibleFor('g')).toHaveLength(7);
    expect(result.current.hiddenCountFor('g')).toBe(1);

    rerender({ ...initial, currentId: null });
    expect(result.current.visibleFor('g')).toHaveLength(7);
    expect(result.current.hiddenCountFor('g')).toBe(1);

    rerender({ ...initial, currentId: null, attentionIds: new Set(['s8']) });
    expect(result.current.visibleFor('g')).toHaveLength(8);
    rerender({ ...initial, currentId: null, attentionIds: new Set() });
    expect(result.current.visibleFor('g')).toHaveLength(8);
  });

  it('折叠项目与搜索态都会清掉展开量，重新出现后回到自动基线', () => {
    const groups = [{ key: 'g', sessions: makeThreads('s', 12) }];
    const initial: Props = { groups, currentId: 's9', attentionIds: new Set(), disabled: false };
    const { result, rerender } = renderHook(
      (props: Props) => useSessionListWatermarks(props),
      { initialProps: initial },
    );
    act(() => result.current.toggle('g'));
    expect(result.current.visibleFor('g')).toHaveLength(12);

    rerender({ ...initial, groups: [{ ...groups[0]!, collapsed: true }] });
    expect(result.current.canToggle('g')).toBe(false);
    rerender({ ...initial, currentId: null });
    expect(result.current.visibleFor('g')).toHaveLength(5);

    act(() => result.current.toggle('g'));
    expect(result.current.visibleFor('g')).toHaveLength(10);
    act(() => result.current.toggle('g'));
    expect(result.current.visibleFor('g')).toHaveLength(12);
    rerender({ ...initial, currentId: null, disabled: true });
    expect(result.current.visibleFor('g')).toHaveLength(12);
    expect(result.current.canToggle('g')).toBe(false);
    rerender({ ...initial, currentId: null, disabled: false });
    expect(result.current.visibleFor('g')).toHaveLength(5);
  });

  it('多个项目各自维护展开量，互不影响', () => {
    const groups = [
      { key: 'a', sessions: makeThreads('a', 12) },
      { key: 'b', sessions: makeThreads('b', 12) },
    ];
    const initial: Props = { groups, currentId: null, attentionIds: new Set(), disabled: false };
    const { result } = renderHook(
      (props: Props) => useSessionListWatermarks(props),
      { initialProps: initial },
    );
    act(() => result.current.toggle('a'));
    expect(result.current.visibleFor('a')).toHaveLength(10);
    expect(result.current.visibleFor('b')).toHaveLength(5);
    expect(result.current.hiddenCountFor('b')).toBe(7);
  });
});
