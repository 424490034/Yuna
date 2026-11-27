/**
 * usePetPhysicsDriver.test.tsx — 物理驱动器 hook 关键链路测试。
 *
 * 经公开 API 断言：拖拽 begin→move→end 甩抛链路（快照跟手/松手回弹），
 * 贴边收起（快照 peeked + 回调）、wake 退出贴边、弹弓向上初速（快照 y 上升）。
 */
import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import { usePetPhysicsDriver, type PetPhysicsDriverOptions } from '../usePetPhysicsDriver';
import type { PetPhase } from '../usePetAnimation';

/** 构造驱动器入参 */
const makeOptions = (
  onPeek: (side: 'left' | 'right' | null) => void,
  overrides: Partial<PetPhysicsDriverOptions> = {},
): PetPhysicsDriverOptions => ({
  instance: { id: 'main', size: 100 },
  initialCenter: { x: 400, y: 500 },
  ready: true,
  suspend: false,
  getPhysics: () => ({
    gravity: 1400,
    restitution: 0.78,
    groundFriction: 2.5,
    ceilingBounce: true,
    throwPower: 1,
    petCollision: true,
    dragSpring: true,
  }),
  phaseRef: { current: 'idle' } as MutableRefObject<PetPhase>,
  onLocomotion: () => undefined,
  onPeek,
  ...overrides,
});

describe('usePetPhysicsDriver 驱动器', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('拖拽链路：move 后快照跟手位移，end 后解除拖拽（快照继续自由运动）', () => {
    const { result } = renderHook(() =>
      usePetPhysicsDriver(makeOptions(() => undefined)),
    );
    // 触发 rAF 首帧（铺放就绪门控通过，快照发布）
    act(() => {
      jest.advanceTimersByTime(50);
    });
    expect(result.current.snapshots).toHaveLength(1);

    act(() => {
      result.current.beginDrag();
      result.current.moveDrag({ x: 200, y: 200 });
      // 弹簧跟手推进若干帧
      jest.advanceTimersByTime(200);
    });
    /** 拖拽中快照（应向目标移动） */
    const draggingSnap = result.current.getSnapshot();
    expect(draggingSnap).not.toBeNull();
    expect(draggingSnap!.x).toBeLessThan(400);

    act(() => {
      result.current.endDrag();
      jest.advanceTimersByTime(50);
    });
    expect(result.current.getSnapshot()).not.toBeNull();
  });

  it('松手指针贴近左缘：快照 peeked 且贴边回调触发', () => {
    /** 贴边回调收集器 */
    const peeks: ('left' | 'right' | null)[] = [];
    const { result } = renderHook(() => usePetPhysicsDriver(makeOptions((side) => peeks.push(side))));

    act(() => {
      jest.advanceTimersByTime(50);
      result.current.beginDrag();
      result.current.moveDrag({ x: 10, y: 300 });
      result.current.endDrag();
      // 贴边态快照随下一帧发布
      jest.advanceTimersByTime(50);
    });

    expect(peeks).toEqual(['left']);
    expect(result.current.getSnapshot()?.peeked).toBe(true);
  });

  it('贴边后 wake：退出贴边（快照 peeked=false，回调 null）', () => {
    /** 贴边回调收集器 */
    const peeks: ('left' | 'right' | null)[] = [];
    const { result } = renderHook(() => usePetPhysicsDriver(makeOptions((side) => peeks.push(side))));

    act(() => {
      jest.advanceTimersByTime(50);
      result.current.beginDrag();
      result.current.moveDrag({ x: 10, y: 300 });
      result.current.endDrag();
      result.current.wake();
      jest.advanceTimersByTime(50);
    });

    expect(peeks).toEqual(['left', null]);
    expect(result.current.getSnapshot()?.peeked).toBe(false);
  });

  it('双击弹弓：静止实例获得向上初速（后续帧 y 上升）', () => {
    const { result } = renderHook(() => usePetPhysicsDriver(makeOptions(() => undefined)));

    // 推进至实例落地静止（jsdom 窗口高 768，地面 768，静止中心 y=768-50=718）
    act(() => {
      jest.advanceTimersByTime(4000);
    });
    /** 静止时中心 y（地面 - 半边长） */
    const restingY = result.current.getSnapshot()?.y ?? 0;
    expect(restingY).toBe(718);

    act(() => {
      result.current.slingshot();
    });
    // 弹弓瞬间到下一帧：向上位移
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(result.current.getSnapshot()?.y).toBeLessThan(restingY);
  });
});
