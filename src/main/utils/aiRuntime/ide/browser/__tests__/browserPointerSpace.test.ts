/**
 * @jest-environment node
 */
// info 截图指针坐标空间测试：缩放帧推导、坐标还原、CSS 直传、视口变化拒绝与注记文案

import {
  BROWSER_SCREENSHOT_MAX_EDGE,
  BrowserPointerSpace,
  buildBrowserPointerFrame,
  describeBrowserScreenshotCoordinates,
  getBrowserPointerSpace,
  resetBrowserPointerSpace,
} from "../browserPointerSpace";

describe("buildBrowserPointerFrame", () => {
  it("视口截图缩小时给出视口在图像上的帧", () => {
    const frame = buildBrowserPointerFrame({
      area: "viewport",
      originalWidth: 2400,
      originalHeight: 1200,
      width: 2000,
      height: 1000,
    });
    expect(frame).toEqual({
      viewport: { width: 2400, height: 1200 },
      left: 0,
      top: 0,
      width: 2000,
      height: 1000,
    });
  });

  it("图像即 CSS 像素时不需要帧", () => {
    expect(
      buildBrowserPointerFrame({
        area: "viewport",
        originalWidth: 1280,
        originalHeight: 720,
        width: 1280,
        height: 720,
      }),
    ).toBeUndefined();
  });

  it("1px 取整误差不视为缩放", () => {
    expect(
      buildBrowserPointerFrame({
        area: "viewport",
        originalWidth: 1280,
        originalHeight: 720,
        width: 1279,
        height: 719,
      }),
    ).toBeUndefined();
  });

  it("全文/元素截图不产生视口帧", () => {
    const frame = buildBrowserPointerFrame({
      area: "page",
      originalWidth: 2400,
      originalHeight: 1200,
      width: 2000,
      height: 1000,
    });
    expect(frame).toBeUndefined();
  });
});

describe("BrowserPointerSpace", () => {
  it("把图像上的位置还原为视口 CSS 坐标", () => {
    const space = new BrowserPointerSpace();
    space.use({ viewport: { width: 2400, height: 1200 }, left: 0, top: 0, width: 2000, height: 1000 });
    expect(space.toViewport({ x: 700, y: 300 })).toEqual({ x: 840, y: 360 });
  });

  it("css=true 直接按视口 CSS 像素使用", () => {
    const space = new BrowserPointerSpace();
    space.use({ viewport: { width: 2400, height: 1200 }, left: 0, top: 0, width: 2000, height: 1000 });
    expect(space.toViewport({ x: 840, y: 360, css: true })).toEqual({ x: 840, y: 360 });
  });

  it("无帧时坐标原样返回（图像即 CSS 像素）", () => {
    const space = new BrowserPointerSpace();
    space.use(undefined);
    expect(space.toViewport({ x: 10, y: 20 })).toEqual({ x: 10, y: 20 });
  });

  it("视口尺寸变化后拒绝旧截图坐标", () => {
    const space = new BrowserPointerSpace();
    space.use({ viewport: { width: 2400, height: 1200 }, left: 0, top: 0, width: 2000, height: 1000 });
    space.resized({ width: 1280, height: 720 });
    expect(() => space.toViewport({ x: 700, y: 300 })).toThrow(/Take a new screenshot/);
    expect(() => space.toViewport({ x: 700, y: 300, css: true })).not.toThrow();
  });

  it("按页面对象隔离并支持重置", () => {
    const first = {};
    const second = {};
    getBrowserPointerSpace(first).use({
      viewport: { width: 2400, height: 1200 },
      left: 0,
      top: 0,
      width: 2000,
      height: 1000,
    });
    resetBrowserPointerSpace(first);
    expect(getBrowserPointerSpace(first).frame).toBeUndefined();
    expect(getBrowserPointerSpace(second).frame).toBeUndefined();
    expect(getBrowserPointerSpace(first)).not.toBe(getBrowserPointerSpace(second));
  });
});

describe("describeBrowserScreenshotCoordinates", () => {
  it("缩放视口截图给出图像坐标提示且不打印缩放系数", () => {
    const frame = {
      viewport: { width: 2400, height: 1200 },
      left: 0,
      top: 0,
      width: 2000,
      height: 1000,
    };
    const note = describeBrowserScreenshotCoordinates({
      area: "viewport",
      decodeFailed: false,
      originalWidth: 2400,
      originalHeight: 1200,
      width: 2000,
      height: 1000,
      frame,
    });
    expect(note).toContain("2400x1200");
    expect(note).toContain("click_at");
    expect(note).toContain("{css: true}");
    expect(note).not.toContain("Multiply");
    expect(note).not.toMatch(/0\.\d+x/);
  });

  it("图像即 CSS 像素时不加注记", () => {
    const note = describeBrowserScreenshotCoordinates({
      area: "viewport",
      decodeFailed: false,
      originalWidth: 1280,
      originalHeight: 720,
      width: 1280,
      height: 720,
      frame: undefined,
    });
    expect(note).toBeUndefined();
  });

  it("全文截图缩放后给出乘法映射说明", () => {
    const note = describeBrowserScreenshotCoordinates({
      area: "page",
      decodeFailed: false,
      originalWidth: 2400,
      originalHeight: 1200,
      width: 2000,
      height: 1000,
      frame: undefined,
    });
    expect(note).toContain("Multiply image coordinates by 1.20");
    expect(note).toContain("page's top-left corner");
  });

  it("解码失败时保留原图并明确坐标不可用", () => {
    const note = describeBrowserScreenshotCoordinates({
      area: "viewport",
      decodeFailed: true,
      originalWidth: null,
      originalHeight: null,
      width: 0,
      height: 0,
      frame: undefined,
    });
    expect(note).toContain("decoder failed");
    expect(note).toContain("scale to CSS pixels could not be read");
  });

  it("上限为 2000px（低于发送前 2048px 预处理上限）", () => {
    expect(BROWSER_SCREENSHOT_MAX_EDGE).toBe(2000);
    expect(BROWSER_SCREENSHOT_MAX_EDGE).toBeLessThan(2048);
  });
});
