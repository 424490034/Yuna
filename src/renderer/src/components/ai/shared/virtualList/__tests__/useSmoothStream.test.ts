// useSmoothStream hook 测试 — 验证流式文本平滑输出的核心算法行为
import { act, renderHook } from '@testing-library/react';

import { useSmoothStream } from '../useSmoothStream';

/**
 * hook 从 performance.now() 读取时钟（到达时间戳和帧 dt 共用同一时钟）。
 * 测试手动驱动 clock 并运行排队的 rAF 回调。
 * cancelAnimationFrame 需真正移除待执行帧（空操作 cancel 会让旧循环闭包与新循环并行运行，
 * 例如跨 streamDone 重渲染时）。
 */

/** 模拟时钟 */
let clock = 0;

/** 排队的 rAF 回调映射 */
let rafCallbacks = new Map<number, FrameRequestCallback>();

/** rAF ID 自增计数器 */
let rafId = 0;

/** 推进时钟 ms 毫秒并运行 frames 帧排队回调 */
function tick(ms = 16, frames = 1): void {
  for (let f = 0; f < frames; f++) {
    clock += ms;
    const batch = rafCallbacks;
    rafCallbacks = new Map();
    for (const cb of batch.values()) cb(0);
  }
}

/** 获取 mock 函数最后一次调用的文本参数 */
const lastText = (fn: jest.Mock): string => (fn.mock.calls.at(-1)?.[0] as string) ?? '';

/** 镜像 hook 内部的 MAX_BACKLOG 常量（未导出） */
const MAX_BACKLOG = 400;

/** performance.now 的 spy 引用，用于 afterEach 恢复 */
let perfNowSpy: jest.SpyInstance<number, []>;

/** 保存原始 rAF / cAF 以便恢复 */
let originalRAF: typeof requestAnimationFrame;
let originalCAF: typeof cancelAnimationFrame;

beforeEach(() => {
  clock = 0;
  rafCallbacks = new Map();
  rafId = 0;

  // jsdom 中 performance 属性不可写，使用 spyOn 替换 now 方法
  perfNowSpy = jest.spyOn(global.performance, 'now').mockImplementation(() => clock);

  // requestAnimationFrame / cancelAnimationFrame 可直接替换
  originalRAF = global.requestAnimationFrame;
  originalCAF = global.cancelAnimationFrame;
  (global as { requestAnimationFrame: typeof requestAnimationFrame }).requestAnimationFrame = (cb: FrameRequestCallback) => {
    rafId += 1;
    rafCallbacks.set(rafId, cb);
    return rafId;
  };
  (global as { cancelAnimationFrame: typeof cancelAnimationFrame }).cancelAnimationFrame = (id: number) => {
    rafCallbacks.delete(id);
  };
});

afterEach(() => {
  // 恢复 performance.now 原始实现
  perfNowSpy.mockRestore();

  // 恢复 requestAnimationFrame / cancelAnimationFrame
  (global as { requestAnimationFrame: typeof requestAnimationFrame }).requestAnimationFrame = originalRAF;
  (global as { cancelAnimationFrame: typeof cancelAnimationFrame }).cancelAnimationFrame = originalCAF;
});

