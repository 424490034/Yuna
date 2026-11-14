// info 内嵌浏览器 StorageState 读写动作（Playwright 兼容格式，落盘到工作区或临时目录）

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Cookie } from 'electron';
import {
  buildBrowserStorageState,
  buildCookieSetDetails,
  mapBrowserCookies,
  parseBrowserStorageState,
  serializeBrowserStorageState,
  type BrowserStorageOrigin,
} from './browserCookieStore';
import type {
  BrowserSurfaceActionInput,
  BrowserSurfaceActionResult,
  BrowserSurfaceTarget,
} from './browserSurfaceTypes';

/** 从 URL 解析 origin（file 协议归一到 file://） */
function originFromUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'file:' ? 'file://' : parsed.origin;
  } catch {
    return '';
  }
}

/** 读取当前页面 localStorage 条目 */
async function readCurrentLocalStorage(
  target: BrowserSurfaceTarget,
): Promise<Array<{ name: string; value: string }>> {
  const raw = await target.webContents.executeJavaScript(
    `(() => {
      const out = [];
      try {
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i);
          if (key) out.push({ name: key, value: localStorage.getItem(key) || '' });
        }
      } catch (_) {}
      return out;
    })()`,
  );
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item): item is { name: string; value: string } => {
      if (!item || typeof item !== 'object') {
        return false;
      }
      const entry = item as Record<string, unknown>;
      return typeof entry.name === 'string';
    })
    .map((item) => ({
      name: item.name,
      value: typeof item.value === 'string' ? item.value : '',
    }));
}

/** 在当前 origin 写入 localStorage */
async function writeCurrentLocalStorage(
  target: BrowserSurfaceTarget,
  items: Array<{ name: string; value: string }>,
): Promise<void> {
  const payload = JSON.stringify(items);
  await target.webContents.executeJavaScript(
    `(() => {
      const items = ${payload};
      for (const item of items) {
        try { localStorage.setItem(item.name, item.value); } catch (_) {}
      }
      return true;
    })()`,
  );
}

/** 通过 CDP DOMStorage 写入任意 origin 的 localStorage */
async function writeOriginLocalStorage(
  target: BrowserSurfaceTarget,
  origin: string,
  items: Array<{ name: string; value: string }>,
): Promise<void> {
  const debuggerClient = target.webContents.debugger;
  const attachedHere = !debuggerClient.isAttached();
  if (attachedHere) {
    debuggerClient.attach('1.3');
  }
  try {
    await debuggerClient.sendCommand('DOMStorage.enable');
    for (const item of items) {
      await debuggerClient.sendCommand('DOMStorage.setDOMStorageItem', {
        storageId: { securityOrigin: origin, isLocalStorage: true },
        key: item.name,
        value: item.value,
      });
    }
  } finally {
    if (attachedHere) {
      debuggerClient.detach();
    }
  }
}

/** 保存 StorageState 到文件 */
export async function handleStorageStateSave(
  target: BrowserSurfaceTarget,
  input: BrowserSurfaceActionInput,
  workspaceRoot: string | null,
): Promise<BrowserSurfaceActionResult> {
  const cookies = mapBrowserCookies(
    (await target.webContents.session.cookies.get({})) as Cookie[],
  );
  const origin = originFromUrl(target.webContents.getURL());
  const origins: BrowserStorageOrigin[] = origin
    ? [{ origin, localStorage: await readCurrentLocalStorage(target) }]
    : [];
  const state = buildBrowserStorageState(cookies, origins);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const requested = String(input.filePath ?? '').trim();
  const root = path.resolve(workspaceRoot ?? process.cwd());
  const targetPath = requested
    ? path.resolve(root, requested)
    : workspaceRoot
      ? path.join(workspaceRoot, '.yuna', 'browser-state', `state-${stamp}.json`)
      : path.join(
          process.env.TEMP ?? '/tmp',
          'yuna-browser-state',
          `state-${stamp}.json`,
        );
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, serializeBrowserStorageState(state), 'utf8');
  const rel = path.relative(root, targetPath);
  const relPath =
    rel && !rel.startsWith('..') && !path.isAbsolute(rel)
      ? rel.replace(/\\/g, '/')
      : null;
  return {
    ok: true,
    result: {
      path: targetPath,
      relPath,
      cookieCount: cookies.length,
      originCount: origins.length,
    },
  };
}

/** 从文件加载 StorageState（Cookie + 各 origin 的 localStorage） */
export async function handleStorageStateLoad(
  target: BrowserSurfaceTarget,
  input: BrowserSurfaceActionInput,
  workspaceRoot: string | null,
): Promise<BrowserSurfaceActionResult> {
  const requested = String(input.filePath ?? '').trim();
  if (!requested) {
    return { ok: false, error: 'filePath is required for storageStateLoad' };
  }
  const root = path.resolve(workspaceRoot ?? process.cwd());
  const sourcePath = path.resolve(root, requested);
  const raw = await fs.readFile(sourcePath, 'utf8');
  const state = parseBrowserStorageState(raw);
  const currentUrl = target.webContents.getURL();
  const currentOrigin = originFromUrl(currentUrl);
  for (const cookie of state.cookies) {
    await target.webContents.session.cookies.set(
      buildCookieSetDetails(
        {
          name: cookie.name,
          value: cookie.value,
          domain: cookie.domain,
          path: cookie.path,
          secure: cookie.secure,
          httpOnly: cookie.httpOnly,
          expirationDate: cookie.expires > 0 ? cookie.expires : undefined,
          sameSite: cookie.sameSite,
        },
        currentUrl,
      ),
    );
  }
  const appliedOrigins: string[] = [];
  const failedOrigins: string[] = [];
  for (const entry of state.origins) {
    try {
      if (entry.origin === currentOrigin) {
        await writeCurrentLocalStorage(target, entry.localStorage);
      } else {
        await writeOriginLocalStorage(target, entry.origin, entry.localStorage);
      }
      appliedOrigins.push(entry.origin);
    } catch {
      failedOrigins.push(entry.origin);
    }
  }
  return {
    ok: true,
    result: {
      path: sourcePath,
      cookieCount: state.cookies.length,
      appliedOrigins,
      failedOrigins,
      ...(failedOrigins.length > 0
        ? {
            warning:
              'localStorage for failed origins was not applied (debugger unavailable or origin rejected). Cookies are already loaded.',
          }
        : {}),
    },
  };
}
