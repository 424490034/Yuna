// info useResizeDrag hook 单元测试
// info 验证拖拽生命周期、事件监听清理和边界条件
import { renderHook } from '@testing-library/react';
import { useResizeDrag } from '../useResizeDrag';

// info 模拟 document 事件相关方法
const mockAddEventListener = jest.spyOn(document, 'addEventListener');
const mockRemoveEventListener = jest.spyOn(document, 'removeEventListener');

describe('useResizeDrag', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 重置 body 样式
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  });

  it('应返回 handleMouseDown 函数', () => {
    const { result } = renderHook(() =>
      useResizeDrag({ onMove: jest.fn(), onEnd: jest.fn() }),
    );
    expect(typeof result.current.handleMouseDown).toBe('function');
  });

  describe('拖拽生命周期', () => {
    it('mousedown 应触发 onStart 回调', () => {
      const onStart = jest.fn();
      const { result } = renderHook(() =>
        useResizeDrag({ onMove: jest.fn(), onEnd: jest.fn(), onStart }),
      );

      const preventDefault = jest.fn();
      const stopPropagation = jest.fn();
      result.current.handleMouseDown({
        clientX: 100,
        preventDefault,
        stopPropagation,
      } as unknown as React.MouseEvent);

      expect(onStart).toHaveBeenCalledTimes(1);
      expect(preventDefault).toHaveBeenCalled();
      expect(stopPropagation).toHaveBeenCalled();
    });

    it('mousedown 后 mousemove 应触发 onMove 回调，传入正确的坐标', () => {
      const onMove = jest.fn();
      const { result } = renderHook(() =>
        useResizeDrag({ onMove, onEnd: jest.fn() }),
      );

      // info 启动拖拽
      result.current.handleMouseDown({
        clientX: 100,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      } as unknown as React.MouseEvent);

      // info 获取最近注册的 mousemove 监听器
      const moveCalls = mockAddEventListener.mock.calls.filter(
        ([event]) => event === 'mousemove',
      );
      expect(moveCalls.length).toBeGreaterThan(0);
      const mouseMoveHandler = moveCalls[moveCalls.length - 1][1] as (
        e: MouseEvent,
      ) => void;

      // info 模拟鼠标移动
      mouseMoveHandler({ clientX: 150, preventDefault: jest.fn() } as unknown as MouseEvent);

      expect(onMove).toHaveBeenCalledWith(150, 100);
    });

    it('mousedown 后 mouseup 应触发 onEnd 回调', () => {
      const onEnd = jest.fn();
      const { result } = renderHook(() =>
        useResizeDrag({ onMove: jest.fn(), onEnd }),
      );

      // info 启动拖拽
      result.current.handleMouseDown({
        clientX: 100,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      } as unknown as React.MouseEvent);

      // info 获取最近注册的 mouseup 监听器
      const upCalls = mockAddEventListener.mock.calls.filter(
        ([event]) => event === 'mouseup',
      );
      const mouseUpHandler = upCalls[upCalls.length - 1][1] as () => void;

      mouseUpHandler();
      expect(onEnd).toHaveBeenCalledTimes(1);
    });
  });

  describe('body 样式管理', () => {
    it('mousedown 时应设置 body cursor 为 col-resize', () => {
      const { result } = renderHook(() =>
        useResizeDrag({ onMove: jest.fn(), onEnd: jest.fn() }),
      );

      result.current.handleMouseDown({
        clientX: 100,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      } as unknown as React.MouseEvent);

      expect(document.body.style.cursor).toBe('col-resize');
      expect(document.body.style.userSelect).toBe('none');
    });

    it('mouseup 后应清除 body cursor', () => {
      const { result } = renderHook(() =>
        useResizeDrag({ onMove: jest.fn(), onEnd: jest.fn() }),
      );

      result.current.handleMouseDown({
        clientX: 100,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      } as unknown as React.MouseEvent);

      const upCalls = mockAddEventListener.mock.calls.filter(
        ([event]) => event === 'mouseup',
      );
      const mouseUpHandler = upCalls[upCalls.length - 1][1] as () => void;

      mouseUpHandler();

      expect(document.body.style.cursor).toBe('');
      expect(document.body.style.userSelect).toBe('');
    });
  });

  describe('事件监听清理', () => {
    it('mouseup 后应移除所有 document 级监听', () => {
      const { result } = renderHook(() =>
        useResizeDrag({ onMove: jest.fn(), onEnd: jest.fn() }),
      );

      result.current.handleMouseDown({
        clientX: 100,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      } as unknown as React.MouseEvent);

      const upCalls = mockAddEventListener.mock.calls.filter(
        ([event]) => event === 'mouseup',
      );
      const mouseUpHandler = upCalls[upCalls.length - 1][1] as () => void;

      mouseUpHandler();

      // info 应移除 mousemove、mouseup、mouseleave、blur、visibilitychange 监听
      const removedEvents = mockRemoveEventListener.mock.calls.map(
        ([event]) => event,
      );
      expect(removedEvents).toContain('mousemove');
      expect(removedEvents).toContain('mouseup');
      expect(removedEvents).toContain('mouseleave');
      expect(removedEvents).toContain('visibilitychange');
    });
  });

  describe('visibilitychange 处理', () => {
    it('页面隐藏时应自动结束拖拽', () => {
      const onEnd = jest.fn();
      const { result } = renderHook(() =>
        useResizeDrag({ onMove: jest.fn(), onEnd }),
      );

      result.current.handleMouseDown({
        clientX: 100,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      } as unknown as React.MouseEvent);

      // info 获取 visibilitychange 监听器
      const visCalls = mockAddEventListener.mock.calls.filter(
        ([event]) => event === 'visibilitychange',
      );
      const visHandler = visCalls[visCalls.length - 1][1] as () => void;

      // info 模拟页面隐藏
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => true,
      });
      visHandler();
      expect(onEnd).toHaveBeenCalledTimes(1);

      // info 恢复
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => false,
      });
    });
  });
});
