/**
 * @jest-environment node
 */
// info drag / dialog 动作测试：拖拽按下/落点顺序与异常释放、原生弹窗应答与超时清理、schema 单源回归
// info 桥接与自启模块以 mock 注入；页面用事件发射器 + 鼠标调用记录替身，不依赖真实浏览器

// info mock 窗口自启模块（避免连带加载窗口注册表与 electron-store）
const ensureMock = jest.fn();
jest.mock("../browserEnsure", () => ({
  ensureYunaBrowserWindowReady: (hostKey: string, opts?: unknown) => ensureMock(hostKey, opts),
  normalizeBrowserSeedUrl: (raw: string) => raw,
}));

// info mock CDP 桥接模块（避免加载 electron 与 playwright-core 运行时）
const acquireMock = jest.fn();
const statusMock = jest.fn(async () => ({ enabled: true, connected: false, port: null }));
jest.mock("../playwrightBridge", () => ({
  acquirePageForHost: (ref: unknown, opts?: unknown) => acquireMock(ref, opts),
  getPlaywrightStatus: () => statusMock(),
}));

import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import { executePlaywrightTool, PLAYWRIGHT_TOOL_ACTIONS } from "../playwrightTool";
import type { Page } from "playwright-core";

/** 元素定位框（视口坐标） */
type Box = { x: number; y: number; width: number; height: number };

/** Dialog 替身：记录 accept / dismiss 调用 */
type FakeDialog = { type: () => string; message: () => string; accept: jest.Mock; dismiss: jest.Mock };

/** Page 替身：鼠标调用记录 + 滚动记录 + dialog 事件发射器 */
type FakePage = {
  page: Page;
  mouse: { move: jest.Mock; down: jest.Mock; up: jest.Mock };
  scroll: jest.Mock;
  emitDialog: (dialog: FakeDialog) => void;
  listenerCount: (event: string) => number;
};

/** 构造 Page 替身（按 selector 返回固定定位框，未登记的 selector 视为不可见） */
function makeFakePage(boxes: Record<string, Box>): FakePage {
  const emitter = new EventEmitter();
  const mouse = {
    move: jest.fn(async () => undefined),
    down: jest.fn(async () => undefined),
    up: jest.fn(async () => undefined),
  };
  const scroll = jest.fn(async () => undefined);
  const page = {
    mouse,
    url: () => "https://example.com/",
    title: async () => "Example",
    evaluate: async () => undefined,
    waitForTimeout: async () => undefined,
    locator: (selector: string) => ({
      waitFor: async () => undefined,
      scrollIntoViewIfNeeded: scroll,
      boundingBox: async () => boxes[selector] ?? null,
    }),
    on: emitter.on.bind(emitter),
    once: emitter.once.bind(emitter),
    off: emitter.off.bind(emitter),
  };
  return {
    page: page as unknown as Page,
    mouse,
    scroll,
    emitDialog: (dialog: FakeDialog) => {
      emitter.emit("dialog", dialog);
    },
    listenerCount: (event: string) => emitter.listenerCount(event),
  };
}

/** 工具执行上下文（宿主 key + 工作区根） */
const ctx = { hostKey: "host-1", workspaceRoot: null };

/** 执行一次工具调用 */
const run = (args: Record<string, unknown>) =>
  executePlaywrightTool({ id: "t", name: "playwright", arguments: args }, ctx);

/** 准备好「窗口已开 + 页面可取」的 mock 前置条件 */
function primeReady(fake: FakePage): void {
  ensureMock.mockResolvedValue({ ok: true, opened: false });
  acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });
}