describe('useSmoothStream', () => {
  // 突发积累可能在首帧前堆积；首帧不得一次性倾倒。
  // 无参考 dt / 速率样本时仅展示 MIN_STEP。
  it('首帧仅展示 MIN_STEP，不一次性倾倒', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, streamDone: false, minDelay: 0 }));

    act(() => result.current.addChunk('a'.repeat(100)));
    act(() => tick(16));

    expect(lastText(onUpdate).length).toBe(1);
  });

  it('渐进展示并最终显示完整文本', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, streamDone: false, minDelay: 0 }));

    act(() => result.current.addChunk('abcdefghij'));
    act(() => tick(16, 60));

    expect(onUpdate).toHaveBeenLastCalledWith('abcdefghij');
  });

  // 回归：队列在流中耗尽至 0 时循环必须保持活跃，后续 addChunk 仍能展示。
  it('队列在流中耗尽至零后仍继续展示', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, streamDone: false, minDelay: 0 }));

    act(() => result.current.addChunk('abc'));
    act(() => tick(16, 80)); // 宽裕：断言活跃性而非速度
    expect(lastText(onUpdate)).toBe('abc');

    act(() => tick(16, 5)); // 后端间隙，队列空，仍在流式中
    act(() => result.current.addChunk('def'));
    act(() => tick(16, 80));

    expect(onUpdate).toHaveBeenLastCalledWith('abcdef');
  });

  it('streamDone 且队列空时停止并展示最终文本', () => {
    const onUpdate = jest.fn();
    const { result, rerender } = renderHook(
      ({ done }: { done: boolean }) => useSmoothStream({ onUpdate, streamDone: done, minDelay: 0 }),
      { initialProps: { done: false } }
    );

    act(() => result.current.addChunk('hi'));
    act(() => tick(16, 80));
    expect(lastText(onUpdate)).toBe('hi');

    rerender({ done: true });
    act(() => tick(16));
    const callsAfterDone = onUpdate.mock.calls.length;
    act(() => tick(16, 5));
    expect(onUpdate.mock.calls.length).toBe(callsAfterDone);
    expect(onUpdate).toHaveBeenLastCalledWith('hi');
  });

  // 流式时的硬延迟上限：1000 字符积压时追赶帧将队列降至 MAX_BACKLOG(400)。
  // 帧 1 展示 MIN_STEP(1)；帧 2 追赶：999 - 400 = 599 → 已展示 600。
  it('流式时将积压限制在 MAX_BACKLOG', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, streamDone: false, minDelay: 0 }));

    act(() => result.current.addChunk('a'.repeat(1000)));
    act(() => tick(16)); // 帧 1：MIN_STEP → 1
    act(() => tick(16)); // 帧 2：追赶 → 600

    expect(lastText(onUpdate).length).toBe(600);
  });

  // streamDone 后尾部排放须快于旧的固定 5/帧：
  // 帧 1 为 MIN_STEP，之后 999 尾部展示 ceil(999*16/(2*1000))=8 (> 5)。
  it('streamDone 后以快于温和步进的速度排放大尾部', () => {
    const onUpdate = jest.fn();
    const { result, rerender } = renderHook(
      ({ done }: { done: boolean }) => useSmoothStream({ onUpdate, streamDone: done, minDelay: 0 }),
      { initialProps: { done: false } }
    );

    act(() => result.current.addChunk('a'.repeat(1000)));
    rerender({ done: true });
    act(() => tick(16)); // 帧 1：MIN_STEP → 1
    const afterFirst = lastText(onUpdate).length;
    act(() => tick(16)); // 帧 2：尾部步进
    expect(lastText(onUpdate).length - afterFirst).toBeGreaterThan(5);

    act(() => tick(16, 5000));
    expect(onUpdate).toHaveBeenLastCalledWith('a'.repeat(1000));
  });

  // 长时间后台间隙（rAF 冻结）后恢复帧不得倾倒整个队列 —
  // dt 被钳制且 MAX_BACKLOG 约束追赶量。
  it('长时间后台间隙后限制队列而非倾倒', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, streamDone: false, minDelay: 0 }));

    act(() => result.current.addChunk('a'.repeat(1000)));
    act(() => tick(16)); // 帧 1：MIN_STEP → 1
    act(() => tick(100_000)); // 标签页隐藏约 100 秒后一帧恢复

    expect(lastText(onUpdate).length).toBe(600);
    expect(lastText(onUpdate).length).toBeLessThan(1000);
  });

  it('reset 清空队列且不复活旧文本', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, streamDone: false, minDelay: 0 }));

    act(() => result.current.addChunk('hello world'));
    act(() => tick(16));
    act(() => result.current.reset('X'));
    expect(lastText(onUpdate)).toBe('X');

    act(() => tick(16, 5));
    expect(lastText(onUpdate)).toBe('X');
  });

  // 回归：启动/TTFT 等待（空闲、队列空、首 token 前）被测量为首个到达间隙并武装缓冲垫。
  // 首个突发随后被保留为缓冲而非在约 2 帧内倾倒 —
  // 这使得首个流中停顿能连续播放而非先倾倒再冻结。
  // 无启动武装时（对照组：立即到达的 chunk，无空闲可标记/测量）突发被倾倒。
  it('从启动间隙武装缓冲垫使首个突发被保留而非倾倒', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, streamDone: false, minDelay: 0 }));

    // 约 3 秒启动等待：空闲帧在首帧标记流起始时间
    act(() => tick(1000, 3));
    // 长 TTFT 后首 token → 间隙远超 ARM → 缓冲垫武装至 CAP
    act(() => result.current.addChunk('a'.repeat(200)));
    act(() => tick(16)); // 首个内容帧：仅 MIN_STEP
    act(() => tick(16, 10)); // 10 个流式帧

    const held = lastText(onUpdate).length;
    // 缓冲垫已武装 → 以接近持续速率播放，突发大部分保留（未倾倒）：
    // 正在推进但大部分仍排队等待即将到来的首个停顿
    expect(held).toBeGreaterThan(0);
    expect(held).toBeLessThan(90);
    expect(200 - held).toBeGreaterThan(100);

    // 对照组：相同突发但无启动空闲 → 无间隙可测量 → 缓冲垫保持 FLOOR →
    // 恢复力在这些帧内倾倒突发
    const onUpdate2 = jest.fn();
    const { result: r2 } = renderHook(() => useSmoothStream({ onUpdate: onUpdate2, streamDone: false, minDelay: 0 }));
    act(() => r2.current.addChunk('a'.repeat(200)));
    act(() => tick(16));
    act(() => tick(16, 10));
    const dumped = lastText(onUpdate2).length;
    expect(dumped).toBeGreaterThan(100);

    // 已武装流在相同帧数内展示远少于未武装流 —
    // 证明启动间隙构建（并保留了）缓冲垫
    expect(held * 2).toBeLessThan(dumped);
  });

  // 突发但高平均速率（密集 token 后有块间间隙）：
  // 抖动缓冲垫须在间隙期间阻止队列耗尽至空，避免微卡顿。
  // 积压在目标附近保持调节（不漂移至 0，不无限增长），且最终全部完成。
  it('保持缓冲垫使突发高均速流不欠载', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, streamDone: false, minDelay: 0 }));

    const BURST = 20;
    const FRAMES_PER_CYCLE = 8; // 突发间 128ms 间隙 → 约 156 字符/秒
    let received = 0;
    let minBacklogAfterWarmup = Infinity;
    let maxBacklogAfterWarmup = 0;

    for (let cycle = 0; cycle < 40; cycle++) {
      act(() => result.current.addChunk('a'.repeat(BURST)));
      received += BURST;
      for (let f = 0; f < FRAMES_PER_CYCLE; f++) act(() => tick(16));

      const shown = lastText(onUpdate).length;
      expect(shown).toBeLessThanOrEqual(received); // 永不展示未接收文本
      if (cycle >= 20) {
        const backlog = received - shown; // 低点：下次突发前
        minBacklogAfterWarmup = Math.min(minBacklogAfterWarmup, backlog);
        maxBacklogAfterWarmup = Math.max(maxBacklogAfterWarmup, backlog);
      }
    }

    // 缓冲垫保持：突发间队列从未清空
    expect(minBacklogAfterWarmup).toBeGreaterThan(0);
    // 在目标附近调节，不漂移向 MAX_BACKLOG 上限
    expect(maxBacklogAfterWarmup).toBeLessThan(MAX_BACKLOG);

    // 停止喂入：恢复项耗尽缓冲垫并完成
    act(() => tick(16, 300));
    expect(lastText(onUpdate)).toBe('a'.repeat(received));
  });

  // P1 回归：reset() 取消进行中的 rAF；streamDone 值未变时无东西重新调度，
  // 导致 reset 后的 addChunk 被搁置（冻结至流结束）。循环必须复活。
  it('reset() 后接 addChunk 仍继续播放', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, streamDone: false, minDelay: 0 }));

    act(() => result.current.addChunk('first'));
    act(() => tick(16, 40));
    act(() => result.current.reset(''));
    expect(lastText(onUpdate)).toBe('');

    act(() => result.current.addChunk('hello'));
    act(() => tick(16, 200));
    expect(onUpdate).toHaveBeenLastCalledWith('hello');
  });

  // P3 回归：dt 曾在 minDelay 节流之前被钳制到 MAX_FRAME_DT_MS，
  // 导致任何 minDelay > 100 时 dt < minDelay 恒为真，永不播放。
  // 在未钳制的 elapsed 上节流修复了此问题。
  it('minDelay 超过 MAX_FRAME_DT_MS 时仍能输出', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, streamDone: false, minDelay: 200 }));

    act(() => result.current.addChunk('abcde'));
    act(() => tick(250, 40)); // 250ms/帧 ≥ minDelay → 帧继续推进
    expect(onUpdate).toHaveBeenLastCalledWith('abcde');
  });

  // P2 回归：MIN_STEP 曾强制 ≥1 字符/帧（60fps 时约 60/秒），
  // 倾倒慢流后卡住。分数积分播放低于 1/帧的速率。
  it('不以 MIN_STEP 地板倾倒慢速流', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, streamDone: false, minDelay: 0 }));

    act(() => result.current.addChunk('abc'));
    act(() => tick(16, 10));
    // 旧行为：1/帧 → 'abc' 在 3 帧内全部展示。新行为：持续速率低，
    // 10 帧后仍在展示中
    const partial = lastText(onUpdate).length;
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(3);

    act(() => tick(16, 400)); // 活跃性：最终仍会完成
    expect(lastText(onUpdate)).toBe('abc');
  });

  // P4 回归：update() 假设单调前缀扩展，但调用方在完成时修剪文本。
  // 最终展示文本须等于已解析/保存的值，而非保留未修剪的空白。
  it('调和修剪后的完成文本使 UI 匹配已解析文本', () => {
    const onUpdate = jest.fn();
    const { result } = renderHook(() => useSmoothStream({ onUpdate, minDelay: 0 }));

    act(() => result.current.update('hello   ', false));
    act(() => tick(16, 60));
    act(() => result.current.update('hello', true)); // 完成时修剪
    act(() => tick(16, 60));

    expect(lastText(onUpdate)).toBe('hello');
  });
});
