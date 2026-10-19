// info 对话框操作项页面级 CDP 实测：composer 快捷输入/复制/粘贴回显 + 消息队列 + 历史消息编辑
// info 用法：pnpm tsx scripts/e2e-browser/cases/chatOpsUi.ts [--no-launch]
// info C 组：composer 纯 DOM 交互（不依赖模型回答）
// info D 组：会话相关（发送 / 内联编辑 / 输入历史 / 底部队列）
import * as fs from 'fs';
import * as path from 'path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { AppLauncher } from '../harness/appLauncher';
import { startFixtureServer } from '../harness/fixtureServer';
import { sendViaComposer } from '../harness/pageDriver';

/** 当前 IDE 页面窗口 id（从页面 URL 解析；RPC 按窗口作用域，必须用真实值） */
let currentYunaWinId = 'e2e-chatops';

/** 单条用例结果 */
interface ChatCaseResult {
  id: string;
  group: 'C' | 'D';
  pass: boolean;
  evidence: string;
}

/** 用例定义 */
interface ChatCase {
  id: string;
  group: 'C' | 'D';
  /** 执行交互并返回是否通过 + 证据 */
  run: (page: Page) => Promise<{ pass: boolean; evidence: string }>;
}

/**
 * nodeServer RPC 通用调用（与 xdevUiFull 同源）。
 * @param servePort nodeServer 端口
 * @param action RPC action
 * @param args RPC 参数
 * @returns RPC 结果
 */
async function rpc<T extends Record<string, unknown>>(
  servePort: number,
  action: string,
  args: unknown[],
): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${servePort}/api/ide/chat/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, args, yunaWinId: currentYunaWinId }),
  });
  const json = (await res.json()) as { data?: T } & T;
  return (json.data ?? json) as T;
}

/**
 * 等待所有 IDE 线程空闲（轮次结束）。
 * @param servePort nodeServer 端口
 * @param timeoutMs 超时
 */
async function waitTurnIdle(servePort: number, timeoutMs = 60000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let stable = 0;
  while (Date.now() < deadline) {
    let busy = false;
    try {
      const light = await rpc<{ threads?: Array<{ isAwaitingReply?: boolean }> }>(
        servePort,
        'threads:listLight',
        [],
      );
      busy = (light.threads ?? []).some((t) => t.isAwaitingReply === true);
    } catch {
      busy = false;
    }
    if (!busy) {
      stable += 1;
      if (stable >= 3) return;
    } else {
      stable = 0;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}

/**
 * 读取首个线程 id（队列/历史用例需要）。
 * @param servePort nodeServer 端口
 * @returns 线程 id 或 null
 */
async function firstThreadId(servePort: number): Promise<string | null> {
  const light = await rpc<{ threads?: Array<{ id?: string }> }>(servePort, 'threads:listLight', []);
  return light.threads?.find((t) => typeof t.id === 'string')?.id ?? null;
}

/**
 * 轮询等待选择器出现。
 * @param page IDE 页面
 * @param selector CSS 选择器
 * @param timeoutMs 超时
 * @returns 是否命中
 */
async function waitForSelector(page: Page, selector: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const count = await page.locator(selector).count().catch(() => 0);
    if (count > 0) return true;
    await page.waitForTimeout(500);
  }
  return false;
}

/** 在浏览器上下文里按 URL 命中 IDE 页面 */
function findIdeUrlPage(browser: Browser): Page | null {
  for (const context of browser.contexts()) {
    for (const page of context.pages()) {
      if (page.isClosed()) continue;
      if (page.url().includes('/packages/ide/')) return page;
    }
  }
  return null;
}

/** 轮询等待 composer 出现 */
async function waitForComposer(page: Page, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const count = await page.locator('.ref-composer-rich-input').count().catch(() => 0);
    if (count > 0) return true;
    await page.waitForTimeout(2000);
  }
  return false;
}

