// info Firefox 扩展会话：BiDi 加载 profile 扩展，封装弹窗/消息/存储/徽标/下载与输入模拟
import { spawn, type ChildProcess } from 'node:child_process';
import * as net from 'node:net';
import { connectBidi, toPlainValue, type BidiClient } from './bidiClient';
import {
  FIREFOX_ADDON_ID,
  FIREFOX_EXTENSION_UUID,
  FIREFOX_POPUP_URL,
  prepareFirefoxProfile,
} from './firefoxProfile';
import type { BrowserLauncher, ExtensionSession } from './types';

// info Firefox 启动参数
export interface FirefoxLauncherOptions {
  // info 扩展暂存目录
  extensionDir: string;
  // info fixture 基础地址
  fixtureBaseUrl: string;
  // info 浏览器可执行文件
  executablePath: string;
  // info 是否无头
  headless: boolean;
}

// info 获取空闲端口
function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

// info 轮询等待条件成立
async function pollUntil(
  check: () => Promise<boolean>,
  timeoutMs: number,
  intervalMs = 250,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      if (await check()) {
        return;
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`等待条件超时（${timeoutMs}ms）`, { cause: lastError });
}

// info 结束 Firefox 进程
async function stopProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) {
    return;
  }
  child.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 5000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

// info Firefox 扩展会话
class FirefoxExtensionSession implements ExtensionSession {
  // info 浏览器种类
  readonly browser = 'firefox' as const;

  // info 扩展标识
  readonly extensionId = FIREFOX_ADDON_ID;

  // info BiDi 客户端
  private readonly client: BidiClient;

  // info Firefox 进程
  private readonly process: ChildProcess;

  // info 扩展弹窗上下文
  private readonly popupContextId: string;

  // info fixture 基础地址
  private readonly fixtureBaseUrl: string;

  // info 下载触发页上下文
  private contentContextId: string | null = null;

  constructor(input: {
    client: BidiClient;
    process: ChildProcess;
    popupContextId: string;
    fixtureBaseUrl: string;
  }) {
    this.client = input.client;
    this.process = input.process;
    this.popupContextId = input.popupContextId;
    this.fixtureBaseUrl = input.fixtureBaseUrl;
  }

  /** 扩展弹窗已在启动时打开，重复调用保持当前输入 */
  async openPopup(): Promise<void> {
    return;
  }

  /** 等待弹窗完成初始状态渲染，避免覆盖输入值 */
  async waitReady(): Promise<void> {
    await pollUntil(
      async () =>
        Boolean(
          await this.evaluateExpression(`(() => {
            const port = document.getElementById('port-input');
            const extensionId = document.getElementById('extension-id');
            return (
              document.readyState === 'complete' &&
              port instanceof HTMLInputElement &&
              port.value !== '' &&
              extensionId?.textContent !== '-'
            );
          })()`),
        ),
      20_000,
    );
  }

  /** 按标签文本填写输入框 */
  async fillLabel(label: string, value: string): Promise<void> {
    await this.openPopup();
    const expression = `(() => {
      const label = [...document.querySelectorAll('label')].find((node) => node.textContent?.trim() === ${JSON.stringify(label)});
      const input = label?.control ?? document.getElementById(label?.htmlFor ?? '');
      if (!(input instanceof HTMLInputElement)) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ${JSON.stringify(value)} }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`;
    await pollUntil(
      async () => Boolean(await this.evaluateExpression(expression)),
      10_000,
    );
  }

  /** 按文本点击元素 */
  async clickText(text: string, selector = 'button'): Promise<void> {
    await this.openPopup();
    const expression = `(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const element = nodes.find((node) => node.textContent?.trim() === ${JSON.stringify(text)} || node.getAttribute('aria-label') === ${JSON.stringify(text)});
      if (!(element instanceof HTMLElement)) return false;
      if (('disabled' in element && Boolean(element.disabled)) || element.getAttribute('aria-disabled') === 'true') return false;
      element.click();
      return true;
    })()`;
    await pollUntil(
      async () => Boolean(await this.evaluateExpression(expression)),
      10_000,
    );
  }

  /** 向后台发送消息 */
  async sendMessage<T = unknown>(message: unknown): Promise<T> {
    await this.openPopup();
    const result = await this.evaluateExpression(
      `(async () => browser.runtime.sendMessage(${JSON.stringify(message)}))()`,
    );
    return result as T;
  }

  /** 读取存储 */
  async readStorage(): Promise<Record<string, unknown>> {
    await this.openPopup();
    const result = await this.evaluateExpression(
      '(async () => browser.storage.local.get(null))()',
    );
    return result as Record<string, unknown>;
  }

  /** 写入存储 */
  async writeStorage(patch: Record<string, unknown>): Promise<void> {
    await this.openPopup();
    await this.evaluateExpression(
      `(async () => { await browser.storage.local.set(${JSON.stringify(patch)}); return true })()`,
    );
  }

