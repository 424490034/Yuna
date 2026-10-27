// info dialog 队列测试共用替身：Page 事件发射器 + 鼠标/键盘/goto/evaluate 记录
import { EventEmitter } from "node:events";
import type { Page } from "playwright-core";

/** 弹窗替身：记录 accept / dismiss 调用 */
export type FakeDialog = {
  type: () => string;
  message: () => string;
  accept: jest.Mock;
  dismiss: jest.Mock;
};

/** Page 替身：可模拟点击触发弹窗、阻塞 evaluate，并统计 dialog 监听注册次数 */
export type FakePage = {
  page: Page;
  mouseDown: jest.Mock;
  mouseUp: jest.Mock;
  keyboardType: jest.Mock;
  keyboardPress: jest.Mock;
  goto: jest.Mock;
  emitDialog: (dialog: FakeDialog) => void;
  triggerDialogOnClick: (dialog: FakeDialog) => void;
  setEvaluateBlocked: (blocked: boolean) => void;
  listenerCount: () => number;
  dialogListenerAdds: () => number;
  close: () => void;
};

/** 工具执行上下文（宿主 key + 工作区根） */
export const ctx = { hostKey: "host-1", workspaceRoot: null };

/** 构造弹窗替身 */
export function makeDialog(type: string, message: string): FakeDialog {
  return {
    type: () => type,
    message: () => message,
    accept: jest.fn(async () => undefined),
    dismiss: jest.fn(async () => undefined),
  };
}

/** 构造 Page 替身（事件发射器 + 鼠标/键盘调用记录） */
export function makeFakePage(): FakePage {
  const emitter = new EventEmitter();
  let clickDialog: FakeDialog | null = null;
  let blockEvaluate = false;
  let dialogListenerAdds = 0;

  const mouse = {
    move: jest.fn(async () => undefined),
    down: jest.fn(async () => undefined),
    up: jest.fn(async () => {
      const dialog = clickDialog;
      if (dialog) {
        clickDialog = null;
        emitter.emit("dialog", dialog);
      }
    }),
  };
  const keyboard = {
    press: jest.fn(async () => undefined),
    type: jest.fn(async () => undefined),
  };
  const page: Record<string, unknown> = {
    mouse,
    keyboard,
    url: () => "https://example.com/",
    title: async () => "Example",
    goto: jest.fn(async () => ({ status: () => 200 })),
    evaluate: async () => {
      if (blockEvaluate) {
        await new Promise<never>(() => undefined);
      }
      return undefined;
    },
    waitForTimeout: async () => undefined,
    locator: () => ({
      waitFor: async () => undefined,
      scrollIntoViewIfNeeded: async () => undefined,
      boundingBox: async () => ({ x: 10, y: 10, width: 20, height: 20 }),
    }),
    on: (event: string, handler: (...args: unknown[]) => void) => {
      if (event === "dialog") {
        dialogListenerAdds += 1;
      }
      emitter.on(event, handler);
      return page;
    },
    once: (event: string, handler: (...args: unknown[]) => void) => {
      emitter.once(event, handler);
      return page;
    },
    off: (event: string, handler: (...args: unknown[]) => void) => {
      emitter.off(event, handler);
      return page;
    },
  };

  return {
    page: page as unknown as Page,
    mouseDown: mouse.down,
    mouseUp: mouse.up,
    keyboardType: keyboard.type,
    keyboardPress: keyboard.press,
    goto: page.goto as jest.Mock,
    emitDialog: (dialog: FakeDialog) => {
      emitter.emit("dialog", dialog);
    },
    triggerDialogOnClick: (dialog: FakeDialog) => {
      clickDialog = dialog;
    },
    setEvaluateBlocked: (blocked: boolean) => {
      blockEvaluate = blocked;
    },
    listenerCount: () => emitter.listenerCount("dialog"),
    dialogListenerAdds: () => dialogListenerAdds,
    close: () => {
      emitter.emit("close");
    },
  };
}

/** 准备「窗口已开 + 页面可取」的 mock 前置条件 */
export function primeReady(fake: FakePage, ensureMock: jest.Mock, acquireMock: jest.Mock): void {
  ensureMock.mockResolvedValue({ ok: true, opened: false });
  acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });
}

/** 等待若干毫秒，确保异步动作已开始执行 */
export function nextTick(ms = 10): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
