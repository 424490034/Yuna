import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Aria2TaskSpeedSample } from '../../../../../../../../../main/utils/aria2/types/monitor';
import { ActivityChart } from '../components/ActivityChart';

/** 测试环境指针事件补丁，jsdom 默认不实现 PointerEvent */
class TestPointerEvent extends MouseEvent {
  /** 指针标识 */
  readonly pointerId: number;

  /**
   * 构造指针事件
   * @param type 事件类型
   * @param init 事件初始化参数
   */
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
  }
}

beforeAll(() => {
  Object.defineProperty(window, 'PointerEvent', {
    configurable: true,
    writable: true,
    value: TestPointerEvent,
  });
});

/**
 * 创建速度采样
 * @param downloadSpeed 下载速度
 * @param uploadSpeed 上传速度
 * @param createTime 采样时间
 * @returns 采样点
 */
const createSample = (
  downloadSpeed: number,
  uploadSpeed: number,
  createTime: number,
): Aria2TaskSpeedSample => ({
  createTime,
  downloadSpeed,
  uploadSpeed,
  completedLength: 0,
  totalLength: 0,
});

/** 图表采样集合 */
const samples: Aria2TaskSpeedSample[] = [
  createSample(100, 10, 1000),
  createSample(500, 20, 2000),
  createSample(300, 40, 3000),
];

describe('ActivityChart viewport interactions', () => {
  it('滚轮缩放受上下限约束并可重置', () => {
    render(<ActivityChart samples={samples} />);
    const chart = screen.getByRole('group', { name: '活动图表视口' });

    expect(chart).toHaveStyle({ height: '220px' });
    expect(screen.getByText('100%')).toBeInTheDocument();
    for (let index = 0; index < 40; index += 1) {
      fireEvent.wheel(chart, { deltaY: -200, clientX: 500, clientY: 80 });
    }
    expect(screen.getByText('800%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '放大' })).toBeDisabled();

    for (let index = 0; index < 40; index += 1) {
      fireEvent.wheel(chart, { deltaY: 200, clientX: 500, clientY: 80 });
    }
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '缩小' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    expect(screen.getByText('150%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重置缩放' }));
    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('放大后拖拽平移，双击重置', () => {
    render(<ActivityChart samples={samples} />);
    const chart = screen.getByRole('group', { name: '活动图表视口' });
    const content = screen.getByTestId('activity-chart-viewport');
    const initialTransform = content.getAttribute('transform');

    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    expect(screen.getByText('150%')).toBeInTheDocument();
    const zoomedTransform = content.getAttribute('transform');
    expect(zoomedTransform).not.toBe(initialTransform);

    fireEvent.pointerDown(chart, {
      pointerId: 1,
      button: 0,
      clientX: 500,
      clientY: 150,
    });
    fireEvent.pointerMove(chart, {
      pointerId: 1,
      clientX: 400,
      clientY: 120,
    });
    fireEvent.pointerUp(chart, {
      pointerId: 1,
      clientX: 400,
      clientY: 120,
    });

    expect(content.getAttribute('transform')).not.toBe(zoomedTransform);

    fireEvent.doubleClick(chart);
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(content.getAttribute('transform')).toBe(initialTransform);
  });

  it('键盘支持缩放、重置与方向键平移', () => {
    render(<ActivityChart samples={samples} />);
    const chart = screen.getByRole('group', { name: '活动图表视口' });
    const content = screen.getByTestId('activity-chart-viewport');
    const initial = content.getAttribute('transform');

    fireEvent.keyDown(chart, { key: '+' });
    expect(screen.getByText('150%')).toBeInTheDocument();
    const zoomed = content.getAttribute('transform');
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(content.getAttribute('transform')).not.toBe(zoomed);

    fireEvent.keyDown(chart, { key: '0' });
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(content.getAttribute('transform')).toBe(initial);
  });

  it('空数据保留空态并禁用缩放控件', () => {
    render(<ActivityChart samples={[]} />);
    const chart = screen.getByRole('group', { name: '活动图表视口' });

    expect(screen.getByText('暂无活动采样')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '放大' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '缩小' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '重置缩放' })).toBeDisabled();

    fireEvent.wheel(chart, { deltaY: -200, clientX: 500, clientY: 80 });
    expect(screen.getByText('100%')).toBeInTheDocument();
  });
});
