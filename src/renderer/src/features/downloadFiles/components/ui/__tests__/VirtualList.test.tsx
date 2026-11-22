import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { VirtualList } from '../VirtualList';

/** 万行任务样本 */
const ITEMS = Array.from({ length: 10000 }, (_unused, index) => `row-${index}`);

/**
 * 获取滚动容器
 * @param container 渲染容器
 * @returns 滚动容器
 */
const getScroller = (container: HTMLElement): HTMLElement => {
  const scroller = container.querySelector<HTMLElement>(
    '[data-virtual-total="10000"]',
  );
  if (!scroller) {
    throw new Error('missing virtual scroller');
  }
  return scroller;
};

describe('VirtualList', () => {
  it('万行列表只挂载可视窗口内的行', () => {
    const { container } = render(
      <VirtualList
        items={ITEMS}
        rowHeight={36}
        height={360}
        headerHeight={36}
        getKey={(item) => item}
        renderRow={(item) => <div data-testid="virtual-row">{item}</div>}
      />,
    );

    expect(screen.getAllByTestId('virtual-row')).toHaveLength(20);
    expect(screen.getByText('row-0')).toBeInTheDocument();
    expect(screen.queryByText('row-5000')).not.toBeInTheDocument();
    expect(getScroller(container).getAttribute('data-virtual-total')).toBe(
      '10000',
    );
  });

  it('滚动后切换挂载窗口并保留固定行数', () => {
    const { container } = render(
      <VirtualList
        items={ITEMS}
        rowHeight={36}
        height={360}
        headerHeight={36}
        getKey={(item) => item}
        renderRow={(item) => <div data-testid="virtual-row">{item}</div>}
      />,
    );
    const scroller = getScroller(container);

    fireEvent.scroll(scroller, { target: { scrollTop: 36000 } });

    expect(scroller.getAttribute('data-virtual-start')).toBe('994');
    expect(screen.getByText('row-1000')).toBeInTheDocument();
    expect(screen.queryByText('row-0')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('virtual-row')).toHaveLength(20);
  });

  it('scrollToIndex 定位到任务行并更新滚动偏移', () => {
    const { container } = render(
      <VirtualList
        items={ITEMS}
        rowHeight={36}
        height={360}
        headerHeight={36}
        getKey={(item) => item}
        renderRow={(item) => <div data-testid="virtual-row">{item}</div>}
        scrollToIndex={500}
      />,
    );
    const scroller = getScroller(container);

    expect(scroller.scrollTop).toBe(17748);
    expect(screen.getByText('row-500')).toBeInTheDocument();
    expect(scroller.getAttribute('data-virtual-start')).toBe('487');
  });

  it('headerHeight 大于 0 时目标已完整可见不产生跳动', () => {
    const { container } = render(
      <VirtualList
        items={ITEMS}
        rowHeight={36}
        height={360}
        headerHeight={36}
        getKey={(item) => item}
        renderRow={(item) => <div data-testid="virtual-row">{item}</div>}
        scrollToIndex={3}
      />,
    );
    const scroller = getScroller(container);

    expect(scroller.scrollTop).toBe(0);
    expect(screen.getByText('row-3')).toBeInTheDocument();
  });

  it('切换到更远的焦点任务时再次定位', () => {
    const { container, rerender } = render(
      <VirtualList
        items={ITEMS}
        rowHeight={36}
        height={360}
        headerHeight={36}
        getKey={(item) => item}
        renderRow={(item) => <div data-testid="virtual-row">{item}</div>}
        scrollToIndex={500}
      />,
    );

    rerender(
      <VirtualList
        items={ITEMS}
        rowHeight={36}
        height={360}
        headerHeight={36}
        getKey={(item) => item}
        renderRow={(item) => <div data-testid="virtual-row">{item}</div>}
        scrollToIndex={600}
      />,
    );

    const scroller = getScroller(container);
    expect(scroller.scrollTop).toBe(21348);
    expect(screen.getByText('row-600')).toBeInTheDocument();
  });

  it('滚动离开再返回后保持行选择状态', () => {
    const Harness: React.FC = () => {
      const [selected, setSelected] = useState<string[]>([]);
      return (
        <VirtualList
          items={ITEMS}
          rowHeight={36}
          height={360}
          headerHeight={36}
          getKey={(item) => item}
          renderRow={(item) => (
            <label>
              <input
                type="checkbox"
                aria-label={item}
                checked={selected.includes(item)}
                onChange={() =>
                  setSelected((previous) =>
                    previous.includes(item)
                      ? previous.filter((value) => value !== item)
                      : [...previous, item],
                  )
                }
              />
              {item}
            </label>
          )}
        />
      );
    };

    const { container } = render(<Harness />);
    const scroller = getScroller(container);
    fireEvent.click(screen.getByLabelText('row-2'));

    fireEvent.scroll(scroller, { target: { scrollTop: 36000 } });
    expect(screen.queryByLabelText('row-2')).not.toBeInTheDocument();

    fireEvent.scroll(scroller, { target: { scrollTop: 0 } });
    expect(screen.getByLabelText('row-2')).toBeChecked();
  });

  it('滚动离开焦点行后任务刷新不跳回', () => {
    const { container, rerender } = render(
      <VirtualList
        items={ITEMS}
        rowHeight={36}
        height={360}
        headerHeight={36}
        getKey={(item) => item}
        renderRow={(item) => <div data-testid="virtual-row">{item}</div>}
        scrollToIndex={500}
      />,
    );
    const scroller = getScroller(container);
    fireEvent.scroll(scroller, { target: { scrollTop: 36000 } });

    rerender(
      <VirtualList
        items={[...ITEMS, 'row-new']}
        rowHeight={36}
        height={360}
        headerHeight={36}
        getKey={(item) => item}
        renderRow={(item) => <div data-testid="virtual-row">{item}</div>}
        scrollToIndex={500}
      />,
    );

    expect(scroller.scrollTop).toBe(36000);
  });

  it('空数据展示空态且不挂载行', () => {
    render(
      <VirtualList
        items={[]}
        rowHeight={36}
        height={360}
        getKey={(item: string) => item}
        renderRow={(item) => <div data-testid="virtual-row">{item}</div>}
        empty={<div>empty-state</div>}
      />,
    );

    expect(screen.getByText('empty-state')).toBeInTheDocument();
    expect(screen.queryAllByTestId('virtual-row')).toHaveLength(0);
  });

  it('少数据时全部行直接渲染', () => {
    const items = ['one', 'two', 'three', 'four'];

    render(
      <VirtualList
        items={items}
        rowHeight={36}
        height={360}
        getKey={(item) => item}
        renderRow={(item) => <div data-testid="virtual-row">{item}</div>}
      />,
    );

    expect(screen.getAllByTestId('virtual-row')).toHaveLength(4);
    expect(screen.getByText('four')).toBeInTheDocument();
  });
});