  /** 读取徽标文本 */
  async readBadge(): Promise<string> {
    await this.openPopup();
    const result = await this.evaluateExpression(
      "(async () => (browser.action ? browser.action.getBadgeText({}) : ''))()",
    );
    return typeof result === 'string' ? result : '';
  }

  /** 在独立标签页触发一次下载 */
  async triggerDownload(url: string): Promise<void> {
    const contextId = await this.ensureContentContext();
    await this.client.command('browsingContext.navigate', {
      context: contextId,
      url: `${this.fixtureBaseUrl}/`,
      wait: 'complete',
    });
    await this.evaluateExpression(
      `(() => {
        const anchor = document.createElement('a');
        anchor.href = ${JSON.stringify(url)};
        anchor.download = '';
        anchor.textContent = 'download';
        document.body.appendChild(anchor);
        anchor.click();
        return true;
      })()`,
      contextId,
    );
  }

  /** 读取弹窗正文 */
  async readBodyText(): Promise<string> {
    await this.openPopup();
    const text = await this.evaluateExpression('document.body.innerText');
    return typeof text === 'string' ? text : '';
  }

  /** 关闭会话 */
  async close(): Promise<void> {
    await this.client.command('session.end', {}).catch(() => undefined);
    await this.client.close();
    await stopProcess(this.process);
  }

  /** 确保下载触发页上下文存在 */
  private async ensureContentContext(): Promise<string> {
    if (this.contentContextId) {
      return this.contentContextId;
    }
    const created = (await this.client.command('browsingContext.create', {
      type: 'tab',
      background: true,
    })) as { context?: string };
    if (!created.context) {
      throw new Error('Firefox 未返回下载触发页上下文');
    }
    this.contentContextId = created.context;
    return created.context;
  }

  /** 执行脚本并返回普通值 */
  private async evaluateExpression(
    expression: string,
    contextId = this.popupContextId,
  ): Promise<unknown> {
    const response = (await this.client.command('script.evaluate', {
      expression,
      target: { context: contextId },
      awaitPromise: true,
      resultOwnership: 'none',
    })) as {
      type?: string;
      result?: unknown;
      exceptionDetails?: unknown;
    };
    if (response?.type !== 'success') {
      throw new Error(
        `Firefox 脚本执行失败：${JSON.stringify(response?.exceptionDetails ?? response).slice(0, 300)}`,
      );
    }
    return toPlainValue(response.result);
  }
}

/**
 * 等待扩展弹窗标签页上下文
 * @param client BiDi 客户端
 * @returns 弹窗上下文
 */
async function waitForPopupContext(client: BidiClient): Promise<string> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const tree = (await client.command('browsingContext.getTree', {})) as {
      contexts?: Array<{ context?: string; url?: string }>;
    };
    const popup = tree.contexts?.find(
      (item) =>
        typeof item.url === 'string' &&
        item.url.includes(FIREFOX_EXTENSION_UUID) &&
        item.url.includes('/src/popup.html'),
    );
    if (popup?.context) {
      return popup.context;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Firefox 扩展弹窗上下文未就绪');
}

/**
 * 启动 Firefox 并从 profile 加载扩展
 * @param options 启动参数
 * @param profileDir profile 目录
 * @returns 扩展会话
 */
async function launchFirefox(
  options: FirefoxLauncherOptions,
  profileDir: string,
): Promise<ExtensionSession> {
  await prepareFirefoxProfile({
    profileDir,
    extensionDir: options.extensionDir,
  });
  const port = await getFreePort();
  const args = [
    ...(options.headless ? ['--headless'] : []),
    '--no-remote',
    '--profile',
    profileDir,
    '--remote-debugging-port',
    String(port),
    '--remote-allow-system-access',
    '-new-tab',
    FIREFOX_POPUP_URL,
  ];
  const child = spawn(options.executablePath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1',
    },
  });
  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-4000);
  });
  child.stdout?.on('data', () => undefined);
  let client: BidiClient | null = null;
  try {
    client = await connectBidi(`ws://127.0.0.1:${port}/session`);
    await client.command('session.new', {
      capabilities: {
        alwaysMatch: { browserName: 'firefox', acceptInsecureCerts: true },
      },
    });
    const popupContextId = await waitForPopupContext(client);
    const session = new FirefoxExtensionSession({
      client,
      process: child,
      popupContextId,
      fixtureBaseUrl: options.fixtureBaseUrl,
    });
    await session.waitReady();
    return session;
  } catch (error) {
    if (client) {
      await client.close().catch(() => undefined);
    }
    await stopProcess(child);
    throw new Error(
      `Firefox 启动失败：${error instanceof Error ? error.message : String(error)}${
        stderr ? `；stderr=${stderr.slice(-500)}` : ''
      }`,
      { cause: error },
    );
  }
}

/**
 * 创建 Firefox 启动器
 * @param options 启动参数
 * @returns 启动器
 */
export function createFirefoxLauncher(
  options: FirefoxLauncherOptions,
): BrowserLauncher {
  return {
    browser: 'firefox',
    launch: (profileDir) => launchFirefox(options, profileDir),
  };
}
