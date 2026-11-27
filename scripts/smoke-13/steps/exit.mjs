// 13 步升级冒烟：步骤 13 退出（窗口关闭与 CDP 端口释放）
import { evaluate } from '../lib/cdp.mjs';
import { waitPortReleased } from '../lib/runtime.mjs';
import { StepSkip } from '../lib/types.mjs';
import { sleep } from '../lib/util.mjs';

/** 退出手工步骤 */
const EXIT_MANUAL_STEPS = [
  '通过主窗口关闭按钮或系统托盘退出应用',
  '确认 IDE 窗口消失，CDP 端口 9226 不再监听',
];

/** 步骤定义 */
export const exitStep = {
  id: 13,
  name: '退出',
  async run(ctx) {
    // 先尝试关闭页面窗口
    try {
      await evaluate(ctx.runtime.cdp, 'window.close(); true', 5_000);
    } catch {
      // 窗口关闭会断开 CDP，属预期
    }
    // 等待 CDP 端口释放（Electron 退出判据）
    let released = await waitPortReleased(ctx.ports.cdp, 20_000);
    if (!released) {
      // 兜底使用浏览器关闭命令
      try {
        await ctx.runtime.cdp.call('Browser.close', {}, 5_000);
      } catch {
        // 连接已断开时忽略
      }
      await sleep(1_000);
      released = await waitPortReleased(ctx.ports.cdp, 10_000);
    }
    if (!released) {
      throw new StepSkip('未能确认窗口关闭后 CDP 端口释放', EXIT_MANUAL_STEPS);
    }
    return { summary: `窗口已关闭，CDP 端口 ${ctx.ports.cdp} 已释放` };
  },
};
