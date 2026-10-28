/**
 * 终端链接点击打开助手（中立共享层，与 terminalXtermFactory 同目录）。
 * 职责：http(s) 链接按「设置 → 通用 → 外部调用」的浏览器引擎分流——
 *   - external（外部浏览器）→ 系统默认浏览器打开（shell:openExternalUrl）；
 *   - builtin（内置浏览器，默认）→ yuna 内置浏览器打开，失败回退外部窗口；
 *   - 非 http(s)（mailto/自定义协议等）→ 一律外部窗口打开。
 */

const isHttpLink = (uri: string): boolean => /^https?:\/\//i.test(uri);

/** settings:get 快照中参与判定的字段（仅取能力配置） */
type CapabilitySnapshot = { capabilities?: { browserEngine?: string } } | null | undefined;

/**
 * 是否选用外部浏览器（读「通用 → 外部调用」设置）。
 * 读取失败按内置处理（与历史行为一致，不阻断链接打开）。
 */
async function isExternalBrowserEnabled(shell: NonNullable<Window['yunaShell']>): Promise<boolean> {
  try {
    const st = (await shell.invoke('settings:get')) as CapabilitySnapshot;
    return st?.capabilities?.browserEngine === 'external';
  } catch {
    return false;
  }
}

/** 打开失败统一回退到外部窗口 */
function openExternalWindow(uri: string): void {
  window.open(uri, '_blank', 'noopener,noreferrer');
}

/** 按设置打开终端链接（external 走系统默认浏览器，builtin 走 yuna 内置浏览器） */
export async function openTerminalLinkInBuiltinBrowser(uri: string): Promise<void> {
  // 非 http(s) 链接（mailto/自定义协议等）不适合内置浏览器，直接外部窗口打开
  if (!isHttpLink(uri)) {
    openExternalWindow(uri);
    return;
  }

  const shell = window.yunaShell;
  if (!shell) {
    openExternalWindow(uri);
    return;
  }

  // info 先查「通用 → 外部调用」：选了外部浏览器则直接交系统默认浏览器
  if (await isExternalBrowserEnabled(shell)) {
    try {
      const result = (await shell.invoke('shell:openExternalUrl', uri)) as
        | { ok?: boolean }
        | null
        | undefined;
      if (result?.ok !== true) {
        openExternalWindow(uri);
      }
    } catch {
      openExternalWindow(uri);
    }
    return;
  }

  try {
    // browser:openWindow 支持 URL 参数：主进程按窗口状态决定初始 tab 或新增 tab
    const result = (await shell.invoke('browser:openWindow', uri)) as
      | { ok?: boolean }
      | null
      | undefined;
    if (result?.ok !== true) {
      // 窗口服务不可达/显式失败时回退外部窗口
      openExternalWindow(uri);
    }
  } catch {
    // 传输异常回退外部窗口
    openExternalWindow(uri);
  }
}
