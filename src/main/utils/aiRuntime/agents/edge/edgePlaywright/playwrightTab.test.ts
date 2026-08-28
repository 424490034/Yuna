// info playwrightTab 单测：对话框自动关闭检测（对齐 VS Code playwrightTab.ts 的 identity 语义）
// info 覆盖：对话框应答后 activeDialog 自动清空、新对话框覆盖旧对话框时旧检测不误清、
// info waitForFunction 抛错（导航/关闭）时仍按 identity 清空活动对话框。

import { PlaywrightTab } from './playwrightTab';
import type { Page, Dialog } from 'playwright-core';
import type { EdgeNetworkFilterLike } from './types';

// info 伪页面：记录事件监听，waitForFunction 返回由测试控制的可待决 Promise
class FakePage {
  private readonly listeners = new Map<string, Set<(arg: unknown) => void>>();
  // info waitForFunction 的待决回调队列（resolve/reject 由测试控制）
  readonly waitForFunctionCalls: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];

  on(event: string, listener: (arg: unknown) => void): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);
  }

  once(): void {
    /* 无操作 */
  }

  emit(event: string, arg: unknown): void {
    for (const listener of Array.from(this.listeners.get(event) ?? [])) {
      listener(arg);
    }
  }

  url(): string {
    return 'https://example.com/';
  }

  title(): Promise<string> {
    return Promise.resolve('Example');
  }

  // info 交互元素轻量快照桩：真实 Playwright Page 必有 locator().ariaSnapshot()
  locator(): { ariaSnapshot: () => Promise<string> } {
    return { ariaSnapshot: () => Promise.resolve('') };
  }

  mainFrame(): unknown {
    return this;
  }

  waitForLoadState(): Promise<void> {
    return Promise.resolve();
  }

  waitForFunction(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.waitForFunctionCalls.push({ resolve, reject });
    });
  }
}

describe('PlaywrightTab（对话框自动关闭检测）', () => {
  // info 推进微任务，让 void _detectDialogClose 的后续逻辑执行完成
  async function flush(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  test('对话框被应答后 activeDialog 自动清空', async () => {
    const page = new FakePage();
    const tab = new PlaywrightTab(page as unknown as Page);
    const dialog = { message: () => 'hello' } as unknown as Dialog;

    page.emit('dialog', dialog);
    expect((await tab.getSummary()).activeDialog).toBe('hello');

    // info 对话框关闭：waitForFunction 恢复执行并立即返回 → 检测完成清空活动对话框
    page.waitForFunctionCalls[0].resolve();
    await flush();
    expect((await tab.getSummary()).activeDialog).toBeUndefined();
  });

  test('新对话框覆盖旧对话框时旧检测不误清（identity 语义）', async () => {
    const page = new FakePage();
    const tab = new PlaywrightTab(page as unknown as Page);
    const dialog1 = { message: () => 'first' } as unknown as Dialog;
    const dialog2 = { message: () => 'second' } as unknown as Dialog;

    // info 连续两个对话框：activeDialog 指向最新，两条检测并发挂起
    page.emit('dialog', dialog1);
    page.emit('dialog', dialog2);
    expect((await tab.getSummary()).activeDialog).toBe('second');

    // info 旧检测完成：activeDialog(dialog2) !== dialog1 → 不得误清
    page.waitForFunctionCalls[0].resolve();
    await flush();
    expect((await tab.getSummary()).activeDialog).toBe('second');

    // info 新检测完成：匹配 dialog2 → 清空
    page.waitForFunctionCalls[1].resolve();
    await flush();
    expect((await tab.getSummary()).activeDialog).toBeUndefined();
  });

  test('waitForFunction 抛错时仍按 identity 清空活动对话框', async () => {
    const page = new FakePage();
    const tab = new PlaywrightTab(page as unknown as Page);
    const dialog = { message: () => 'hello' } as unknown as Dialog;

    page.emit('dialog', dialog);
    // info 页面导航/关闭场景下 waitForFunction 可能抛错，检测仍需完成
    page.waitForFunctionCalls[0].reject(new Error('navigation interrupted'));
    await flush();
    expect((await tab.getSummary()).activeDialog).toBeUndefined();
  });
});

describe('PlaywrightTab（动作级网络策略阻断）', () => {
  test('网络策略拒绝的页面阻断 agent 动作（对齐 VS Code safeRunAgainstPage）', async () => {
    const page = new FakePage();
    const filter: EdgeNetworkFilterLike = {
      checkUrl: () => ({ allowed: false, reason: 'blocked by deny list: example.com' }),
    };
    const tab = new PlaywrightTab(page as unknown as Page, filter);
    await expect(tab.safeRunAgainstPage(async () => 'ok')).rejects.toThrow(
      /blocked by deny list/,
    );
  });

  test('网络策略放行的页面动作正常执行', async () => {
    const page = new FakePage();
    const filter: EdgeNetworkFilterLike = {
      checkUrl: () => ({ allowed: true }),
    };
    const tab = new PlaywrightTab(page as unknown as Page, filter);
    const result = await tab.safeRunAgainstPage(async () => 'ok');
    expect(result).toBe('ok');
  });
});
