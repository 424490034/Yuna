/**
 * petStageWatchdog.test.tsx — PetStage 播放看门狗测试
 * 验证：视频时间停滞超阈值时触发 onEnded 兜底续播（无需用户点击），
 * canplay 超时强制淡入兜底，stop/卸载后定时器清理不残留。
 */
import { act, render } from '@testing-library/react';
import { StrictMode, createRef } from 'react';
import type { PetStageController } from '../PetStage';
import { PetStage } from '../PetStage';

/** 模拟播放中的媒体元素集合（配合 paused 原型桩） */
const playingSet = new WeakSet<HTMLMediaElement>();

/** 捕获到的 video 元素（按创建顺序：videoA、videoB） */
let capturedVideos: HTMLVideoElement[] = [];

/** video 元素到 canplay 监听器的捕获表（closed shadow 不可达，经 spy 捕获） */
const canplayListeners = new Map<HTMLVideoElement, () => void>();

/** play 原型桩（保留引用供调用次数断言） */
const playStub = jest.fn(function mockPlay(this: HTMLMediaElement) {
  playingSet.add(this);
  return Promise.resolve();
});

/** pause 原型桩 */
const pauseStub = jest.fn(function mockPause(this: HTMLMediaElement) {
  playingSet.delete(this);
});

// getAnimationUrl 需要资源命中：mock animations 模块返回固定 URL
jest.mock('../consts/animations', () => ({
  getAnimationUrl: jest.fn(() => 'blob:mock-url'),
  shouldMirror: jest.fn(() => false),
}));

// jsdom 无媒体实现：stub 媒体方法与 paused 语义
beforeAll(() => {
  const prototype = window.HTMLMediaElement.prototype as unknown as Record<string, unknown>;
  prototype.play = playStub;
  prototype.pause = pauseStub;
  prototype.load = jest.fn();
  Object.defineProperty(window.HTMLMediaElement.prototype, 'paused', {
    configurable: true,
    get(this: HTMLMediaElement) {
      return !playingSet.has(this);
    },
  });
});

beforeEach(() => {
  jest.useFakeTimers();
  capturedVideos = [];
  canplayListeners.clear();
  // info 捕获组件内创建的 video 元素（closed shadow 拿不到）
  const originalCreateElement = document.createElement.bind(document);
  jest
    .spyOn(document, 'createElement')
    .mockImplementation(((tag: string) => {
      const element = originalCreateElement(tag);
      if (element.tagName === 'VIDEO') {
        capturedVideos.push(element as HTMLVideoElement);
      }
      return element;
    }) as typeof document.createElement);
  // info 捕获 canplay 监听器（reveal 回调），供测试手动触发首帧就绪
  jest
    .spyOn(HTMLVideoElement.prototype, 'addEventListener')
    .mockImplementation(
      function captureCanplay(
        this: HTMLVideoElement,
        type: string,
        listener: EventListenerOrEventListenerObject | null,
      ) {
        if (type === 'canplay' && typeof listener === 'function') {
          canplayListeners.set(this, listener as () => void);
        }
      } as typeof HTMLVideoElement.prototype.addEventListener,
    );
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.useRealTimers();
});

/** 渲染舞台并返回控制器引用与测试视图 */
const renderStage = () => {
  const ref = createRef<PetStageController>();
  const view = render(<PetStage size={64} ref={ref} />);
  return { view, controller: ref.current as PetStageController };
};

/** 取初始活跃 video（首建 videoA，双缓冲的 outgoing 侧） */
const getVideoA = (): HTMLVideoElement => capturedVideos[0];

/** 取播入 video（双缓冲的另一路 videoB，play 目标） */
const getVideoB = (): HTMLVideoElement => capturedVideos[1];

/** 手动触发指定 video 的 canplay 回调（模拟首帧就绪） */
const fireCanplay = (video: HTMLVideoElement): void => {
  const listener = canplayListeners.get(video);
  act(() => {
    listener?.();
  });
};

it('正常播放（进度前进）不误触发 onEnded', () => {
  const onEnded = jest.fn();
  const { controller } = renderStage();
  const incoming = getVideoB();
  // info 进度随模拟时钟推进（现代 fake timers 会同步 Date.now）
  Object.defineProperty(incoming, 'currentTime', {
    configurable: true,
    get: () => Date.now() / 1000,
  });
  act(() => {
    controller.play('idle', { onEnded });
  });
  fireCanplay(incoming);
  expect(incoming.style.opacity).toBe('1');
  act(() => {
    jest.advanceTimersByTime(6000);
  });
  expect(onEnded).not.toHaveBeenCalled();
  expect(incoming.onended).not.toBeNull();
});

