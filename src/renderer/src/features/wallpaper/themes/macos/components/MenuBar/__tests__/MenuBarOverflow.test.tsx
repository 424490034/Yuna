import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import { MenuBarOverflow } from '../MenuBarOverflow';
import { MenuBarPosition } from '../../../consts/menuBar';

// info 用轻量透传替代 antd Popover：仅在 open 时渲染 content，避免 jsdom 弹层依赖
jest.mock('../../../../../../../components/Popover', () => ({
  Popover: ({
    children,
    content,
    open,
  }: {
    children?: React.ReactNode;
    content?: React.ReactNode;
    open?: boolean;
  }) => (
    <div>
      {children}
      {open ? content : null}
    </div>
  ),
}));

/** 右侧区域左缘（用例按需调整以模拟窗口宽窄） */
let rightSectionLeft = 500;
/** 捕获 ResizeObserver 回调，用于手动触发重算 */
let resizeCallback: (() => void) | null = null;

/** ResizeObserver 测试桩（jsdom 无原生实现） */
class ResizeObserverStub {
  constructor(callback: () => void) {
    resizeCallback = callback;
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

/** 构造带默认值的 DOMRect */
function makeRect(patch: Partial<DOMRect>): DOMRect {
  return {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: 0,
    height: 0,
    toJSON: () => ({}),
    ...patch,
  } as DOMRect;
}

/** 渲染被测组件，并补齐稳定宽度基准节点 */
function renderOverflow() {
  return render(
    <div data-menu-bar-content="true" data-menu-bar-popup-container="true">
      <MenuBarOverflow menuBarPosition={MenuBarPosition.Top} popupPlacement="bottom">
        <span>A</span>
        <span>B</span>
        <span>C</span>
      </MenuBarOverflow>
      <div data-menu-bar-right-section="true" />
    </div>,
  );
}

describe('MenuBarOverflow 稳定溢出折叠', () => {
  beforeEach(() => {
    rightSectionLeft = 500;
    resizeCallback = null;
    Object.defineProperty(globalThis, 'ResizeObserver', {
      value: ResizeObserverStub,
      writable: true,
      configurable: true,
    });
    jest
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element) {
        if (this.getAttribute('data-menu-bar-right-section') === 'true') {
          return makeRect({ left: rightSectionLeft, right: rightSectionLeft });
        }
        const text = (this.textContent ?? '').trim();
        const width = text === 'A' || text === 'B' || text === 'C' ? 40 : 0;
        return makeRect({ width, right: width });
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('空间充足时全部展示且不出现溢出按钮', () => {
    renderOverflow();
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.getByText('B')).toBeInTheDocument();
    expect(screen.getByText('C')).toBeInTheDocument();
    expect(screen.queryByTitle('更多')).not.toBeInTheDocument();
  });

  it('空间不足时折叠放不下的项并显示溢出按钮', () => {
    rightSectionLeft = 100;
    renderOverflow();
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.queryByText('B')).not.toBeInTheDocument();
    expect(screen.queryByText('C')).not.toBeInTheDocument();
    expect(screen.getByTitle('更多')).toBeInTheDocument();
  });

  it('窗口变宽后基于缓存宽度恢复全部项，且不会回退振荡', () => {
    rightSectionLeft = 100;
    renderOverflow();
    expect(screen.queryByText('B')).not.toBeInTheDocument();

    rightSectionLeft = 500;
    act(() => {
      resizeCallback?.();
    });

    expect(screen.getByText('B')).toBeInTheDocument();
    expect(screen.getByText('C')).toBeInTheDocument();
    expect(screen.queryByTitle('更多')).not.toBeInTheDocument();
  });
});
