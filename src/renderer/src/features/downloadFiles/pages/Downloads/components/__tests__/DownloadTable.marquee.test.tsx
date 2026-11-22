import React, { useCallback, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { DownloadTable } from '../DownloadTable';
import { DEFAULT_COLUMNS } from '../../utils';
import type { DownloadTaskView } from '../../types';

/** 创建样例任务 */
const createTask = (id: string, name: string): DownloadTaskView => ({
  id,
  name,
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 1000,
  completedBytes: 400,
  downloadSpeed: 100,
  uploadSpeed: 0,
  connections: 4,
  etaSeconds: 6,
  dir: 'C:/downloads',
  createdAt: Date.now(),
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: [`https://example.com/${name}`],
  isSeeding: false,
});

/** 样例任务列表 */
const TASKS = [
  createTask('task-1', 'demo-1.zip'),
  createTask('task-2', 'demo-2.zip'),
  createTask('task-3', 'demo-3.zip'),
];

/** 测试行点击回调 */
const handleRowClick = jest.fn();

/** 测试工具栏回调 */
const noop = jest.fn();

/** 框选测试容器 */
interface MarqueeHarnessProps {
  /** 初始选择 */
  initialSelected?: string[];
  /** 选择变化回调 */
  onSelectionChange?: (taskIds: string[]) => void;
}

/**
 * 承载受控选择的表格容器
 * @param props 容器属性
 * @returns 表格与选择结果
 */
const MarqueeHarness: React.FC<MarqueeHarnessProps> = ({
  initialSelected = [],
  onSelectionChange,
}: MarqueeHarnessProps) => {
  // 当前选择
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelected);

  // 同步选择状态
  const handleSelectionChange = useCallback(
    (taskIds: string[]) => {
      setSelectedIds(taskIds);
      onSelectionChange?.(taskIds);
    },
    [onSelectionChange],
  );

  return (
    <>
      <div data-testid="selected-ids">{selectedIds.join(',')}</div>
      <DownloadTable
        tasks={TASKS}
        columns={DEFAULT_COLUMNS.map((column) => ({ ...column }))}
        allColumns={DEFAULT_COLUMNS.map((column) => ({ ...column }))}
        sortColumn="createdAt"
        sortDirection="desc"
        onSort={noop}
        onResizeColumn={noop}
        onToggleColumn={noop}
        onMoveColumn={noop}
        selectedIds={selectedIds}
        focusedId={null}
        allSelected={false}
        partiallySelected={false}
        onSelectAll={noop}
        onRowClick={handleRowClick}
        onToggleRow={noop}
        onAction={noop}
        onMarqueeSelect={handleSelectionChange}
        pendingIds={[]}
        height={240}
        loading={false}
        empty={<div>暂无下载任务</div>}
      />
    </>
  );
};

/**
 * 固定滚动容器尺寸
 * @param container 渲染容器
 * @returns 滚动容器
 */
const prepareScroller = (container: HTMLElement): HTMLElement => {
  const scroller = container.querySelector<HTMLElement>(
    '[data-virtual-total="3"]',
  );
  if (!scroller) {
    throw new Error('missing downloads scroller');
  }
  jest.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    width: 600,
    height: 240,
    top: 0,
    left: 0,
    right: 600,
    bottom: 240,
    toJSON: () => ({}),
  });
  Object.defineProperty(scroller, 'clientHeight', {
    configurable: true,
    value: 240,
  });
  Object.defineProperty(scroller, 'scrollWidth', {
    configurable: true,
    value: 600,
  });
  return scroller;
};

describe('DownloadTable 框选', () => {
  it('从空白区拖动时替换选择并在松开后提交', () => {
    const onSelectionChange = jest.fn();
    const { container } = render(
      <MarqueeHarness onSelectionChange={onSelectionChange} />,
    );
    const scroller = prepareScroller(container);

    fireEvent.mouseDown(scroller, { button: 0, clientX: 20, clientY: 200 });
    fireEvent.mouseMove(document, { clientX: 200, clientY: 140 });

    expect(screen.getByTestId('selected-ids')).toHaveTextContent('task-3');
    expect(container.querySelector('[data-downloads-marquee]')).not.toBeNull();

    fireEvent.mouseUp(document, { clientX: 200, clientY: 140 });

    expect(screen.getByTestId('selected-ids')).toHaveTextContent('task-3');
    expect(container.querySelector('[data-downloads-marquee]')).toBeNull();
    expect(onSelectionChange).toHaveBeenLastCalledWith(['task-3']);
  });

  it('按住 Ctrl 拖动时在原有选择上切换命中行', () => {
    const { container } = render(
      <MarqueeHarness initialSelected={['task-1']} />,
    );
    const scroller = prepareScroller(container);

    fireEvent.mouseDown(scroller, {
      button: 0,
      ctrlKey: true,
      clientX: 20,
      clientY: 200,
    });
    fireEvent.mouseMove(document, {
      ctrlKey: true,
      clientX: 200,
      clientY: 140,
    });
    fireEvent.mouseUp(document, { clientX: 200, clientY: 140 });

    expect(screen.getByTestId('selected-ids')).toHaveTextContent(
      'task-1,task-3',
    );
  });

  it('Escape 取消框选并恢复拖动前选择', () => {
    const { container } = render(
      <MarqueeHarness initialSelected={['task-1']} />,
    );
    const scroller = prepareScroller(container);

    fireEvent.mouseDown(scroller, { button: 0, clientX: 20, clientY: 200 });
    fireEvent.mouseMove(document, { clientX: 200, clientY: 140 });
    expect(screen.getByTestId('selected-ids')).toHaveTextContent('task-3');

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.getByTestId('selected-ids')).toHaveTextContent('task-1');
    expect(container.querySelector('[data-downloads-marquee]')).toBeNull();
  });

  it('在任务行上按下不会启动框选', () => {
    const onSelectionChange = jest.fn();
    const { container } = render(
      <MarqueeHarness onSelectionChange={onSelectionChange} />,
    );
    prepareScroller(container);
    const row = container.querySelector<HTMLElement>('[data-downloads-row]');
    if (!row) {
      throw new Error('missing downloads row');
    }

    fireEvent.mouseDown(row, { button: 0, clientX: 20, clientY: 50 });
    fireEvent.mouseMove(document, { clientX: 200, clientY: 140 });
    fireEvent.mouseUp(document, { clientX: 200, clientY: 140 });

    expect(screen.getByTestId('selected-ids').textContent).toBe('');
    expect(container.querySelector('[data-downloads-marquee]')).toBeNull();
    expect(onSelectionChange).not.toHaveBeenCalled();
  });
});