/** 轮询等待 dialog 监听注册完成（真实定时器） */
async function waitForListener(fake: FakePage): Promise<void> {
  const deadline = Date.now() + 1_000;
  while (fake.listenerCount("dialog") === 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  if (fake.listenerCount("dialog") === 0) {
    throw new Error("dialog listener was not registered in time");
  }
}

/** 视口坐标点 */
type Point = { x: number; y: number };

/** drag 成功载荷 */
type DragPayload = { ok: boolean; from: string; to: string; point: Point; dropPoint: Point };

/** 重置工具模块 mock 状态 */
function resetMocks(): void {
  ensureMock.mockReset();
  acquireMock.mockReset();
  statusMock.mockClear();
}

describe("drag 动作", () => {
  beforeEach(resetMocks);
  it("先悬停按下源元素，再滚动目标并分步拖到中心后抬起", async () => {
    const fake = makeFakePage({
      "#src": { x: 100, y: 100, width: 20, height: 20 },
      "#dst": { x: 300, y: 300, width: 20, height: 20 },
    });
    primeReady(fake);
    const result = await run({ action: "drag", from_selector: "#src", to_selector: "#dst" });
    expect(result.isError).toBe(false);
    const payload = JSON.parse(result.content) as DragPayload;
    expect(payload.dropPoint).toEqual({ x: 310, y: 310 });
    // info 首次 move 由拟人化悬停发出，落点 move 必须带分步插值参数
    expect(fake.mouse.move.mock.calls[0]).toEqual([payload.point.x, payload.point.y]);
    expect(fake.mouse.move.mock.calls.at(-1)).toEqual([310, 310, { steps: expect.any(Number) }]);
    const hoverIdx = fake.mouse.move.mock.invocationCallOrder[0];
    const downIdx = fake.mouse.down.mock.invocationCallOrder[0];
    // info 目标滚动必须发生在按下之后，保证起手点仍落在源元素上
    const scrollIdx = fake.scroll.mock.invocationCallOrder.at(-1) ?? -1;
    const dropIdx = fake.mouse.move.mock.invocationCallOrder.at(-1) ?? -1;
    const upIdx = fake.mouse.up.mock.invocationCallOrder[0];
    expect(hoverIdx).toBeLessThan(downIdx);
    expect(downIdx).toBeLessThan(scrollIdx);
    expect(scrollIdx).toBeLessThan(dropIdx);
    expect(dropIdx).toBeLessThan(upIdx);
  });
  it("缺少目标定位时报错且不触发鼠标动作", async () => {
    const fake = makeFakePage({ "#src": { x: 100, y: 100, width: 20, height: 20 } });
    primeReady(fake);
    const result = await run({ action: "drag", from_selector: "#src" });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("必须提供 selector");
    expect(fake.mouse.down).not.toHaveBeenCalled();
  });
  it("缺少源定位时报错", async () => {
    const fake = makeFakePage({ "#dst": { x: 300, y: 300, width: 20, height: 20 } });
    primeReady(fake);
    const result = await run({ action: "drag", to_selector: "#dst" });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("必须提供 selector");
    expect(fake.mouse.move).not.toHaveBeenCalled();
  });
  it("目标不可见时报错但仍释放按键", async () => {
    const fake = makeFakePage({ "#src": { x: 100, y: 100, width: 20, height: 20 } });
    primeReady(fake);
    const result = await run({ action: "drag", from_selector: "#src", to_selector: "#gone" });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("拖拽目标不可见");
    expect(fake.mouse.down).toHaveBeenCalledTimes(1);
    expect(fake.mouse.up).toHaveBeenCalledTimes(1);
  });
});

describe("dialog 动作", () => {
  beforeEach(resetMocks);
  it("accept=true 时调用 accept 并注入 promptText", async () => {
    const fake = makeFakePage({});
    primeReady(fake);
    const accept = jest.fn(async () => undefined);
    const dismiss = jest.fn(async () => undefined);
    const pending = run({ action: "dialog", accept: true, prompt_text: "确认提交" });
    await waitForListener(fake);
    fake.emitDialog({ type: () => "prompt", message: () => "请输入原因", accept, dismiss });
    const result = await pending;
    expect(result.isError).toBe(false);
    expect(accept).toHaveBeenCalledWith("确认提交");
    expect(dismiss).not.toHaveBeenCalled();
    expect(fake.listenerCount("dialog")).toBe(1);
  });
  it("accept=false 时调用 dismiss", async () => {
    const fake = makeFakePage({});
    primeReady(fake);
    const accept = jest.fn(async () => undefined);
    const dismiss = jest.fn(async () => undefined);
    const pending = run({ action: "dialog", accept: false });
    await waitForListener(fake);
    fake.emitDialog({ type: () => "confirm", message: () => "确定删除？", accept, dismiss });
    const result = await pending;
    expect(result.isError).toBe(false);
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(accept).not.toHaveBeenCalled();
    expect(fake.listenerCount("dialog")).toBe(1);
  });
  it("超时未捕获 dialog 时返回明确错误并移除监听", async () => {
    const fake = makeFakePage({});
    primeReady(fake);
    const result = await run({ action: "dialog", accept: true, timeout_ms: 30 });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("超时");
    expect(fake.listenerCount("dialog")).toBe(1);
  });
  it("缺少 accept 参数时报错", async () => {
    const fake = makeFakePage({});
    primeReady(fake);
    const result = await run({ action: "dialog" });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("accept is required");
  });
});

describe("chat 层 schema 单源", () => {
  it("沿用 12 个分发 action（assert 含子项）并新增 drag / dialog，chat schema 直接复用常量", () => {
    const existing = [
      "status",
      "navigate",
      "click",
      "hover",
      "fill",
      "press_key",
      "scroll",
      "wait_for",
      "evaluate",
      "snapshot",
      "screenshot",
      "assert",
    ];
    expect(PLAYWRIGHT_TOOL_ACTIONS).toEqual(expect.arrayContaining(existing));
    expect(PLAYWRIGHT_TOOL_ACTIONS).toEqual(expect.arrayContaining(["drag", "dialog"]));
    // info chat 层必须 import 同一常量并直接交给 z.enum，避免双份枚举漂移
    const source = fs.readFileSync(path.join(__dirname, "../../chat/ideChatService.ts"), "utf8");
    expect(source).toContain("PLAYWRIGHT_TOOL_ACTIONS");
    expect(source).toMatch(/action:\s*z\s*\.enum\(PLAYWRIGHT_TOOL_ACTIONS\)/);
  });
});
