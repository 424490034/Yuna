/**
 * @jest-environment node
 */
// info dialog 队列核心测试：click 触发弹窗后仍可应答、无弹窗超时、队列上限自动 dismiss、
// info 监听单次注册、应答失败兜底 dismiss
// info 桥接与自启模块以 mock 注入；页面替身见 helpers/dialogQueueHarness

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
import { ctx, makeDialog, makeFakePage, primeReady, type FakePage } from "./helpers/dialogQueueHarness";

/** 执行一次工具调用 */
const run = (args: Record<string, unknown>) =>
  executePlaywrightTool({ id: "t", name: "playwright", arguments: args }, ctx);

/** 重置 mock 并准备可取页面 */
function setup(): FakePage {
  ensureMock.mockReset();
  acquireMock.mockReset();
  statusMock.mockClear();
  const fake = makeFakePage();
  primeReady(fake, ensureMock, acquireMock);
  return fake;
}

describe("dialog 队列", () => {
  beforeEach(() => {
    ensureMock.mockReset();
    acquireMock.mockReset();
    statusMock.mockClear();
  });

  it("click 触发弹窗后入队，后续 dialog accept 成功", async () => {
    const fake = setup();
    const dialog = makeDialog("confirm", "确定提交？");
    fake.triggerDialogOnClick(dialog);

    const clickResult = await run({ action: "click", selector: "#submit" });
    expect(clickResult.isError).toBe(false);
    const clickPayload = JSON.parse(clickResult.content) as {
      dialogPending?: { type: string; message: string };
    };
    expect(clickPayload.dialogPending).toMatchObject({ type: "confirm", message: "确定提交？" });
    expect(dialog.accept).not.toHaveBeenCalled();
    expect(fake.listenerCount()).toBe(1);

    const dialogResult = await run({ action: "dialog", accept: true });
    expect(dialogResult.isError).toBe(false);
    const payload = JSON.parse(dialogResult.content) as Record<string, unknown>;
    expect(payload).toMatchObject({
      ok: true,
      type: "confirm",
      message: "确定提交？",
      accepted: true,
      fromQueue: true,
    });
    expect(dialog.accept).toHaveBeenCalledTimes(1);
    expect(dialog.dismiss).not.toHaveBeenCalled();

    fake.close();
  });

  it("无弹窗时 dialog 超时，监听只注册一次", async () => {
    const fake = setup();
    const result = await run({ action: "dialog", accept: true, timeout_ms: 30 });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("超时");
    expect(fake.listenerCount()).toBe(1);
    expect(fake.dialogListenerAdds()).toBe(1);
    fake.close();
  });

  it("队列上限 5 条，超出自动 dismiss 最早弹窗并记录告警", async () => {
    const fake = setup();
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    await run({ action: "press_key", key: "Tab" });

    const dialogs = Array.from({ length: 6 }, (_, i) => makeDialog("alert", `msg-${i + 1}`));
    for (const dialog of dialogs) {
      fake.emitDialog(dialog);
    }

    expect(dialogs[0].dismiss).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("队列已满"));

    for (let i = 1; i < dialogs.length; i += 1) {
      const result = await run({ action: "dialog", accept: false, timeout_ms: 100 });
      const payload = JSON.parse(result.content) as { message: string };
      expect(payload.message).toBe(`msg-${i + 1}`);
      expect(dialogs[i].dismiss).toHaveBeenCalledTimes(1);
    }

    warn.mockRestore();
    fake.close();
  });

  it("多次调用 dialog 不重复注册监听", async () => {
    const fake = setup();
    await run({ action: "dialog", accept: true, timeout_ms: 20 });
    await run({ action: "dialog", accept: false, timeout_ms: 20 });
    expect(fake.listenerCount()).toBe(1);
    expect(fake.dialogListenerAdds()).toBe(1);
    fake.close();
  });

  it("accept 失败时兜底 dismiss 并返回错误", async () => {
    const fake = setup();
    await run({ action: "press_key", key: "Tab" });
    const dialog = makeDialog("confirm", "x");
    dialog.accept.mockRejectedValueOnce(new Error("dialog already closed"));
    fake.emitDialog(dialog);

    const result = await run({ action: "dialog", accept: true });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("dialog already closed");
    expect(dialog.dismiss).toHaveBeenCalledTimes(1);
    fake.close();
  });
});
