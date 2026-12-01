/**
 * petBubbleQueue.test.tsx — PetBubble FIFO 气泡队列测试。
 * 验证：多条消息顺序展示（后写不再覆盖）、普通 3.2s/可点击 8s 出队、
 * 同文案不重复入队、workOutput 打字机 override 优先显示且不入队、字号缩放公式。
 */
import { act, render } from '@testing-library/react';

// info animations 模块含 import.meta.glob（ts-jest CJS 环境不支持），stub 隔离（贴纸取图链路依赖）
jest.mock('../consts/animations', () => ({
  getAnimationUrl: jest.fn(() => ''),
  shouldMirror: jest.fn(() => false),
}));

import { PetBubble, bubbleFontSize } from '../PetBubble';
import { syncPetPacks } from '../hooks/packRegistry';
import { DEFAULT_ANIMATIONS } from '../consts/animationConfig';

/** 组装默认入参（clickable 由 onClick 决定） */
const baseProps = { font: 13, petSize: 260, placement: 'top' as const };

describe('PetBubble FIFO 队列', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('两条消息顺序显示：第二条入队不打断第一条，普通 3.2s 出队后展示第二条', () => {
    const view = render(<PetBubble message="第一条" {...baseProps} />);
    expect(view.getByText('第一条')).toBeTruthy();

    view.rerender(<PetBubble message="第二条" {...baseProps} />);
    // 队列语义：第一条仍占据展示，第二条排队
    expect(view.getByText('第一条')).toBeTruthy();
    expect(view.queryByText('第二条')).toBeNull();

    act(() => {
      jest.advanceTimersByTime(3200);
    });
    expect(view.queryByText('第一条')).toBeNull();
    expect(view.getByText('第二条')).toBeTruthy();

    act(() => {
      jest.advanceTimersByTime(3200);
    });
    expect(view.queryByText('第二条')).toBeNull();
  });

  it('可点击气泡驻留 8s 后才出队', () => {
    const view = render(<PetBubble message="可点击" onClick={() => undefined} {...baseProps} />);
    expect(view.getByText('可点击')).toBeTruthy();
    act(() => {
      jest.advanceTimersByTime(7999);
    });
    expect(view.getByText('可点击')).toBeTruthy();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(view.queryByText('可点击')).toBeNull();
  });

  it('同一文案重复写入不重复入队', () => {
    const view = render(<PetBubble message="重复" {...baseProps} />);
    view.rerender(<PetBubble message="重复" {...baseProps} />);
    view.rerender(<PetBubble message="重复" {...baseProps} />);
    // 3.2s 后出队即完全隐藏（无第二条排队）
    act(() => {
      jest.advanceTimersByTime(3200);
    });
    expect(view.queryByText('重复')).toBeNull();
  });

  it('队列清空后同文案经空串过渡再次写入可重新入队（去重引用重置）', () => {
    const view = render(<PetBubble message="老文案" {...baseProps} />);
    act(() => {
      jest.advanceTimersByTime(3200);
    });
    expect(view.queryByText('老文案')).toBeNull();
    // 上游队列过渡：文案清空（去重引用重置）→ 同文案再次写入应放行重新展示
    act(() => {
      view.rerender(<PetBubble message="" {...baseProps} />);
    });
    act(() => {
      view.rerender(<PetBubble message="老文案" {...baseProps} />);
    });
    expect(view.getByText('老文案')).toBeTruthy();
  });

  it('出队后 props 仍停留旧文案不会自动重入队', () => {
    const view = render(<PetBubble message="停留" {...baseProps} />);
    act(() => {
      jest.advanceTimersByTime(3200);
    });
    expect(view.queryByText('停留')).toBeNull();
    // 不触发 rerender（message prop 未变化），推进任意时间仍不重新显示
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(view.queryByText('停留')).toBeNull();
  });

  it('override 打字机优先显示、不入队，清空后回到队首', () => {
    const view = render(<PetBubble message="排队话" override="" {...baseProps} />);
    expect(view.getByText('排队话')).toBeTruthy();

    view.rerender(<PetBubble message="排队话" override="打字中…" {...baseProps} />);
    expect(view.getByText('打字中…')).toBeTruthy();

    // 打字机期间新消息入队但不抢占 override
    view.rerender(<PetBubble message="排队话2" override="打字中…" {...baseProps} />);
    expect(view.getByText('打字中…')).toBeTruthy();

    // 队首驻留 3.2s 出队，override 清空后显示下一条
    act(() => {
      jest.advanceTimersByTime(3200);
    });
    view.rerender(<PetBubble message="排队话2" override="" {...baseProps} />);
    expect(view.getByText('排队话2')).toBeTruthy();
  });
});

describe('bubbleFontSize 字号缩放', () => {
  it('基准 font×size/462：13×462 得 13px', () => {
    expect(bubbleFontSize(13, 462)).toBe(13);
  });

  it('小尺寸按公式缩小并保底 10px（13×260≈7.3 → 10）', () => {
    expect(bubbleFontSize(13, 260)).toBe(10);
  });

  it('大字号大尺寸按公式放大（20×400/462≈17）', () => {
    expect(bubbleFontSize(20, 400)).toBe(17);
  });
});

describe('PetBubble 配图渲染', () => {
  afterEach(() => {
    syncPetPacks(undefined);
  });

  it('包内收录的贴纸渲染为图片并剥离文字标记', () => {
    jest.useFakeTimers();
    syncPetPacks([
      {
        root: 'sister',
        animUrlBase: '/pet-asset/sister',
        config: { ...DEFAULT_ANIMATIONS, memes: { 开心: '开心时发' } },
      },
    ]);
    const view = render(<PetBubble message={'嘿嘿\n（配图：开心）'} packRoot="sister" {...baseProps} />);
    /** 贴纸图片元素 */
    const image = view.getByAltText('开心') as HTMLImageElement;
    expect(image.getAttribute('src')).toContain('/api/pet-meme/sister/');
    // info 正文与标记共存
    expect(view.getByText('嘿嘿')).toBeTruthy();
    expect(view.queryByText('（配图：开心）')).toBeNull();
    jest.useRealTimers();
  });

  it('包内未收录该贴纸时退回文字标识（不渲染空图）', () => {
    jest.useFakeTimers();
    syncPetPacks([
      {
        root: 'sister',
        animUrlBase: '/pet-asset/sister',
        config: { ...DEFAULT_ANIMATIONS, memes: { 开心: '开心时发' } },
      },
    ]);
    const view = render(<PetBubble message={'嘿嘿\n（配图：挠头）'} packRoot="sister" {...baseProps} />);
    expect(view.queryByRole('img')).toBeNull();
    expect(view.getByText('（配图：挠头）')).toBeTruthy();
    jest.useRealTimers();
  });
});
