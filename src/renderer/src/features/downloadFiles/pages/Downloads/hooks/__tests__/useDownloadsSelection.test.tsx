import { act, renderHook } from '@testing-library/react';
import type React from 'react';
import type { Aria2MonitorTask } from '../../../../../../../../main/utils/aria2/types/monitor';
import { useDownloadsSelection } from '../useDownloadsSelection';
import { toTaskView } from '../../utils';

/** 创建监视任务 */
const createMonitorTask = (
  overrides: Partial<Aria2MonitorTask> = {},
): Aria2MonitorTask => ({
  gid: 'gid-1',
  name: 'demo.zip',
  status: 'active',
  totalLength: 1000,
  completedLength: 400,
  downloadSpeed: 100,
  uploadSpeed: 0,
  connections: 4,
  dir: 'C:/downloads',
  errorCode: '0',
  errorMessage: '',
  isBitTorrent: false,
  createdAt: 0,
  ...overrides,
});

/** 创建行点击事件 */
const createClickEvent = (shiftKey = false): React.MouseEvent =>
  ({ ctrlKey: false, metaKey: false, shiftKey }) as React.MouseEvent;

describe('useDownloadsSelection', () => {
  it('全选只作用于传入的可见任务', () => {
    const visibleTasks = [
      toTaskView(createMonitorTask({ gid: 'visible-1', name: 'a.zip' })),
      toTaskView(createMonitorTask({ gid: 'visible-2', name: 'b.zip' })),
    ];
    const { result } = renderHook(() => useDownloadsSelection(visibleTasks));

    act(() => result.current.selectAll());

    expect(result.current.selectedIds).toEqual(['visible-1', 'visible-2']);
  });

  it('Shift 区间只覆盖可见任务顺序', () => {
    const visibleTasks = [
      toTaskView(createMonitorTask({ gid: 'visible-1', name: 'a.zip' })),
      toTaskView(createMonitorTask({ gid: 'visible-2', name: 'b.zip' })),
      toTaskView(createMonitorTask({ gid: 'visible-3', name: 'c.zip' })),
    ];
    const { result } = renderHook(() => useDownloadsSelection(visibleTasks));

    act(() => result.current.handleRowSelect(visibleTasks[0], createClickEvent()));
    act(() =>
      result.current.handleRowSelect(visibleTasks[2], createClickEvent(true)),
    );

    expect(result.current.selectedIds).toEqual([
      'visible-1',
      'visible-2',
      'visible-3',
    ]);
  });

  it('筛选后不可见任务不会保留在选中结果中', () => {
    const allTasks = [
      toTaskView(createMonitorTask({ gid: 'visible-1', name: 'a.zip' })),
      toTaskView(createMonitorTask({ gid: 'hidden-1', name: 'b.zip' })),
    ];
    const { result, rerender } = renderHook(
      ({ tasks }) => useDownloadsSelection(tasks),
      { initialProps: { tasks: allTasks } },
    );

    act(() => result.current.selectAll());
    rerender({ tasks: [allTasks[0]] });

    expect(result.current.selectedIds).toEqual(['visible-1']);
    expect(result.current.selected).toHaveLength(1);
  });

  it('焦点任务删除后聚焦同位置的下一行并回调', () => {
    const allTasks = [
      toTaskView(createMonitorTask({ gid: 'row-1', name: 'a.zip' })),
      toTaskView(createMonitorTask({ gid: 'row-2', name: 'b.zip' })),
      toTaskView(createMonitorTask({ gid: 'row-3', name: 'c.zip' })),
    ];
    const onFocusedTaskLost = jest.fn();
    const { result, rerender } = renderHook(
      ({ tasks }) => useDownloadsSelection(tasks, { onFocusedTaskLost }),
      { initialProps: { tasks: allTasks } },
    );

    act(() => result.current.handleRowSelect(allTasks[1], createClickEvent()));
    expect(result.current.focusedId).toBe('row-2');

    rerender({ tasks: [allTasks[0], allTasks[2]] });

    expect(result.current.focusedId).toBe('row-3');
    expect(onFocusedTaskLost).toHaveBeenCalledWith('row-3');
  });

  it('删除最后一行焦点时回退到上一行', () => {
    const allTasks = [
      toTaskView(createMonitorTask({ gid: 'row-1', name: 'a.zip' })),
      toTaskView(createMonitorTask({ gid: 'row-2', name: 'b.zip' })),
    ];
    const onFocusedTaskLost = jest.fn();
    const { result, rerender } = renderHook(
      ({ tasks }) => useDownloadsSelection(tasks, { onFocusedTaskLost }),
      { initialProps: { tasks: allTasks } },
    );

    act(() => result.current.handleRowSelect(allTasks[1], createClickEvent()));
    rerender({ tasks: [allTasks[0]] });

    expect(result.current.focusedId).toBe('row-1');
    expect(onFocusedTaskLost).toHaveBeenCalledWith('row-1');
  });

  it('没有剩余任务时清空焦点并回调空值', () => {
    const tasks = [
      toTaskView(createMonitorTask({ gid: 'row-1', name: 'a.zip' })),
    ];
    const onFocusedTaskLost = jest.fn();
    const { result, rerender } = renderHook(
      ({ items }) => useDownloadsSelection(items, { onFocusedTaskLost }),
      { initialProps: { items: tasks } },
    );

    act(() => result.current.handleRowSelect(tasks[0], createClickEvent()));
    rerender({ items: [] });

    expect(result.current.focusedId).toBeNull();
    expect(onFocusedTaskLost).toHaveBeenCalledWith(null);
  });
});