/**
 * 容错定位 IDE 页面：按 URL 命中后 reload 直至 composer 出现。
 * 冷启动 vite 首次编译可能超过引导步预算使首屏引导失败，reload（依赖已缓存）即恢复。
 * @param cdpPort CDP 端口
 * @param timeoutMs 最长等待
 * @returns 浏览器与 IDE 页面句柄
 */
async function findIdePageTolerant(cdpPort: number, timeoutMs: number): Promise<{ browser: Browser; page: Page }> {
  const deadline = Date.now() + timeoutMs;
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt += 1;
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);
    const page = findIdeUrlPage(browser);
    if (!page) {
      await browser.close().catch(() => undefined);
      console.log(`[chat-ops-ui] 第 ${attempt} 次连接未见 IDE 页面，等待后重连 ...`);
      await new Promise((r) => setTimeout(r, 8000));
      continue;
    }
    // info 命中 IDE 页面：先 reload 清掉首屏引导失败态，再等 composer
    await page.reload().catch(() => undefined);
    const ready = await waitForComposer(page, Math.min(90000, Math.max(1000, deadline - Date.now())));
    if (ready) return { browser, page };
    await browser.close().catch(() => undefined);
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error('未找到含 composer 的 IDE 页面（前端未加载或引导持续超时）');
}

/**
 * 取可见 composer（hero/底部并存时取可见者）。
 * @param page IDE 页面
 */
function visibleComposer(page: Page) {
  return page.locator('.ref-composer-rich-input:visible').last();
}

/**
 * 读取 composer 纯文本。
 * @param page IDE 页面
 * @returns 文本内容
 */
async function composerText(page: Page): Promise<string> {
  return (await visibleComposer(page).textContent().catch(() => '')) ?? '';
}

/**
 * 聚焦并清空 composer（先 Esc 关闭可能覆盖输入框的补全浮层，规避点击被拦截）。
 * @param page IDE 页面
 */
async function clearComposer(page: Page): Promise<void> {
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.waitForTimeout(120);
  const composer = visibleComposer(page);
  await composer.click({ timeout: 15000 });
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(150);
}

/**
 * 在 composer 中输入文本（真实键盘事件）。
 * @param page IDE 页面
 * @param text 文本
 */
async function typeInComposer(page: Page, text: string): Promise<void> {
  await visibleComposer(page).click({ timeout: 15000 });
  await page.waitForTimeout(120);
  await page.keyboard.type(text, { delay: 30 });
}

/**
 * 构造并派发剪贴板事件（Chromium 支持 DataTransfer；clipboardData 用 defineProperty 兜底）。
 * @param page IDE 页面
 * @param kind paste|copy
 * @param data 剪贴板数据
 */
async function dispatchClipboard(
  page: Page,
  kind: 'paste' | 'copy',
  data: { text?: string; html?: string },
): Promise<void> {
  await page.evaluate(
    ({ kind, text, html }) => {
      const root = document.querySelector('.ref-composer-rich-input') as HTMLElement | null;
      if (!root) return;
      root.focus();
      const dt = new DataTransfer();
      if (typeof text === 'string') dt.setData('text/plain', text);
      if (typeof html === 'string') dt.setData('text/html', html);
      const ev = new ClipboardEvent(kind, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'clipboardData', { value: dt });
      root.dispatchEvent(ev);
    },
    { kind, text: data.text, html: data.html },
  );
  await page.waitForTimeout(200);
}

/**
 * 读取剪贴板回写结果（copy 用例在页面侧暂存）。
 * @param page IDE 页面
 * @returns 复制出的纯文本
 */
async function readCopyResult(page: Page): Promise<string> {
  return (await page.evaluate(() => (window as unknown as { __chatOpsCopy?: string }).__chatOpsCopy ?? '')) as string;
}

/**
 * C 组用例集：composer 输入区纯 DOM 交互。
 * @returns 用例列表
 */
