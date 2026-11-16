/**
 * @jest-environment node
 */
// info Playwright 坐标动作测试：截图像素上限、缩放注记、click_at/mouse_move/drag 与截图帧一致、
// info css=true 直传、视口变化拒绝旧坐标；桥接与自启模块 mock，页面用受控替身

const ensureMock = jest.fn();
jest.mock("../browserEnsure", () => ({
  ensureYunaBrowserWindowReady: (hostKey: string, opts?: unknown) => ensureMock(hostKey, opts),
  normalizeBrowserSeedUrl: (raw: string) => raw,
}));

const acquireMock = jest.fn();
const statusMock = jest.fn(async () => ({ enabled: true, connected: true, port: 9222 }));
jest.mock("../playwrightBridge", () => ({
  acquirePageForHost: (ref: unknown, opts?: unknown) => acquireMock(ref, opts),
  getPlaywrightStatus: () => statusMock(),
}));

import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import sharp from "sharp";
import type { Page } from "playwright-core";
import { executePlaywrightTool } from "../playwrightTool";

/** 工作区根（截图落盘用） */
const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pw-coord-"));

/** 工具上下文 */
const ctx = { hostKey: "host-1", workspaceRoot };

/** 页面视口尺寸（可切换以模拟尺寸变化） */
const viewport = { width: 2400, height: 1200 };

/** 截图返回字节（beforeAll 生成真实 PNG） */
let screenshotPng: Buffer;

/** Page 替身：记录截图选项与鼠标调用 */
type FakePage = {
  page: Page;
  mouse: { move: jest.Mock; down: jest.Mock; up: jest.Mock; wheel: jest.Mock };
  screenshotCalls: Array<Record<string, unknown>>;
};

/** 构造 Page 替身 */
function makeFakePage(): FakePage {
  const emitter = new EventEmitter();
  const mouse = {
    move: jest.fn(async () => undefined),
    down: jest.fn(async () => undefined),
    up: jest.fn(async () => undefined),
    wheel: jest.fn(async () => undefined),
  };
  const screenshotCalls: Array<Record<string, unknown>> = [];
  const page = {
    mouse,
    url: () => "https://example.com/",
    title: async () => "Example",
    evaluate: async () => true,
    waitForTimeout: async () => undefined,
    viewportSize: () => ({ width: viewport.width, height: viewport.height }),
    screenshot: jest.fn(async (options: Record<string, unknown>) => {
      screenshotCalls.push(options);
      return screenshotPng;
    }),
    on: emitter.on.bind(emitter),
    once: emitter.once.bind(emitter),
    off: emitter.off.bind(emitter),
  };
  return { page: page as unknown as Page, mouse, screenshotCalls };
}

/** 执行一次工具调用 */
function run(args: Record<string, unknown>) {
  return executePlaywrightTool({ id: "c", name: "playwright", arguments: args }, ctx);
}

/** 解析成功结果的 JSON 载荷 */
function payload(result: { content: string }): Record<string, unknown> {
  return JSON.parse(result.content) as Record<string, unknown>;
}

beforeAll(async () => {
  screenshotPng = await sharp({
    create: {
      width: 2400,
      height: 1200,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .png()
    .toBuffer();
});

afterAll(() => {
  fs.rmSync(workspaceRoot, { recursive: true, force: true });
});

beforeEach(() => {
  ensureMock.mockReset();
  acquireMock.mockReset();
  ensureMock.mockResolvedValue({ ok: true, opened: false });
  viewport.width = 2400;
  viewport.height = 1200;
});

describe("screenshot 尺寸与注记", () => {
  it("按 CSS 像素截图并把长边限制在 2000px", async () => {
    const fake = makeFakePage();
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });
    const result = await run({ action: "screenshot", file_path: "shot.png" });
    expect(result.isError).toBe(false);
    expect(fake.screenshotCalls[0]?.scale).toBe("css");
    const body = payload(result);
    expect(body.width).toBe(2000);
    expect(body.height).toBe(1000);
    expect(body.viewport).toEqual({ width: 2400, height: 1200 });
    expect(String(body.scaleNote)).toContain("click_at");
    expect(String(body.scaleNote)).toContain("{css: true}");
  });
});

describe("click_at 与截图坐标一致", () => {
  it("缩放截图上的位置按帧还原为视口坐标", async () => {
    const fake = makeFakePage();
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });
    await run({ action: "screenshot", file_path: "shot.png" });
    const result = await run({ action: "click_at", x: 700, y: 300 });
    expect(result.isError).toBe(false);
    expect(payload(result).viewportPoint).toEqual({ x: 840, y: 360 });
    expect(fake.mouse.move).toHaveBeenLastCalledWith(840, 360);
    expect(fake.mouse.down).toHaveBeenCalledTimes(1);
    expect(fake.mouse.up).toHaveBeenCalledTimes(1);
  });

  it("css=true 直接使用页面实测视口坐标", async () => {
    const fake = makeFakePage();
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });
    await run({ action: "screenshot", file_path: "shot.png" });
    const result = await run({ action: "click_at", x: 840, y: 360, css: true });
    expect(result.isError).toBe(false);
    expect(payload(result).viewportPoint).toEqual({ x: 840, y: 360 });
    expect(fake.mouse.move).toHaveBeenLastCalledWith(840, 360);
  });

  it("未截图时坐标按视口像素原样使用", async () => {
    const fake = makeFakePage();
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });
    const result = await run({ action: "click_at", x: 120, y: 80 });
    expect(result.isError).toBe(false);
    expect(payload(result).viewportPoint).toEqual({ x: 120, y: 80 });
  });

  it("视口尺寸变化后拒绝旧截图坐标并提示重新截图", async () => {
    const fake = makeFakePage();
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });
    await run({ action: "screenshot", file_path: "shot.png" });
    viewport.width = 1280;
    viewport.height = 720;
    const result = await run({ action: "click_at", x: 700, y: 300 });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("Take a new screenshot");
    expect(fake.mouse.down).not.toHaveBeenCalled();
  });
});

describe("mouse_move 与 drag 坐标映射", () => {
  it("mouse_move 复用同一套截图帧", async () => {
    const fake = makeFakePage();
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });
    await run({ action: "screenshot", file_path: "shot.png" });
    const result = await run({ action: "mouse_move", x: 700, y: 300, steps: 4 });
    expect(result.isError).toBe(false);
    expect(payload(result).viewportPoint).toEqual({ x: 840, y: 360 });
    expect(fake.mouse.move).toHaveBeenLastCalledWith(840, 360, { steps: 4 });
    expect(fake.mouse.down).not.toHaveBeenCalled();
  });

  it("坐标拖拽的源与终点都按截图帧还原", async () => {
    const fake = makeFakePage();
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });
    await run({ action: "screenshot", file_path: "shot.png" });
    const result = await run({
      action: "drag",
      from_x: 200,
      from_y: 100,
      to_x: 1600,
      to_y: 800,
    });
    expect(result.isError).toBe(false);
    const body = payload(result);
    expect(body.point).toEqual({ x: 240, y: 120 });
    expect(body.dropPoint).toEqual({ x: 1920, y: 960 });
    expect(fake.mouse.down).toHaveBeenCalledTimes(1);
    expect(fake.mouse.up).toHaveBeenCalledTimes(1);
  });

  it("坐标拖拽缺少终点时诚实报错", async () => {
    const fake = makeFakePage();
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });
    const result = await run({ action: "drag", from_x: 10, from_y: 10 });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("required together");
    expect(fake.mouse.down).not.toHaveBeenCalled();
  });
});
