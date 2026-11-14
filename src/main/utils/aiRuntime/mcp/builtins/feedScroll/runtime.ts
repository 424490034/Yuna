// info 内容聚合运行时：vendor 惰性加载、yuna 状态目录、Gateway 访问
import path from 'node:path';

// info yuna 托管的状态/媒体目录（userData/feed-scroll 与 userData/feed-scroll/media）
export function resolveYunaDirs(): { stateDir: string; mediaDir: string } {
  const base = path.join(process.cwd(), '.yuna-feed-scroll');
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { app } = require('electron') as typeof import('electron');
    const root = path.join(app.getPath('userData'), 'feed-scroll');
    return { stateDir: root, mediaDir: path.join(root, 'media') };
  } catch {
    return { stateDir: base, mediaDir: path.join(base, 'media') };
  }
}

// info 已加载 vendor 模块缓存（模块图一次性解析）
let vendorModules: {
  store: typeof import('./vendor/store.js');
  sources: typeof import('./vendor/sources.js');
  read: typeof import('./vendor/read.js');
  card: typeof import('./vendor/card.js');
  grab: typeof import('./vendor/grab.js');
  text: typeof import('./vendor/text.js');
} | null = null;

// info 惰性加载全部 vendor 模块（首次工具调用时解析）
export async function loadVendor() {
  if (vendorModules) return vendorModules;
  const [store, sources, read, card, grab, text] = await Promise.all([
    import('./vendor/store.js'),
    import('./vendor/sources.js'),
    import('./vendor/read.js'),
    import('./vendor/card.js'),
    import('./vendor/grab.js'),
    import('./vendor/text.js'),
  ]);
  vendorModules = { store, sources, read, card, grab, text };
  return vendorModules;
}

// info Gateway 管理器最小接口（cron RPC）
export interface GatewayManagerLike {
  rpc: <T = unknown>(method: string, params?: unknown, timeoutMs?: number) => Promise<T>;
}

// info 动态加载 Gateway 管理器（避免硬依赖，测试/无 openclaw 时返回 null）
export async function getGatewayManager(): Promise<GatewayManagerLike | null> {
  // info 非 Electron 宿主（CLI/单测）不加载 OpenClaw 实例，避免其 electron-store 初始化崩溃
  const versions = process.versions as Record<string, string | undefined>;
  if (!versions.electron) return null;
  try {
    const mod = await import('../../../../nodeServer/server/openclaw/instance');
    const getter = (mod as { getGatewayManager?: () => GatewayManagerLike }).getGatewayManager;
    return typeof getter === 'function' ? getter() : null;
  } catch {
    return null;
  }
}