it('播放停滞 3s 后触发 onEnded 恰一次', () => {
  const onEnded = jest.fn();
  const { controller } = renderStage();
  const incoming = getVideoB();
  // info currentTime 恒定不动（模拟卡死）
  Object.defineProperty(incoming, 'currentTime', {
    configurable: true,
    get: () => 1.5,
  });
  act(() => {
    controller.play('idle', { onEnded });
  });
  fireCanplay(incoming);
  act(() => {
    jest.advanceTimersByTime(3500);
  });
  expect(onEnded).toHaveBeenCalledTimes(1);
  expect(incoming.onended).toBeNull();
  // info 再推进不重复触发（看门狗已清理）
  act(() => {
    jest.advanceTimersByTime(3000);
  });
  expect(onEnded).toHaveBeenCalledTimes(1);
});

it('canplay 5s 未就绪回退旧画面并结束播放', () => {
  const onEnded = jest.fn();
  const { controller } = renderStage();
  const incoming = getVideoB();
  const outgoing = getVideoA();
  // info 模拟起播挂起：paused 保持 true，停滞看门狗不介入
  Object.defineProperty(incoming, 'paused', {
    configurable: true,
    get: () => true,
  });
  act(() => {
    controller.play('idle', { onEnded });
  });
  expect(incoming.style.opacity).toBe('0');
  act(() => {
    jest.advanceTimersByTime(5000);
  });
  // info 兜底触发：播入失败保持旧画面，并结束本次播放
  expect(incoming.style.opacity).toBe('0');
  expect(outgoing.style.opacity).not.toBe('0');
  expect(onEnded).toHaveBeenCalledTimes(1);
});

it('已就绪但仍暂停时重试 play 并在停滞阈值后兜底续播', () => {
  const onEnded = jest.fn();
  const { controller } = renderStage();
  const incoming = getVideoB();
  // info 模拟起播被拒：首帧已就绪（readyState=4）但 paused 恒为 true
  Object.defineProperty(incoming, 'readyState', { configurable: true, get: () => 4 });
  Object.defineProperty(incoming, 'paused', { configurable: true, get: () => true });
  Object.defineProperty(incoming, 'currentTime', { configurable: true, get: () => 0 });
  act(() => {
    controller.play('idle', { onEnded });
  });
  act(() => {
    jest.advanceTimersByTime(3500);
  });
  // info 初始 play + 看门狗周期重试至少各一次
  expect(playStub.mock.calls.length).toBeGreaterThanOrEqual(2);
  // info 重试仍失败后转交 onended 续播，避免无限卡住
  expect(onEnded).toHaveBeenCalledTimes(1);
});

it('stop 后看门狗不再触发 onEnded', () => {
  const onEnded = jest.fn();
  const { controller } = renderStage();
  const incoming = getVideoB();
  // info currentTime 恒定不动（模拟卡死）
  Object.defineProperty(incoming, 'currentTime', {
    configurable: true,
    get: () => 2,
  });
  act(() => {
    controller.play('idle', { onEnded });
  });
  fireCanplay(incoming);
  act(() => {
    controller.stop();
  });
  act(() => {
    jest.advanceTimersByTime(6000);
  });
  expect(onEnded).not.toHaveBeenCalled();
  expect(pauseStub).toHaveBeenCalled();
});

it('组件卸载后看门狗定时器被清理', () => {
  const onEnded = jest.fn();
  const { view, controller } = renderStage();
  const incoming = getVideoB();
  // info currentTime 恒定不动（模拟卡死）
  Object.defineProperty(incoming, 'currentTime', {
    configurable: true,
    get: () => 3,
  });
  act(() => {
    controller.play('idle', { onEnded });
  });
  fireCanplay(incoming);
  view.unmount();
  act(() => {
    jest.advanceTimersByTime(6000);
  });
  expect(onEnded).not.toHaveBeenCalled();
});

it('StrictMode 双挂载复用缓冲且看门狗可正常触发', () => {
  const onEnded = jest.fn();
  const ref = createRef<PetStageController>();
  // info StrictMode 会执行 setup→cleanup→setup，宿主缓冲必须复用不可重建 shadow
  render(
    <StrictMode>
      <PetStage size={64} ref={ref} />
    </StrictMode>,
  );
  const incoming = getVideoB();
  // info currentTime 恒定不动（模拟卡死）
  Object.defineProperty(incoming, 'currentTime', {
    configurable: true,
    get: () => 4,
  });
  act(() => {
    ref.current?.play('idle', { onEnded });
  });
  act(() => {
    jest.advanceTimersByTime(3500);
  });
  // info 缓冲复用成功、看门狗工作，卡死兜底触发一次
  expect(onEnded).toHaveBeenCalledTimes(1);
});
