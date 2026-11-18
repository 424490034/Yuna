/**
 * @jest-environment node
 */
// info 真实显示常亮实测：默认跳过，仅在显式允许的 Windows 交互式桌面运行
// info 验证断言进程真实存活、释放后退出，避免常亮残留

import { createDisplayKeeper } from '../displayKeeper';

/** 是否允许真实显示断言 */
const ACCEPT = process.env.YUAN_OMP_DISPLAY_HOLD_ACCEPT === '1';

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

const realTest = ACCEPT ? it : it.skip;

describe('显示常亮真实断言', () => {
  realTest('启动后断言进程存活，释放后进程退出', async () => {
    const keeper = createDisplayKeeper({ platform: 'win32' });
    const hold = keeper.start();
    expect(hold).not.toBeNull();
    const pid = keeper.pid();
    expect(pid).toBeGreaterThan(0);
    await delay(600);
    expect(alive(pid)).toBe(true);

    hold?.stop();
    const deadline = Date.now() + 5_000;
    while (alive(pid) && Date.now() < deadline) {
      await delay(100);
    }
    expect(alive(pid)).toBe(false);
  }, 20_000);
});