function buildComposerCases(): ChatCase[] {
  return [
    {
      id: 'composer-type-echo',
      group: 'C',
      run: async (page) => {
        await clearComposer(page);
        await typeInComposer(page, 'CHATOP_TYPE_ECHO');
        const text = await composerText(page);
        return { pass: text.includes('CHATOP_TYPE_ECHO'), evidence: `text=${JSON.stringify(text.slice(0, 80))}` };
      },
    },
    {
      id: 'composer-shift-enter-newline',
      group: 'C',
      run: async (page) => {
        await clearComposer(page);
        await typeInComposer(page, 'LINE_ONE');
        await page.keyboard.press('Shift+Enter');
        await page.keyboard.type('LINE_TWO', { delay: 20 });
        const html = (await visibleComposer(page).innerHTML().catch(() => '')) ?? '';
        const text = await composerText(page);
        // info 换行在 DOM 中表现为 <br> 或块级元素；两条文本都必须存在且未触发发送
        const hasBreak = /<br\s*\/?>|\n/i.test(html);
        const ok = text.includes('LINE_ONE') && text.includes('LINE_TWO') && hasBreak;
        return { pass: ok, evidence: `hasBreak=${hasBreak} text=${JSON.stringify(text.slice(0, 60))}` };
      },
    },
    {
      id: 'composer-paste-plaintext',
      group: 'C',
      run: async (page) => {
        await clearComposer(page);
        await dispatchClipboard(page, 'paste', { text: 'PASTE_A\nPASTE_B' });
        const text = await composerText(page);
        const html = (await visibleComposer(page).innerHTML().catch(() => '')) ?? '';
        const ok = text.includes('PASTE_A') && text.includes('PASTE_B') && !/<(p|div|span)\b/i.test(html);
        return {
          pass: ok,
          evidence: `text=${JSON.stringify(text.slice(0, 60))} html=${JSON.stringify(html.slice(0, 100))}`,
        };
      },
    },
    {
      id: 'composer-paste-html-strip-style',
      group: 'C',
      run: async (page) => {
        await clearComposer(page);
        await dispatchClipboard(page, 'paste', {
          html: '<p style="background:#ff0000;color:#00ff00">STYLED_TEXT_LINE</p>',
        });
        const text = await composerText(page);
        const html = (await visibleComposer(page).innerHTML().catch(() => '')) ?? '';
        // info 外部富文本样式必须被清理：不保留 style 属性/内联颜色
        const styleLeak = /style=|background|color:/i.test(html);
        const ok = text.includes('STYLED_TEXT_LINE') && !styleLeak;
        return {
          pass: ok,
          evidence: `styleLeak=${styleLeak} text=${JSON.stringify(text.slice(0, 60))}`,
        };
      },
    },
    {
      id: 'composer-copy-selection',
      group: 'C',
      run: async (page) => {
        await clearComposer(page);
        await typeInComposer(page, 'COPY_ME_TEXT');
        await page.evaluate(() => {
          const root = document.querySelector('.ref-composer-rich-input') as HTMLElement | null;
          if (!root) return;
          root.focus();
          const sel = window.getSelection();
          if (!sel) return;
          const range = document.createRange();
          range.selectNodeContents(root);
          sel.removeAllRanges();
          sel.addRange(range);
          const dt = new DataTransfer();
          const ev = new ClipboardEvent('copy', { bubbles: true, cancelable: true });
          Object.defineProperty(ev, 'clipboardData', { value: dt });
          root.dispatchEvent(ev);
          (window as unknown as { __chatOpsCopy?: string }).__chatOpsCopy = dt.getData('text/plain');
        });
        const copied = await readCopyResult(page);
        return { pass: copied.includes('COPY_ME_TEXT'), evidence: `copied=${JSON.stringify(copied.slice(0, 80))}` };
      },
    },
    {
      id: 'composer-slash-menu',
      group: 'C',
      run: async (page) => {
        await clearComposer(page);
        await typeInComposer(page, '/');
        const appeared = await waitForSelector(page, '.ref-slash-menu', 8000);
        const rows = await page.locator('.ref-slash-menu-row').count().catch(() => 0);
        // info Esc 关闭菜单
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        const closed = (await page.locator('.ref-slash-menu').count().catch(() => 0)) === 0;
        const ok = appeared && rows > 0 && closed;
        return { pass: ok, evidence: `appeared=${appeared} rows=${rows} closed=${closed}` };
      },
    },
    {
      id: 'composer-at-menu',
      group: 'C',
      run: async (page) => {
        await clearComposer(page);
        await typeInComposer(page, '@');
        const appeared = await waitForSelector(page, '.ref-at-menu', 10000);
        const rows = await page.locator('.ref-at-menu-row').count().catch(() => 0);
        const ok = appeared && rows > 0;
        await clearComposer(page);
        return { pass: ok, evidence: `appeared=${appeared} rows=${rows}` };
      },
    },
    {
      id: 'composer-url-menu',
      group: 'C',
      run: async (page) => {
        await clearComposer(page);
        await typeInComposer(page, 'xd://');
        const appeared = await waitForSelector(page, '.ref-url-menu', 12000);
        const rows = await page.locator('.ref-url-menu .ref-at-menu-row').count().catch(() => 0);
        const empty = (await page.locator('.ref-url-menu.ref-at-menu--empty').count().catch(() => 0)) > 0;
        // info 新会话无 xdev 运行时 → xd 候选为空属预期，仅要求菜单如期出现
        await clearComposer(page);
        return { pass: appeared, evidence: `appeared=${appeared} rows=${rows} empty=${empty}` };
      },
    },
    {
      id: 'composer-placeholder',
      group: 'C',
      run: async (page) => {
        await clearComposer(page);
        const emptyHasPh = await visibleComposer(page)
          .evaluate((el) => el.classList.contains('ref-composer-rich-input--ph'))
          .catch(() => false);
        await typeInComposer(page, 'X');
        const typedHasPh = await visibleComposer(page)
          .evaluate((el) => el.classList.contains('ref-composer-rich-input--ph'))
          .catch(() => true);
        await clearComposer(page);
        const ok = emptyHasPh && !typedHasPh;
        return { pass: ok, evidence: `emptyHasPh=${emptyHasPh} typedHasPh=${typedHasPh}` };
      },
    },
  ];
}

