// info 标签页生命周期：在真实浏览器上下文中打开、读取、关闭标签页并校验内容
import type { BrowserContext, Page } from 'playwright-core';

// info 标签页快照
export interface TabSnapshot {
  // info 当前地址
  url: string;
  // info 页面标题
  title: string;
  // info 正文文本
  text: string;
}

// info 标签页生命周期断言
export interface TabLifecycleExpectation {
  // info 期望访问地址
  url: string;
  // info 期望标题
  title: string;
  // info 期望正文包含片段
  textIncludes: string;
}

/**
 * 打开标签页并等待页面加载
 * @param context 浏览器上下文
 * @param url 目标地址
 * @returns 标签页对象
 */
export async function openTab(
  context: BrowserContext,
  url: string,
): Promise<Page> {
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    return page;
  } catch (error) {
    await page.close().catch(() => undefined);
    throw error;
  }
}

/**
 * 读取标签页地址、标题与正文
 * @param page 标签页对象
 * @returns 标签页快照
 */
export async function readTab(page: Page): Promise<TabSnapshot> {
  const url = page.url();
  const title = await page.title();
  const text = (await page.locator('body').innerText()).trim();
  return { url, title, text };
}

/**
 * 关闭标签页并确认已关闭
 * @param page 标签页对象
 */
export async function closeTab(page: Page): Promise<void> {
  await page.close();
  if (!page.isClosed()) {
    throw new Error('标签页关闭后仍处于打开状态');
  }
}

/**
 * 执行打开/读取/关闭标签页并校验内容
 * @param context 浏览器上下文
 * @param expected 期望内容
 * @returns 证据文本
 */
export async function runTabLifecycleCheck(
  context: BrowserContext,
  expected: TabLifecycleExpectation,
): Promise<string[]> {
  const page = await openTab(context, expected.url);
  let closed = false;
  try {
    const snapshot = await readTab(page);
    if (snapshot.url !== expected.url) {
      throw new Error(`标签页地址不符：${snapshot.url}`);
    }
    if (snapshot.title !== expected.title) {
      throw new Error(`标签页标题不符：${snapshot.title}`);
    }
    if (!snapshot.text.includes(expected.textIncludes)) {
      throw new Error(`标签页正文缺少片段：${expected.textIncludes}`);
    }
    await closeTab(page);
    closed = true;
    return [
      `tabUrl=${snapshot.url}`,
      `tabTitle=${snapshot.title}`,
      `tabTextBytes=${snapshot.text.length}`,
      'tabClosed=true',
    ];
  } finally {
    if (!closed && !page.isClosed()) {
      await page.close().catch(() => undefined);
    }
  }
}
