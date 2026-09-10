/**
 * @jest-environment node
 */
// info 人形光标注入脚本测试：API 暴露、幂等安装、关键动画函数与按键 HUD 完整性

import { humanCursorInitScript } from "../humanCursor";

describe("humanCursor", () => {
  it("返回非空脚本字符串", () => {
    const script = humanCursorInitScript();
    expect(typeof script).toBe("string");
    expect(script.length).toBeGreaterThan(0);
  });

  it("脚本暴露 window.__yunaAiCursor 全局 API 并具备幂等安装守卫", () => {
    const script = humanCursorInitScript();
    expect(script).toContain("__yunaAiCursor");
    expect(script).toContain("__installed");
    // info 二次执行短路：已安装时直接 return（守卫语句先于 DOM 操作）
    const guardIdx = script.indexOf("__yunaAiCursor && window.__yunaAiCursor.__installed");
    expect(guardIdx).toBeGreaterThan(-1);
  });

  it("脚本包含光标移动/点击/说明文案/按键 HUD 等核心 API", () => {
    const script = humanCursorInitScript();
    expect(script).toContain("moveTo");
    expect(script).toContain("click");
    expect(script).toContain("label");
    expect(script).toContain("key");
    expect(script).toContain("typeIndicator");
    expect(script).toContain("getState");
  });

  it("脚本的光标缓动采用贝塞尔轨迹并支持取消（人手节奏）", () => {
    const script = humanCursorInitScript();
    expect(script).toContain("bezier");
    expect(script).toContain("easeInOutCubic");
    expect(script).toContain("cancel");
  });

  it("脚本样式类名使用 yuna-ai 前缀且不残留旧品牌标识", () => {
    const script = humanCursorInitScript();
    expect(script).toContain("yuna-ai-cursor");
    expect(script).toContain("yuna-ai-keyhud");
    expect(script).not.toContain("async-ai");
  });
});