/**
 * D 组用例集：会话相关（发送 / 内联编辑 / 输入历史 / 队列）。
 * @param servePort nodeServer 端口
 * @returns 用例列表
 */
function buildChatCases(servePort: number): ChatCase[] {
  /** 取当前线程 id（必要时等待首条消息落库） */
  const requireThreadId = async (): Promise<string> => {
    const id = await firstThreadId(servePort);
    if (!id) throw new Error('未找到活跃线程');
    return id;
  };

  return [
    {
      id: 'chat-send-user-message',
      group: 'D',
      run: async (page) => {
        await clearComposer(page);
        await sendViaComposer(page, 'CHATOP_SEND_1');
        const appeared = await waitForSelector(page, '.ref-msg-user', 30000);
        const text = await page.locator('.ref-msg-user').last().textContent().catch(() => '');
        await waitTurnIdle(servePort, 180000);
        const ok = appeared && (text ?? '').includes('CHATOP_SEND_1');
        return { pass: ok, evidence: `appeared=${appeared} text=${JSON.stringify((text ?? '').slice(0, 80))}` };
      },
    },
    {
      id: 'chat-inline-edit-open-escape',
      group: 'D',
      run: async (page) => {
        const userMsg = page.locator('.ref-msg-user').last();
        await userMsg.click({ timeout: 15000 });
        const opened = await waitForSelector(page, '.ref-capsule--inline-edit', 8000);
        const inlineText = await page.locator('.ref-capsule--inline-edit .ref-composer-rich-input').textContent().catch(() => '');
        // info 聚焦内联输入框后 Esc 取消编辑态
        await page.locator('.ref-capsule--inline-edit .ref-composer-rich-input').click({ timeout: 8000 }).catch(() => undefined);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(600);
        const closed = (await page.locator('.ref-capsule--inline-edit').count().catch(() => 0)) === 0;
        const backToReadonly = (await page.locator('.ref-msg-user').count().catch(() => 0)) > 0;
        const ok = opened && (inlineText ?? '').includes('CHATOP_SEND_1') && closed && backToReadonly;
        return {
          pass: ok,
          evidence: `opened=${opened} inlineText=${JSON.stringify((inlineText ?? '').slice(0, 60))} closed=${closed} readonly=${backToReadonly}`,
        };
      },
    },
    {
      id: 'chat-inline-edit-send',
      group: 'D',
      run: async (page) => {
        const countBefore = await page.locator('.ref-msg-user').count().catch(() => 0);
        await page.locator('.ref-msg-user').last().click({ timeout: 15000 });
        const opened = await waitForSelector(page, '.ref-capsule--inline-edit', 8000);
        if (!opened) return { pass: false, evidence: '内联编辑未打开' };
        const inline = page.locator('.ref-capsule--inline-edit .ref-composer-rich-input');
        await inline.click({ timeout: 8000 });
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Delete');
        await page.keyboard.type('CHATOP_EDITED_2', { delay: 25 });
        await page.keyboard.press('Enter');
        // info 覆盖语义：旧用户消息被替换，末尾出现编辑后的文本
        const replaced = await waitForSelector(page, '.ref-msg-user', 30000);
        await page.waitForTimeout(1500);
        const texts = await page.locator('.ref-msg-user').allTextContents().catch(() => []);
        const joined = texts.join('\n');
        await waitTurnIdle(servePort, 180000);
        const ok = replaced && joined.includes('CHATOP_EDITED_2');
        return {
          pass: ok,
          evidence: `countBefore=${countBefore} countAfter=${texts.length} edited=${joined.includes('CHATOP_EDITED_2')}`,
        };
      },
    },
    {
      id: 'chat-input-history-up',
      group: 'D',
      run: async (page) => {
        await clearComposer(page);
        await typeInComposer(page, 'TEMP_DRAFT_TEXT');
        // info 先清空再按 ↑：首行边界触发历史浏览，应恢复最近一次发送内容
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Delete');
        await page.waitForTimeout(200);
        await page.keyboard.press('ArrowUp');
        await page.waitForTimeout(400);
        const text = await composerText(page);
        const ok = text.includes('CHATOP_EDITED_2');
        await clearComposer(page);
        return { pass: ok, evidence: `text=${JSON.stringify(text.slice(0, 80))}` };
      },
    },
    {
      id: 'queue-panel-and-remove',
      group: 'D',
      run: async (page) => {
        const threadId = await requireThreadId();
        // info 暂停自动出队后播种两条队列项，验证面板展示与删除
        await rpc(servePort, 'queue:pause', [{ threadId }]);
        await rpc(servePort, 'queue:enqueue', [{ threadId, text: 'QUEUE_ITEM_A' }]);
        await rpc(servePort, 'queue:enqueue', [{ threadId, text: 'QUEUE_ITEM_B' }]);
        const panel = await waitForSelector(page, '.ref-bottom-queue-panel', 12000);
        // info 队列由空变非空会自动展开
        const expanded = await waitForSelector(page, '.ref-bottom-queue-list-scroll', 8000);
        const rowsBefore = await page.locator('.ref-bottom-queue-item').count().catch(() => 0);
        const removeBtn = page.locator('.ref-bottom-queue-item').last().locator('.ref-bottom-queue-action[data-variant="remove"]');
        await removeBtn.click({ timeout: 8000 }).catch(() => undefined);
        await page.waitForTimeout(1200);
        const rowsAfter = await page.locator('.ref-bottom-queue-item').count().catch(() => 0);
        const list = await rpc<{ queue?: unknown[] }>(servePort, 'queue:list', [threadId]);
        const mainCount = list.queue?.length ?? -1;
        const ok = panel && expanded && rowsBefore === 2 && rowsAfter === 1 && mainCount === 1;
        return {
          pass: ok,
          evidence: `panel=${panel} expanded=${expanded} rowsBefore=${rowsBefore} rowsAfter=${rowsAfter} mainCount=${mainCount}`,
        };
      },
    },
    {
      id: 'queue-edit-backfill',
      group: 'D',
      run: async (page) => {
        const threadId = await requireThreadId();
        const before = await rpc<{ queue?: Array<{ id: string; text?: string }> }>(servePort, 'queue:list', [threadId]);
        const head = before.queue?.[0];
        if (!head) return { pass: false, evidence: '队列为空，跳过回填断言' };
        await page.locator('.ref-bottom-queue-item').first().locator('.ref-bottom-queue-action[data-variant="edit"]').click({ timeout: 8000 });
        await page.waitForTimeout(1200);
        const text = await composerText(page);
        const after = await rpc<{ queue?: unknown[] }>(servePort, 'queue:list', [threadId]);
        const queueShrunk = (after.queue?.length ?? 0) === (before.queue?.length ?? 0) - 1;
        const ok = text.includes('QUEUE_ITEM_A') && queueShrunk;
        return { pass: ok, evidence: `composer=${JSON.stringify(text.slice(0, 60))} queueShrunk=${queueShrunk}` };
      },
    },
    {
      id: 'queue-pause-toggle',
      group: 'D',
      run: async (page) => {
        const threadId = await requireThreadId();
        const snapshot = await rpc<{ paused?: boolean }>(servePort, 'queue:list', [threadId]);
        const pausedBefore = snapshot.paused === true;
        await page.locator('.ref-bottom-queue-head-pause').click({ timeout: 8000 });
        await page.waitForTimeout(1000);
        const after = await rpc<{ paused?: boolean }>(servePort, 'queue:list', [threadId]);
        const toggled = (after.paused === true) !== pausedBefore;
        // info 清理：恢复暂停态并清空队列，避免污染后续用例
        if (after.paused === true) {
          await rpc(servePort, 'queue:resume', [{ threadId }]);
        }
        await page.waitForTimeout(1500);
        const remaining = await rpc<{ queue?: Array<{ id: string }> }>(servePort, 'queue:list', [threadId]);
        for (const item of remaining.queue ?? []) {
          await rpc(servePort, 'queue:remove', [{ threadId, itemId: item.id }]).catch(() => undefined);
        }
        return { pass: toggled, evidence: `pausedBefore=${pausedBefore} pausedAfter=${after.paused}` };
      },
    },
  ];
}

