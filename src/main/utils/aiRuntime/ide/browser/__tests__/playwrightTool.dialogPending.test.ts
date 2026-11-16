/**
 * @jest-environment node
 */
// info dialog 挂起测试：队列非空时所有动作快速让出、动作进行中弹窗赛跑提前返回、
// info 其它动作不吞弹窗、页面关闭清空队列并拒绝等待者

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

import { executePlaywrightTool } from "../playwrightTool";
import {
  ctx,
  makeDialog,
  makeFakePage,
  nextTick,
  primeReady,
  type FakePage,
} from "./helpers/dialogQueueHarness";

/** 执行一次工具调用 */
const run = (args: Record<string, unknown>) =>
  executePlaywrightTool({ id: "t", name: "playwright", arguments: args }, ctx);

/** 重置 mock 并准备可取页面，顺带注册 dialog 监听 */
async function setupReady(): Promise<FakePage> {
  ensureMock.mockReset();
  acquireMock.mockReset();
  statusMock.mockClear();
  const fake = makeFakePage();
  primeReady(fake, ensureMock, acquireMock);
  await run({ action: "press_key", key: "Tab" });
  return fake;
}

describe("dialog 挂起与让出", () => {
  it("队列非空时 click / fill / navigate 立即返回挂起提示且不执行动作", async () => {
    const fake = await setupReady();
    fake.emitDialog(makeDialog("confirm", "待处理"));

    const results = await Promise.all([
      run({ action: "click", selector: "#submit" }),
      run({ action: "fill", selector: "#name", text: "abc" }),
      run({ action: "navigate", url: "https://example.org/" }),
    ]);

    for (const result of results) {
      expect(result.isError).toBe(false);
      const payload = JSON.parse(result.content) as {
        dialogPending?: { pending: boolean; message: string };
      };
      expect(payload.dialogPending).toMatchObject({ pending: true, message: "待处理" });
    }
    expect(fake.mouseDown).not.toHaveBeenCalled();
    expect(fake.keyboardType).not.toHaveBeenCalled();
    expect(fake.goto).not.toHaveBeenCalled();

    fake.close();
  });

  it("动作进行中 emit dialog 时 race 提前返回挂起提示", async () => {
    const fake = await setupReady();
    fake.setEvaluateBlocked(true);

    const pending = run({ action: "evaluate", expression: "1 + 1" });
    await nextTick(20);
    fake.emitDialog(makeDialog("alert", "阻塞中"));

    const result = await pending;
    expect(result.isError).toBe(false);
    const payload = JSON.parse(result.content) as { dialogPending?: { message: string } };
    expect(payload.dialogPending?.message).toBe("阻塞中");

    fake.close();
  });

  it("队列非空时其它动作让出且不吞弹窗", async () => {
    const fake = await setupReady();
    const dialog = makeDialog("confirm", "删除？");
    fake.emitDialog(dialog);

    const pressed = await run({ action: "press_key", key: "Enter" });
    expect(pressed.isError).toBe(false);
    expect(dialog.accept).not.toHaveBeenCalled();
    expect(dialog.dismiss).not.toHaveBeenCalled();
    expect(fake.keyboardPress).toHaveBeenCalledTimes(1);

    const result = await run({ action: "dialog", accept: false });
    expect((JSON.parse(result.content) as { message: string }).message).toBe("删除？");
    expect(dialog.dismiss).toHaveBeenCalledTimes(1);
    fake.close();
  });

  it("页面关闭时移除监听并清空队列", async () => {
    const fake = await setupReady();
    const queued = makeDialog("alert", "bye");
    fake.emitDialog(queued);
    fake.close();
    expect(fake.listenerCount()).toBe(0);

    // info 队列已清空：关闭后的 dialog 动作不会消费旧弹窗，只能等超时
    const result = await run({ action: "dialog", accept: true, timeout_ms: 20 });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("超时");
    expect(queued.accept).not.toHaveBeenCalled();
  });

  it("挂起弹窗时 hover / scroll / wait_for 也立即让出且不执行动作", async () => {
    const fake = await setupReady();
    fake.emitDialog(makeDialog("confirm", "导出确认"));

    const results = await Promise.all([
      run({ action: "hover", selector: "#menu" }),
      run({ action: "scroll", delta_y: 240 }),
      run({ action: "wait_for", selector: "#done" }),
    ]);

    for (const result of results) {
      expect(result.isError).toBe(false);
      const payload = JSON.parse(result.content) as {
        dialogPending?: { pending: boolean; type: string; message: string };
      };
      expect(payload.dialogPending).toMatchObject({
        pending: true,
        type: "confirm",
        message: "导出确认",
      });
    }
    expect(fake.mouseDown).not.toHaveBeenCalled();
    expect(fake.goto).not.toHaveBeenCalled();
    fake.close();
  });

  it("页面关闭时拒绝等待中的 dialog 动作", async () => {
    const fake = await setupReady();
    const pending = run({ action: "dialog", accept: true, timeout_ms: 5_000 });
    await nextTick(20);
    fake.close();

    const result = await pending;
    expect(result.isError).toBe(true);
    expect(result.content).toContain("页面已关闭");
  });
});
