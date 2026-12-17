/**
 * pluginClientAssetCore — 插件包资产静态分发的纯核心（无 IO）。
 *
 * 官方语义（dsh-client-modules/src/assets + assetResponse 同步，U-assets）：
 *   - 资产随插件包落盘（npm files: lib/assets + exports: ./assets/*），
 *     路由只做「读包内文件 → 回响应」，不携带任何资产字节
 *   - media type 白名单 9 种（svg/png/webp/jpg/jpeg/woff2/woff/ttf/otf），
 *     与插件资产 media type 白名单一致（PACKAGE_ASSET_MEDIA_TYPES）；未命中白名单即 404
 *   - 响应头：nosniff + SVG 加 script-src 'none' CSP + etag（资产路径）304 协商
 *   - 资产路径不得逃出插件目录（官方按 createRequire exports 解析，宿主以
 *     路径包含校验等价）
 */

/** 资产路由段（官方 PACKAGE_ASSET_SEGMENT） */
export const PACKAGE_ASSET_SEGMENT = 'assets';

/** 支持的资产扩展名 → media type（PACKAGE_ASSET_MEDIA_TYPES） */
export const PACKAGE_ASSET_MEDIA_TYPES: ReadonlyMap<string, string> = new Map([
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.woff2', 'font/woff2'],
  ['.woff', 'font/woff'],
  ['.ttf', 'font/ttf'],
  ['.otf', 'font/otf'],
]);

/**
 * 查资产 media type（官方 packageAssetMediaType 同构：只读末段扩展名，大小写不敏感）
 *
 * @param assetPath 资产路径（URL 路径或文件路径）
 * @returns media type；不支持为 undefined
 */
export function packageAssetMediaType(assetPath: string): string | undefined {
  const name = assetPath.slice(
    Math.max(assetPath.lastIndexOf('/'), assetPath.lastIndexOf('\\')) + 1,
  );
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? undefined : PACKAGE_ASSET_MEDIA_TYPES.get(name.slice(dot).toLowerCase());
}

/**
 * 归一资产请求路径（URL 解码 + 分隔符归一 + 越级拒绝）
 *
 * @param raw 查询参数原始值（可能百分号编码）
 * @returns 归一后的包内相对路径（POSIX 正斜杠）；非法为 null
 */
export function normalizeAssetRequestPath(raw: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const trimmed = decoded.trim().replace(/\\/g, '/');
  if (!trimmed || trimmed.startsWith('/') || /^[a-zA-Z]:/.test(trimmed)) {
    return null;
  }
  const segments = trimmed.split('/').filter((segment) => segment.length > 0);
  // info 官方按 exports 解析天然无越级；宿主显式拒绝 .. 段与空段
  if (segments.length === 0 || segments.some((segment) => segment === '..')) {
    return null;
  }
  return segments.join('/');
}

import { buildPluginClientContentEtag } from './pluginClientEndpointCore';

/**
 * 构造响应头集（官方 assetResponse headers 同构）
 *
 * @param mediaType 命中白名单的 media type
 * @param assetPath 归一资产路径（缺省内容戳时作 etag 键回落）
 * @param contentStamp 资产内容戳（文件 stat 戳；提供时 etag 按内容生成）
 * @returns 响应头键值
 */
export function buildPluginAssetResponseHeaders(
  mediaType: string,
  assetPath: string,
  contentStamp?: string,
): Record<string, string> {
  return {
    'content-type': mediaType,
    // info 资产 URL 未携带内容哈希，按内容戳 ETag 协商缓存：每次请求校验、未变回 304
    'cache-control': 'no-cache',
    etag: contentStamp ? buildPluginClientContentEtag(contentStamp) : `"${assetPath}"`,
    'x-content-type-options': 'nosniff',
    ...(mediaType === 'image/svg+xml' ? { 'content-security-policy': "script-src 'none'" } : {}),
  };
}

/**
 * 构造插件包资产的宿主引用 URL（官方 packageAssetReference 的宿主等价）
 *
 * 官方引用是文档相对 `plugins/<pkg>/assets/<path>`；宿主为 nodeServer 查询式
 * `http(s)://.../ide/plugin/asset?installDir=...&path=...`。require.asset 把
 * 包内相对引用翻译成该 URL。
 *
 * @param params 基址、安装目录与资产包内相对路径
 * @returns 绝对 URL；参数非法为 null
 */
export function buildPluginAssetReferenceUrl(params: {
  /** nodeServer API 基址（含 /api 前缀，如 http://127.0.0.1:14520/api） */
  baseUrl: string;
  /** 插件安装目录 */
  installDir: string;
  /** 包内资产相对路径（POSIX） */
  assetPath: string;
}): string | null {
  const base = params.baseUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base) || !params.installDir.trim() || !params.assetPath.trim()) {
    return null;
  }
  const query = new URLSearchParams({
    installDir: params.installDir,
    path: params.assetPath.replace(/\\/g, '/'),
  });
  return `${base}/ide/plugin/asset?${query.toString()}`;
}
