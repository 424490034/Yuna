/**
 * @jest-environment node
 */
// info Playwright 浏览器端到端验收：本地页面截图 → 点击 → 拖拽 → observe 坐标一致，
// info 卡死页 observe 快速失败后 navigate 恢复；桥接与自启模块 mock，页面用受控替身

const ensureMock = jest.fn();
jest.mock('../browserEnsure', () => ({
  ensureYunaBrowserWindowReady: (hostKey: string, opts?: unknown) => ensureMock(hostKey, opts),
  normalizeBrowserSeedUrl: (raw: string) => raw,
}));

const acquireMock = jest.fn();
const statusMock = jest.fn(async () => ({ enabled: true, connected: true, port: 9222 }));
jest.mock('../playwrightBridge', () => ({
  acquirePageForHost: (ref: unknown, opts?: unknown) => acquireMock(ref, opts),
  getPlaywrightStatus: () => statusMock(),
}));

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import sharp from 'sharp';
import type { Page } from 'playwright-core';
import { executePlaywrightTool } from '../playwrightTool';

/** 工作区根（截图落盘用） */
const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-e2e-'));

/** 工具上下文 */
const ctx = { hostKey: 'host-e2e', workspaceRoot };

/** 截图返回字节（beforeAll 生成真实 PNG） */
let screenshotPng: Buffer;

/** 可控页面替身 */
interface FakePage {
  /** Playwright Page 替身 */
  page: Page;
  /** 鼠标调用记录 */
  mouse: { move: jest.Mock; down: jest.Mock; up: jest.Mock; wheel: jest.Mock };
  /** 设置 observe 读取是否挂起 */
  setHangObserve(value: boolean): void;
  /** 设置独立探针是否挂起 */
  setHangProbe(value: boolean): void;
}

/** 永不结算的 promise */
function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

/** 构造可控页面替身 */
function makeFakePage(): FakePage {
  let hangObserve = false;
  let hangProbe = false;
  const mouse = {
    move: jest.fn(async () => undefined),
    down: jest.fn(async () => undefined),
    up: jest.fn(async () => undefined),
    wheel: jest.fn(async () => undefined),
  };
  const page: Record<string, unknown> = {
    mouse,
    url: () => 'http://127.0.0.1:3010/',
    title: async () => 'Local Page',
    goto: jest.fn(async () => ({ status: () => 200 })),
    reload: jest.fn(async () => ({ status: () => 200 })),
    evaluate: async () => (hangProbe ? await never<unknown>() : true),
    waitForTimeout: async () => undefined,
    viewportSize: () => ({ width: 2400, height: 1200 }),
    screenshot: jest.fn(async () => screenshotPng),
    context: () => ({
      newCDPSession: async () => {
        if (hangObserve) {
          return await never<unknown>();
        }
        return {
          send: async () => ({
            nodes: [
              {
                nodeId: '1',
                role: { value: 'RootWebArea' },
                name: { value: 'Local Page' },
                childIds: ['2'],
              },
              { nodeId: '2', role: { value: 'heading' }, name: { value: 'Hello' } },
            ],
          }),
          detach: async () => undefined,
        };
      },
    }),
    on: () => page,
    once: () => page,
    off: () => page,
  };
  return {
    page: page as unknown as Page,
    mouse,
    setHangObserve: (value) => {
      hangObserve = value;
    },
    setHangProbe: (value) => {
      hangProbe = value;
    },
  };
}

/** 执行一次工具调用 */
function run(args: Record<string, unknown>) {
  return executePlaywrightTool({ id: 'e', name: 'playwright', arguments: args }, ctx);
}

/** 解析成功结果载荷 */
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
});

describe('Playwright 浏览器端到端验收', () => {
  it('本地页面：截图、点击、拖拽与 observe 坐标一致', async () => {
    const fake = makeFakePage();
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });

    const shot = await run({ action: 'screenshot', file_path: 'local.png' });
    expect(shot.isError).toBe(false);
    const shotBody = payload(shot);
    expect(shotBody.width).toBe(2000);
    expect(shotBody.height).toBe(1000);
    expect(shotBody.viewport).toEqual({ width: 2400, height: 1200 });

    const click = await run({ action: 'click_at', x: 700, y: 300 });
    expect(click.isError).toBe(false);
    expect(payload(click).viewportPoint).toEqual({ x: 840, y: 360 });
    expect(fake.mouse.move).toHaveBeenLastCalledWith(840, 360);

    fake.mouse.down.mockClear();
    fake.mouse.up.mockClear();
    const drag = await run({
      action: 'drag',
      from_x: 200,
      from_y: 100,
      to_x: 1600,
      to_y: 800,
    });
    expect(drag.isError).toBe(false);
    expect(payload(drag)).toMatchObject({
      point: { x: 240, y: 120 },
      dropPoint: { x: 1920, y: 960 },
    });
    expect(fake.mouse.down).toHaveBeenCalledTimes(1);
    expect(fake.mouse.up).toHaveBeenCalledTimes(1);

    const observe = await run({ action: 'snapshot' });
    expect(observe.isError).toBe(false);
    const observeBody = payload(observe);
    expect(observeBody.title).toBe('Local Page');
    expect(String(observeBody.tree)).toContain('heading "Hello"');
  });

  it('卡死页：observe 快速失败，navigate 恢复后可继续读取', async () => {
    const fake = makeFakePage();
    fake.setHangObserve(true);
    fake.setHangProbe(true);
    acquireMock.mockResolvedValue({ page: fake.page, context: {}, webContentsId: 1 });

    const started = Date.now();
    const stuck = await run({ action: 'snapshot' });
    expect(stuck.isError).toBe(true);
    expect(stuck.content).toContain('unresponsive');
    expect(stuck.content).toContain('reload');
    expect(stuck.content).toContain('navigate');
    expect(Date.now() - started).toBeLessThan(6_000);

    fake.setHangObserve(false);
    fake.setHangProbe(false);
    const navigated = await run({ action: 'navigate', url: 'http://127.0.0.1:3010/' });
    expect(navigated.isError).toBe(false);

    const recovered = await run({ action: 'snapshot' });
    expect(recovered.isError).toBe(false);
    expect(String(payload(recovered).tree)).toContain('RootWebArea');
  }, 15_000);
});
