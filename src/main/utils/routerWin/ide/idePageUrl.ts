/**
 * idePageUrl — IDE 系列页面地址的唯一构造点（主进程）。
 *
 * 背景：插件客户端在页面 realm 内按 document.baseURI 解析插件路由（`/plugins/...`），
 * 页面必须是 HTTP 文档才能命中宿主反代与 CORS；file:// 页面的相对请求会被解析成
 * file: 路径，直接 Failed to fetch（打包态历史问题）。
 *
 * 因此两侧统一落在 `http://127.0.0.1:<port>`：dev 由 Vite 提供，打包态由 nodeServer
 * 静态托管 `dist-electron/renderer`（nodeServer 已注册 express.static），页面 origin
 * 语义与开发态保持一致。
 */
import { isDevelopment } from '../../../config/config';
import { getNodeServePort, whenNodeServeReady } from '../../nodeServer/servePort';

/** dev 态 Vite 缺省端口（与 vite.config 的 PORT 同口径） */
const DEFAULT_DEV_PORT = 3000;

/** 等待打包态页面源就绪的上限（毫秒）：超时仍加载，交由加载恢复链兜底 */
export const IDE_PAGE_ORIGIN_WAIT_TIMEOUT_MS = 15000;

/**
 * 等待页面源可访问（打包态等 nodeServer 真正监听）
 *
 * dev 态由 Vite 提供页面，Electron 启动前 Vite 已就绪，无需等待。
 *
 * @returns 可直接发起页面加载时为 true（超时也返回 true，避免窗口永久不加载）
 */
export async function waitForIdePageOrigin(): Promise<boolean> {
  if (isDevelopment) {
    return true;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), IDE_PAGE_ORIGIN_WAIT_TIMEOUT_MS);
  });
  try {
    await Promise.race([whenNodeServeReady().then(() => true), timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
  return true;
}

/**
 * 构造 IDE 包内页面地址（不含查询参数）
 *
 * @param page 页面入口（ide 主页面 / osa 轻量入口）
 * @returns 页面 URL
 */
export function resolveIdePackagePageUrl(page: 'ide' | 'osa' = 'ide'): string {
  // info 页面 origin 随环境固定：dev 走 Vite，打包态走 nodeServer 静态托管
  const port = isDevelopment
    ? Number(process.env.PORT) || DEFAULT_DEV_PORT
    : getNodeServePort();
  const dir = page === 'osa' ? 'packages/osa' : 'packages/ide';
  return `http://127.0.0.1:${port}/${dir}/${page}.html`;
}
