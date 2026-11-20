/**
 * @jest-environment node
 */
// info 弹窗挂起测试：页面脚本被原生弹窗暂停时，其它调用立即让出而不是等到超时

import { EventEmitter } from 'node:events';
import type { Page } from 'playwright-core';

import {
  ensurePageDialogHub,
  peekQueuedDialog,
  raceActionWithDialog,
} from '../pageDialogQueue';

/** 构造只承担事件接口的 Page 替身 */
function makeEventPage(): { page: Page; emitDialog: (type: string, message: string) => void } {
  const emitter = new EventEmitter();
  const page = {
    on: (event: string, handler: (...args: unknown[]) => void) => {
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
  } as unknown as Page;
  return {
    page,
    emitDialog: (type: string, message: string) => {
      emitter.emit("dialog", {
        type: () => type,
        message: () => message,
        accept: jest.fn(async () => undefined),
        dismiss: jest.fn(async () => undefined),
      });
    },
  };
}

describe('pageDialogQueue 挂起弹窗快速让出', () => {
  it('调用前已有弹窗时立即返回弹窗信息，不等待动作', async () => {
    const { page, emitDialog } = makeEventPage();
    ensurePageDialogHub(page);
    emitDialog('confirm', '导出确认');

    const never = new Promise<never>(() => undefined);
    const result = await raceActionWithDialog(page, never);

    expect(result).toMatchObject({
      pending: true,
      type: 'confirm',
      message: '导出确认',
      queueLength: 1,
    });
    expect(peekQueuedDialog(page)).toMatchObject({ pending: true, message: '导出确认' });
  });

  it('动作执行中弹出 dialog 时提前让出并指名弹窗', async () => {
    const { page, emitDialog } = makeEventPage();
    ensurePageDialogHub(page);

    const pending = raceActionWithDialog(page, new Promise<never>(() => undefined));
    emitDialog('alert', '登录状态失效');

    await expect(pending).resolves.toMatchObject({
      pending: true,
      type: 'alert',
      message: '登录状态失效',
    });
  });

  it('无弹窗且动作完成时返回动作结果', async () => {
    const { page } = makeEventPage();
    ensurePageDialogHub(page);

    await expect(raceActionWithDialog(page, Promise.resolve('done'))).resolves.toBe('done');
  });
});
