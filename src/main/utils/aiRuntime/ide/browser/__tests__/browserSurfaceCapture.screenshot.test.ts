/**
 * @jest-environment node
 */
// info 浏览器截图缩放测试：CSS 长边上限、等比缩小、坐标帧、坐标注记与解码失败回退
// info 使用 sharp 生成真实 PNG，验证的是图像处理链路而不是 mock

import sharp from "sharp";
import { prepareBrowserScreenshot } from "../browserSurfaceCapture";

/**
 * 生成纯色 PNG
 * @param width 宽
 * @param height 高
 */
async function makePng(width: number, height: number): Promise<Buffer> {
  return await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 250, g: 250, b: 250 },
    },
  })
    .png()
    .toBuffer();
}

describe("prepareBrowserScreenshot", () => {
  it("超过 2000px 的视口截图等比缩小并给出映射帧", async () => {
    const source = await makePng(2400, 1200);
    const result = await prepareBrowserScreenshot({ bytes: source, area: "viewport" });
    expect(result.decodeFailed).toBe(false);
    expect(Math.max(result.width, result.height)).toBe(2000);
    expect(result.width).toBe(2000);
    expect(result.height).toBe(1000);
    expect(result.frame).toEqual({
      viewport: { width: 2400, height: 1200 },
      left: 0,
      top: 0,
      width: 2000,
      height: 1000,
    });
    expect(result.note).toContain("click_at");
    expect(result.note).toContain("{css: true}");
    const out = await sharp(result.buffer).metadata();
    expect(out.width).toBe(2000);
    expect(out.height).toBe(1000);
  });

  it("未超限截图保持原始字节与 CSS 像素尺寸", async () => {
    const source = await makePng(1280, 720);
    const result = await prepareBrowserScreenshot({ bytes: source, area: "viewport" });
    expect(result.width).toBe(1280);
    expect(result.height).toBe(720);
    expect(result.frame).toBeUndefined();
    expect(result.note).toBeUndefined();
    expect(result.buffer).toBe(source);
  });

  it("全文截图缩放后给出页面坐标乘法说明", async () => {
    const source = await makePng(2400, 1200);
    const result = await prepareBrowserScreenshot({ bytes: source, area: "page" });
    expect(result.frame).toBeUndefined();
    expect(result.note).toContain("Multiply image coordinates by 1.20");
    expect(result.note).toContain("top-left corner");
  });

  it("支持自定义长边上限", async () => {
    const source = await makePng(1600, 800);
    const result = await prepareBrowserScreenshot({
      bytes: source,
      area: "viewport",
      maxEdge: 1000,
    });
    expect(result.width).toBe(1000);
    expect(result.height).toBe(500);
    expect(result.frame?.viewport).toEqual({ width: 1600, height: 800 });
  });

  it("无法解码时保留原始字节并明确坐标不可用", async () => {
    const source = Buffer.from("not-a-png");
    const result = await prepareBrowserScreenshot({ bytes: source, area: "viewport" });
    expect(result.decodeFailed).toBe(true);
    expect(result.buffer).toBe(source);
    expect(result.width).toBe(0);
    expect(result.height).toBe(0);
    expect(result.frame).toBeUndefined();
    expect(result.note).toContain("decoder failed");
    expect(result.note).toContain("rather than pointer coordinates");
  });

  it("输出长边不超过 2000px 且低于发送前 2048px 预处理上限", async () => {
    const source = await makePng(3000, 2400);
    const result = await prepareBrowserScreenshot({ bytes: source, area: "viewport" });
    const longEdge = Math.max(result.width, result.height);
    expect(longEdge).toBe(2000);
    expect(longEdge).toBeLessThan(2048);
  });
});
