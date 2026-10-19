// info 页面级 CDP 驱动模块：定位 IDE 页面、经 composer 发送、轮询 DOM 文本断言
// info 供 cases/xdevUi.ts 与 cases/xdevUiFull.ts 复用，避免重复实现页面驱动范式
import { chromium, type Browser, type Page } from 'playwright-core';

/** composer 输入框选择器（contentEditable，role=textbox） */
export const COMPOSER_SELECTOR = '.ref-composer-rich-input';

/** 已连接的浏览器与 IDE 页面句柄 */
export interface IdePageHandle {
  browser: Browser;
  page: Page;
}

/** 在已连接的浏览器里查找含 composer 的 IDE 页面 */
export async function searchIdePage(browser: Browser): Promise<Page | null> {
  for (const context of browser.contexts()) {
    for (const page of context.pages()) {
      if (page.isClosed()) continue;
      try {
        if ((await page.locator(COMPOSER_SELECTOR).count()) > 0) return page;
      } catch {
        // info 页面导航中等：继续
      }
    }
  }
  return null;
}

/**
 * 定位含 composer 的 IDE 页面（多页面/晚就绪场景；无页面时断开重连轮询——
 * IDE 窗口比 nodeServer 晚渲染，过早建立的 CDP 连接可能拿不到该 target）。
 * @param cdpPort CDP 端口
 * @param timeoutMs 最长等待毫秒
 * @returns 浏览器与 IDE 页面句柄
 */
export async function findIdePage(cdpPort: number, timeoutMs: number): Promise<IdePageHandle> {
  const deadline = Date.now() + timeoutMs;
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt += 1;
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);
    const page = await searchIdePage(browser);
    if (page) return { browser, page };
    // info 未见到 IDE 页面：断开重连（新连接重新枚举 targets）
    await browser.close().catch(() => undefined);
    console.log(`[page-driver] 第 ${attempt} 次连接未见 IDE 页面，等待后重连 ...`);
    await new Promise((resolve) => setTimeout(resolve, 10000));
  }
  throw new Error('未找到含 composer 的 IDE 页面（前端未加载或选择器变更）');
}

/** 经前端 composer 发送一条消息（点击输入框 → 键入 → Enter） */
export async function sendViaComposer(page: Page, message: string): Promise<void> {
  // info hero 与 stacked composer 可能并存（空会话 hero；有消息后 stacked）：优先可见者
  const visible = page.locator(`${COMPOSER_SELECTOR}:visible`).last();
  const composer = (await visible.count()) > 0 ? visible : page.locator(COMPOSER_SELECTOR).last();
  await composer.click({ timeout: 20000 });
  // info 逐段键入（contentEditable + React 受控需真实键盘事件）
  await page.keyboard.type(message, { delay: 8 });
  await page.keyboard.press('Enter');
}

/**
 * 等待消息回显：轮询页面可见文本，命中任一关键词返回。
 * @param page IDE 页面
 * @param keywords 关键词
 * @param timeoutMs 超时
 * @returns 命中关键词；超时 null
 */
export async function waitForText(page: Page, keywords: string[], timeoutMs: number): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const text = await page.evaluate(() => document.body.innerText).catch(() => '');
    const hit = keywords.find((keyword) => text.includes(keyword));
    if (hit) return hit;
    await page.waitForTimeout(2000);
  }
  return null;
}

/**
 * 读取页面可见文本（用于断言失败时输出诊断尾巴）。
 * @param page IDE 页面
 * @param maxLength 截断长度
 * @returns 页面 innerText
 */
export async function readPageText(page: Page, maxLength = 400): Promise<string> {
  const text = await page.evaluate(() => document.body.innerText).catch(() => '');
  return text.slice(-maxLength);
}
