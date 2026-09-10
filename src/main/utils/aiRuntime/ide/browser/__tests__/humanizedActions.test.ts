/**
 * @jest-environment node
 */
// info 拟人化动作测试：点击事件序列与坐标抖动边界、滚动步长拆分、输入节奏与清空行为、按键派发
// info Playwright Page/Locator 以受控 fake 注入，仅验证调用序列与参数（不依赖真实浏览器）

import {
  humanClick,
  humanHover,
  humanPressKey,
  humanScroll,
  humanType,
} from "../humanizedActions";
import type { Locator, Page } from "playwright-core";

/** 构造受控 Locator fake（boundingBox 返回固定视口框） */
const makeLocator = (box: { x: number; y: number; width: number; height: number }): Locator =>
  ({
    waitFor: jest.fn(() => Promise.resolve()),
    scrollIntoViewIfNeeded: jest.fn(() => Promise.resolve()),
    boundingBox: jest.fn(() => Promise.resolve(box)),
  }) as unknown as Locator;

/** 构造受控 Page fake（记录鼠标/键盘调用序列） */
const makePage = (): {
  page: Page;
  mouse: { move: jest.Mock; down: jest.Mock; up: jest.Mock; wheel: jest.Mock };
  keyboard: { press: jest.Mock; type: jest.Mock };
  waitForTimeout: jest.Mock;
  evaluate: jest.Mock;
} => {
  const mouse = {
    move: jest.fn(() => Promise.resolve()),
    down: jest.fn(() => Promise.resolve()),
    up: jest.fn(() => Promise.resolve()),
    wheel: jest.fn(() => Promise.resolve()),
  };
  const keyboard = {
    press: jest.fn(() => Promise.resolve()),
    type: jest.fn(() => Promise.resolve()),
  };
  const waitForTimeout = jest.fn(() => Promise.resolve());
  const evaluate = jest.fn(() => Promise.resolve());
  const page = { mouse, keyboard, waitForTimeout, evaluate } as unknown as Page;
  return { page, mouse, keyboard, waitForTimeout, evaluate };
};

describe("humanClick", () => {
  it("按 move→down→up 序列在元素中心附近派发点击", async () => {
    const { page, mouse } = makePage();
    // info 元素框 (100,50,10,10) → 中心 (105,55)；抖动幅度 ≤ 边长 1/6（≤1.67px）
    const point = await humanClick(page, makeLocator({ x: 100, y: 50, width: 10, height: 10 }));
    expect(point.x).toBeGreaterThanOrEqual(103);
    expect(point.x).toBeLessThanOrEqual(107);
    expect(point.y).toBeGreaterThanOrEqual(53);
    expect(point.y).toBeLessThanOrEqual(57);
    expect(mouse.move).toHaveBeenCalledWith(point.x, point.y);
    expect(mouse.down).toHaveBeenCalledTimes(1);
    expect(mouse.up).toHaveBeenCalledTimes(1);
    // info 真实按下必须发生在移动之后、抬起之前
    const moveIdx = mouse.move.mock.invocationCallOrder[0];
    const downIdx = mouse.down.mock.invocationCallOrder[0];
    const upIdx = mouse.up.mock.invocationCallOrder[0];
    expect(moveIdx).toBeLessThan(downIdx);
    expect(downIdx).toBeLessThan(upIdx);
  });

  it("目标元素不可见（boundingBox 为 null）时抛出诚实错误", async () => {
    const { page } = makePage();
    const locator = {
      waitFor: jest.fn(() => Promise.resolve()),
      scrollIntoViewIfNeeded: jest.fn(() => Promise.resolve()),
      boundingBox: jest.fn(() => Promise.resolve(null)),
    } as unknown as Locator;
    await expect(humanClick(page, locator)).rejects.toThrow("目标元素不可见");
  });
});

describe("humanHover", () => {
  it("仅移动鼠标不触发按压", async () => {
    const { page, mouse } = makePage();
    const point = await humanHover(page, makeLocator({ x: 0, y: 0, width: 20, height: 20 }));
    expect(mouse.move).toHaveBeenCalledWith(point.x, point.y);
    expect(mouse.down).not.toHaveBeenCalled();
    expect(mouse.up).not.toHaveBeenCalled();
  });
});

describe("humanScroll", () => {
  it("按步长拆分滚动距离并保持方向符号", async () => {
    const { page, mouse } = makePage();
    await humanScroll(page, -360, { stepPx: 120, stepDelayMs: 0 });
    expect(mouse.wheel).toHaveBeenCalledTimes(3);
    expect(mouse.wheel).toHaveBeenNthCalledWith(1, 0, -120);
    expect(mouse.wheel).toHaveBeenNthCalledWith(2, 0, -120);
    expect(mouse.wheel).toHaveBeenNthCalledWith(3, 0, -120);
  });

  it("滚动距离不足一步时至少滚动一步", async () => {
    const { page, mouse } = makePage();
    await humanScroll(page, 10, { stepPx: 120, stepDelayMs: 0 });
    expect(mouse.wheel).toHaveBeenCalledTimes(1);
    expect(mouse.wheel).toHaveBeenCalledWith(0, 120);
  });
});

describe("humanType", () => {
  it("默认先全选删除清空再逐字符输入", async () => {
    const { page, keyboard } = makePage();
    await humanType(page, makeLocator({ x: 0, y: 0, width: 20, height: 20 }), "ab", {
      minPerCharMs: 0,
      maxPerCharMs: 0,
    });
    const selectAllKey = process.platform === "darwin" ? "Meta+A" : "Control+A";
    expect(keyboard.press).toHaveBeenCalledWith(selectAllKey);
    expect(keyboard.press).toHaveBeenCalledWith("Delete");
    expect(keyboard.type).toHaveBeenCalledWith("a", { delay: 0 });
    expect(keyboard.type).toHaveBeenCalledWith("b", { delay: 0 });
  });

  it("clearFirst=false 时跳过清空直接输入", async () => {
    const { page, keyboard } = makePage();
    await humanType(page, makeLocator({ x: 0, y: 0, width: 20, height: 20 }), "x", {
      clearFirst: false,
      minPerCharMs: 0,
      maxPerCharMs: 0,
    });
    expect(keyboard.press).not.toHaveBeenCalled();
    expect(keyboard.type).toHaveBeenCalledTimes(1);
  });
});

describe("humanPressKey", () => {
  it("派发指定按键", async () => {
    const { page, keyboard } = makePage();
    await humanPressKey(page, "Enter");
    expect(keyboard.press).toHaveBeenCalledWith("Enter");
  });
});