/** 主流程 */
async function main(): Promise<number> {
  const noLaunch = process.argv.includes('--no-launch');
  const launcher = new AppLauncher();
  try {
    let ready: { cdpPort: number; servePort: number };
    if (!noLaunch) {
      const userDataDir = path.resolve(process.cwd(), 'node_modules/.cache/yuna-debug-userdata-ide');
      fs.mkdirSync(userDataDir, { recursive: true });
      // info 清空持久化会话，避免历史消息污染 DOM 断言
      fs.rmSync(path.join(userDataDir, 'ide-yuna-chat.json'), { force: true });
      await launcher.startDebugIde();
      ready = await launcher.waitReady(420000);
    } else {
      // info attach 模式：直接读取 start:debug:ide 写出的 ready-ide.json（AppLauncher 默认按主窗口会话探测）
      const readyFile = path.resolve(process.cwd(), 'node_modules/.cache/yuna-debug/ready-ide.json');
      ready = JSON.parse(fs.readFileSync(readyFile, 'utf-8')) as { cdpPort: number; servePort: number };
    }
    console.log(`[chat-ops-ui] IDE 实例就绪 cdpPort=${ready.cdpPort} servePort=${ready.servePort}`);

    await startFixtureServer();

    const { browser, page } = await findIdePageTolerant(ready.cdpPort, 240000);
    try {
      currentYunaWinId = new URL(page.url()).searchParams.get('yunaWinId') ?? currentYunaWinId;
    } catch {
      // info URL 解析失败保留缺省
    }
    console.log(`[chat-ops-ui] IDE 页面就绪 url=${page.url()}`);
    // info 启动动画/首屏稳定等待
    await page.waitForTimeout(6000);
    // info 清理历史线程（debug userData 持久化会跨运行累积消息）
    try {
      const light = await rpc<{ threads?: Array<{ id: string }> }>(ready.servePort, 'threads:listLight', []);
      for (const thread of light.threads ?? []) {
        await rpc(ready.servePort, 'threads:delete', [thread.id]).catch(() => undefined);
      }
    } catch {
      // info 清理失败不阻断
    }
    await page.reload();
    await page.locator('.ref-composer-rich-input').first().waitFor({ state: 'visible', timeout: 60000 }).catch(() => undefined);
    await page.waitForTimeout(4000);

    // info 用例过滤（调试期快速迭代）：CHATOPS_CASES=composer-type-echo,chat-send-user-message
    const filter = process.env.CHATOPS_CASES
      ? new Set(process.env.CHATOPS_CASES.split(',').map((s) => s.trim()))
      : null;
    // info 分组过滤（C/D）：CHATOPS_GROUP=C|D
    const groupFilter = process.env.CHATOPS_GROUP?.trim().toUpperCase();

    const results: ChatCaseResult[] = [];

    // info C 组：composer 纯 DOM 交互
    for (const kase of buildComposerCases()) {
      if (groupFilter && groupFilter !== 'C') continue;
      if (filter && !filter.has(kase.id)) continue;
      process.stdout.write(`[chat-ops-ui] ${kase.id} (C) ... `);
      try {
        const { pass, evidence } = await kase.run(page);
        results.push({ id: kase.id, group: 'C', pass, evidence });
        console.log(pass ? `PASS（${evidence.slice(0, 120)}）` : `FAIL — ${evidence.slice(0, 220)}`);
      } catch (error) {
        const evidence = error instanceof Error ? error.message : String(error);
        results.push({ id: kase.id, group: 'C', pass: false, evidence });
        console.log(`FAIL — ${evidence.slice(0, 220)}`);
      }
      await clearComposer(page).catch(() => undefined);
    }

    // info D 组：会话相关（发送后才可编辑/入队）
    for (const kase of buildChatCases(ready.servePort)) {
      if (groupFilter && groupFilter !== 'D') continue;
      if (filter && !filter.has(kase.id)) continue;
      process.stdout.write(`[chat-ops-ui] ${kase.id} (D) ... `);
      try {
        const { pass, evidence } = await kase.run(page);
        results.push({ id: kase.id, group: 'D', pass, evidence });
        console.log(pass ? `PASS（${evidence.slice(0, 120)}）` : `FAIL — ${evidence.slice(0, 220)}`);
      } catch (error) {
        const evidence = error instanceof Error ? error.message : String(error);
        results.push({ id: kase.id, group: 'D', pass: false, evidence });
        console.log(`FAIL — ${evidence.slice(0, 220)}`);
      }
      await waitTurnIdle(ready.servePort).catch(() => undefined);
    }

    const passed = results.filter((r) => r.pass).length;
    const reportDir = path.resolve(process.cwd(), 'node_modules/.cache/yuna-xdev-l2');
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(reportDir, `chat-ops-report-${Date.now()}.json`);
    fs.writeFileSync(
      reportPath,
      JSON.stringify(
        { generatedAt: new Date().toISOString(), startup: 'start:debug:ide', total: results.length, passed, results },
        null,
        2,
      ),
      'utf-8',
    );
    console.log('\n[chat-ops-ui] 结果矩阵：');
    for (const r of results) console.log(`  ${r.pass ? 'PASS' : 'FAIL'}  [${r.group}]  ${r.id}`);
    console.log(`\n[chat-ops-ui] ${passed}/${results.length} 通过；报告：${reportPath}`);

    await browser.close();
    return passed === results.length ? 0 : 1;
  } finally {
    if (!noLaunch) {
      console.log('[chat-ops-ui] 收尾：结束本次调试实例 ...');
      try {
        await launcher.stop();
      } catch {
        // 收尾失败不改变结论
      }
    }
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error('[chat-ops-ui] 执行失败:', error);
    process.exit(1);
  });
