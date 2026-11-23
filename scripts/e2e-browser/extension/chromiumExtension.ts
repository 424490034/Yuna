// info Chromium/Edge 扩展会话：持久化上下文加载解包扩展，封装弹窗/消息/存储/徽标/下载
import {
  chromium,
  type BrowserContext,
  type Page,
  type Worker,
} from 'playwright-core';
import type {
  BrowserKind,
  BrowserLauncher,
  ExtensionSession,
} from './types';
import {
  closeTab,
  openTab,
  readTab,
  type TabSnapshot,
} from './tabLifecycle';

// info 扩展后台暴露的 chrome 能力（仅声明用到的部分）
interface ChromeRuntimeApi {
  // info 向后台发送消息
  sendMessage(message: unknown): Promise<unknown>;
}

// info 扩展本地存储能力
interface ChromeStorageLocalApi {
  // info 读取存储
  get(keys: null): Promise<Record<string, unknown>>;
  // info 写入存储
  set(items: Record<string, unknown>): Promise<void>;
}

// info 扩展徽标能力
interface ChromeActionApi {
  // info 读取徽标文本
  getBadgeText(details: Record<string, never>): Promise<string>;
}

// info chrome 全局形状
interface ChromeApi {
  // info 运行时
  runtime?: ChromeRuntimeApi;
  // info 存储
  storage?: { local?: ChromeStorageLocalApi };
  // info 徽标
  action?: ChromeActionApi;
}

// info 浏览器不支持命令行加载扩展
export class ExtensionUnavailableError extends Error {
  // info 固定错误码
  readonly code = 'extension-unavailable';

  /**
   * 构造错误
   * @param message 错误信息
   */
  constructor(message: string) {
    super(message);
    this.name = 'ExtensionUnavailableError';
  }
}

// info 启动参数
export interface ChromiumLauncherOptions {
  // info 浏览器种类
  browser: 'chromium' | 'edge';
  // info 解包扩展目录
  extensionDir: string;
  // info fixture 基础地址
  fixtureBaseUrl: string;
  // info 浏览器可执行文件
  executablePath?: string;
  // info 是否无头
  headless: boolean;
}

// info Chromium 扩展会话
class ChromiumExtensionSession implements ExtensionSession {
  // info 浏览器种类
  readonly browser: BrowserKind;

  // info 上下文
  private readonly context: BrowserContext;

  // info 扩展标识
  readonly extensionId: string;

  // info fixture 基础地址
  private readonly fixtureBaseUrl: string;

  // info 弹窗页面
  private popup: Page | null = null;

  // info 标签页生命周期使用的页面
  private lifecycleTab: Page | null = null;

  constructor(input: {
    browser: BrowserKind;
    context: BrowserContext;
    extensionId: string;
    fixtureBaseUrl: string;
  }) {
    this.browser = input.browser;
    this.context = input.context;
    this.extensionId = input.extensionId;
    this.fixtureBaseUrl = input.fixtureBaseUrl;
  }

  /** 打开扩展弹窗（已打开时不重复导航，避免清空输入） */
  async openPopup(): Promise<void> {
    if (!this.popup || this.popup.isClosed()) {
      this.popup = await this.context.newPage();
    }
    const target = `chrome-extension://${this.extensionId}/src/popup.html`;
    if (this.popup.url() !== target) {
      await this.popup.goto(target, { waitUntil: 'domcontentloaded' });
    }
  }

  /** 按标签文本填写输入框 */
  async fillLabel(label: string, value: string): Promise<void> {
    await this.openPopup();
    const page = this.requirePopup();
    const byLabel = page.getByLabel(label, { exact: true });
    if ((await byLabel.count()) > 0) {
      await byLabel.first().fill(value);
      return;
    }
    await page
      .locator('label')
      .filter({ hasText: label })
      .locator('input')
      .first()
      .fill(value);
  }

  /** 按文本点击元素 */
  async clickText(text: string, selector = 'button'): Promise<void> {
    await this.openPopup();
    const page = this.requirePopup();
    if (selector === 'button') {
      await page.getByRole('button', { name: text, exact: true }).click();
      return;
    }
    await page.locator(selector).filter({ hasText: text }).first().click();
  }

  /** 从弹窗页向后台发送消息 */
  async sendMessage<T = unknown>(message: unknown): Promise<T> {
    await this.openPopup();
    const result = await this.requirePopup().evaluate(
      async (payload: unknown) => {
        const api = (globalThis as unknown as { chrome?: ChromeApi }).chrome;
        const runtime = api?.runtime;
        if (!runtime) {
          throw new Error('chrome.runtime 不可用');
        }
        return runtime.sendMessage(payload);
      },
      message,
    );
    return result as T;
  }

  /** 读取存储 */
  async readStorage(): Promise<Record<string, unknown>> {
    await this.openPopup();
    const result = await this.requirePopup().evaluate(async () => {
      const api = (globalThis as unknown as { chrome?: ChromeApi }).chrome;
      const local = api?.storage?.local;
      if (!local) {
        throw new Error('chrome.storage.local 不可用');
      }
      return local.get(null);
    });
    return result;
  }

