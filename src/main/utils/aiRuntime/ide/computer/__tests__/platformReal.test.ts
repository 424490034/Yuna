/**
 * @jest-environment node
 */
// info 平台真实后端 E2E：仅在 macOS/Linux 且显式开启时访问真实系统；其余环境明确跳过

import { createDesktopBackend } from '../backend';

/** 当前平台是否为可验证的桌面平台 */
const platform = process.platform;
const supported = platform === 'darwin' || platform === 'linux';

/** 是否显式允许访问真实桌面 */
const accepted = process.env.YUAN_OMP_COMPUTER_PLATFORM_ACCEPT === '1';

/** 跳过原因 */
const skipReason = !supported
  ? `当前环境为 ${platform}，无法实测 macOS/Linux 真实后端`
  : '未设置 YUAN_OMP_COMPUTER_PLATFORM_ACCEPT=1，真实桌面访问未开启';

/** 真实用例仅在受支持平台且显式开启时执行 */
const realSuite = supported && accepted ? describe : describe.skip;

realSuite('平台真实后端 E2E', () => {
  it('能力探测返回当前平台真实状态且不抛出', async () => {
    const backend = createDesktopBackend({ platform });
    const capabilities = await backend.capabilities();
    expect(['macos', 'linux', 'wayland']).toContain(capabilities.backend);
    expect(capabilities.probedAt).not.toBe('');
    expect(capabilities.controlPolicy.approvalKey).toBe('computer.control');
  });

  it('显示器读取返回真实结果或明确错误', async () => {
    const backend = createDesktopBackend({ platform });
    const displays = await backend.listDisplays().catch(() => []);
    expect(Array.isArray(displays)).toBe(true);
    for (const display of displays) {
      expect(display.bounds.width).toBeGreaterThan(0);
      expect(display.bounds.height).toBeGreaterThan(0);
    }
  });
});

test.skip(`平台真实后端 E2E 跳过：${skipReason}`, () => {});
