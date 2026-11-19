/**
 * @jest-environment node
 */
// info 电脑操作真实链路实测：默认跳过，仅在显式允许的 Windows 交互式桌面运行
// info 真实执行打开应用→读窗口→截图→只读控件树→关闭应用，不注入任何输入

import { createDesktopBackend } from '../backend';
import type { DesktopWindow } from '../types';

/** 是否允许真实桌面链路 */
const ACCEPT = process.env.YUAN_OMP_COMPUTER_REAL_ACCEPT === '1';

/** 等待指定毫秒 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 判断进程是否存活 */
function alive(pid: number | undefined): boolean {
  if (!pid) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** 是否为记事本窗口 */
function isNotepad(window: DesktopWindow): boolean {
  return /notepad|记事本/i.test(`${window.processName} ${window.className} ${window.title}`);
}

/** 真实链路用例 */
const realTest = ACCEPT ? it : it.skip;

describe('电脑操作真实链路', () => {
  realTest(
    '打开应用→读窗口→截图→只读AX→关闭应用',
    async () => {
      const backend = createDesktopBackend({ platform: 'win32' });
      const capabilities = await backend.capabilities();
      const displays = await backend.listDisplays();
      expect(displays.length).toBeGreaterThan(0);

      const before = (await backend.listWindows()).filter(isNotepad).map((window) => window.id);
      const opened = await backend.openApplication({ target: 'notepad.exe' });
      expect(opened.launched).toBe(true);

      let target: DesktopWindow | undefined;
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        const windows = await backend.listWindows();
        target = windows.find((window) => isNotepad(window) && !before.includes(window.id));
        if (target) {
          break;
        }
        await delay(250);
      }
      expect(target).toBeDefined();
      const window = target!;

      const display = displays.find((item) => item.id === window.displayId) ?? displays[0]!;
      const left = Math.max(0, window.bounds.x - display.bounds.x);
      const top = Math.max(0, window.bounds.y - display.bounds.y);
      const width = Math.min(window.bounds.width, display.bounds.width - left);
      const height = Math.min(window.bounds.height, display.bounds.height - top);
      const capture =
        width > 16 && height > 16
          ? await backend.capture({
              displayId: display.id,
              region: { x: left, y: top, width, height },
            })
          : await backend.capture({ displayId: display.id });

      let axNodeCount = 0;
      let axError: string | null = null;
      try {
        const snapshot = await backend.axSnapshot({ windowId: window.id, maxNodes: 80 });
        axNodeCount = snapshot.nodes.length;
      } catch (error) {
        axError = error instanceof Error ? error.message : String(error);
      }

      // info 只关闭本次新打开的记事本窗口，避免影响用户原有窗口
      process.kill(window.processId);
      const closeDeadline = Date.now() + 5_000;
      while (alive(window.processId) && Date.now() < closeDeadline) {
        await delay(100);
      }

      const summary = {
        platform: process.platform,
        backend: capabilities.backend,
        capturePermission: capabilities.capturePermission,
        axPermission: capabilities.axPermission,
        displayCount: displays.length,
        display: display.bounds,
        opened: { command: opened.command, processId: opened.processId },
        window: {
          id: window.id,
          title: window.title,
          processName: window.processName,
          bounds: window.bounds,
        },
        capture: {
          path: capture.path,
          width: capture.width,
          height: capture.height,
          coordinateWidth: capture.coordinateWidth,
          coordinateHeight: capture.coordinateHeight,
        },
        ax: { nodeCount: axNodeCount, error: axError },
        closed: !alive(window.processId),
      };
      console.log(`[computer-real] ${JSON.stringify(summary)}`);

      expect(capture.width).toBeGreaterThan(0);
      expect(capture.height).toBeGreaterThan(0);
      expect(summary.closed).toBe(true);
    },
    60_000,
  );
});