  /** 写入存储 */
  async writeStorage(patch: Record<string, unknown>): Promise<void> {
    await this.openPopup();
    await this.requirePopup().evaluate(async (items: Record<string, unknown>) => {
      const api = (globalThis as unknown as { chrome?: ChromeApi }).chrome;
      const local = api?.storage?.local;
      if (!local) {
        throw new Error('chrome.storage.local 不可用');
      }
      await local.set(items);
    }, patch);
  }

  /** 读取徽标文本 */
  async readBadge(): Promise<string> {
    await this.openPopup();
    const result = await this.requirePopup().evaluate(async () => {
      const api = (globalThis as unknown as { chrome?: ChromeApi }).chrome;
      const action = api?.action;
      return action ? action.getBadgeText({}) : '';
    });
    return typeof result === 'string' ? result : '';
  }

  /** 触发一次下载 */
  async triggerDownload(url: string): Promise<void> {
    const page = await this.context.newPage();
    try {
      await page.goto(`${this.fixtureBaseUrl}/`, {
        waitUntil: 'domcontentloaded',
      });
      await page.evaluate((target: string) => {
        const anchor = document.createElement('a');
        anchor.href = target;
        anchor.download = '';
        anchor.textContent = 'download';
        document.body.appendChild(anchor);
        anchor.click();
      }, url);
    } catch (error) {
      await page.close().catch(() => undefined);
      throw error;
    }
  }

  /** 读取弹窗正文 */
  async readBodyText(): Promise<string> {
    await this.openPopup();
    const text = await this.requirePopup().evaluate(() => document.body.innerText);
    return typeof text === 'string' ? text : '';
  }

  /** 打开新标签页 */
  async openTab(url: string): Promise<void> {
    if (this.lifecycleTab && !this.lifecycleTab.isClosed()) {
      await this.lifecycleTab.close().catch(() => undefined);
    }
    this.lifecycleTab = await openTab(this.context, url);
  }

  /** 读取当前标签页 */
  async readActiveTab(): Promise<TabSnapshot> {
    return readTab(this.requireLifecycleTab());
  }

  /** 关闭当前标签页 */
  async closeActiveTab(): Promise<void> {
    await closeTab(this.requireLifecycleTab());
    this.lifecycleTab = null;
  }

  /** 关闭上下文 */
  async close(): Promise<void> {
    await this.context.close();
  }

  /** 确认标签页生命周期页面已创建 */
  private requireLifecycleTab(): Page {
    if (!this.lifecycleTab) {
      throw new Error('标签页尚未打开');
    }
    return this.lifecycleTab;
  }

  /** 确保弹窗页面存在 */
  private requirePopup(): Page {
    if (!this.popup) {
      throw new Error('弹窗页面尚未打开');
    }
    return this.popup;
  }
}

/**
 * 创建 Chromium/Edge 启动器
 * @param options 启动参数
 * @returns 启动器
 */
export function createChromiumLauncher(
  options: ChromiumLauncherOptions,
): BrowserLauncher {
  return {
    browser: options.browser,
    launch: async (profileDir: string): Promise<ExtensionSession> => {
      const context = await chromium.launchPersistentContext(profileDir, {
        ...(options.executablePath
          ? { executablePath: options.executablePath }
          : {}),
        headless: options.headless,
        locale: 'en-US',
        acceptDownloads: true,
        // info Playwright 默认追加 --disable-extensions，会阻止解包扩展加载，需显式忽略
        ignoreDefaultArgs: ['--disable-extensions'],
        args: [
          `--disable-extensions-except=${options.extensionDir}`,
          `--load-extension=${options.extensionDir}`,
          '--lang=en-US',
          '--no-proxy-server',
          '--no-first-run',
        ],
      });
      context.setDefaultTimeout(20_000);
      let worker: Worker;
      try {
        worker =
          context.serviceWorkers()[0] ??
          (await context.waitForEvent('serviceworker', { timeout: 20_000 }));
      } catch (error) {
        await context.close().catch(() => undefined);
        throw new ExtensionUnavailableError(
          `扩展 service worker 未启动：${error instanceof Error ? error.message : String(error)}；` +
            '若使用 Chrome Stable 157+，该版本已移除 --load-extension，可通过 YUNA_E2E_CHROMIUM_EXECUTABLE 指向 Edge 或 Chrome for Testing',
        );
      }
      if (process.env.YUNA_E2E_DEBUG_EXTENSION === '1') {
        worker.on('console', (message) => {
          console.log(`[extension-console][${message.type()}] ${message.text()}`);
        });
        worker.on('close', () => {
          console.log('[extension-console] service worker closed');
        });
        context.on('weberror', (error) => {
          console.log(
            `[extension-error] ${error.error().stack ?? error.error().message}`,
          );
        });
      }
      const extensionId = new URL(worker.url()).hostname;
      return new ChromiumExtensionSession({
        browser: options.browser,
        context,
        extensionId,
        fixtureBaseUrl: options.fixtureBaseUrl,
      });
    },
  };
}
