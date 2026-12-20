/**
 * pluginClientAsset — 插件包资产静态分发（GET /ide/plugin/asset）。
 *
 * 官方语义（dsh-client-modules assetResponse 同步，U-assets）：资产随插件包
 * 落盘（lib/assets，exports ./assets/*），本端点只做「读包内文件 → 回响应」；
 * media type 白名单 9 种、nosniff、SVG 加 script-src 'none' CSP、etag 304 协商。
 *
 * 请求形态：GET /ide/plugin/asset?installDir=<目录>&path=<包内相对路径>&yunaWinId=
 * 与 pluginClientFile/combo 同口径：回环 Host 限定 + 安装目录必须落在已登记
 * 插件根内 + 相对路径不得逃出插件目录（资产另加扩展名白名单）。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { LogicFuncProps } from '../../router';
import {
  getUserPluginsRoot,
  getProjectPluginsRoot,
} from '../../../aiRuntime/ide/plugins/PluginManagerService';
import { isPathInsideRoot } from '../../../aiRuntime/ide/plugins/pluginFs';
import { listBundleRowPackageDirs } from '../../../aiRuntime/ide/plugins/pluginClientRuntime';
import { resolvePackageSubpathEntry } from '../../../aiRuntime/ide/plugins/pluginEntryResolve';
import { readStampedFileBuffer, getFileStamp } from '../../../aiRuntime/ide/plugins/pluginClientRuntimeCache';
import {
  buildPluginAssetResponseHeaders,
  normalizeAssetRequestPath,
  packageAssetMediaType,
} from '../../../aiRuntime/ide/plugins/pluginClientAssetCore';
import { matchesIfNoneMatch } from '../../../aiRuntime/ide/plugins/pluginClientEndpointCore';
import { isLoopbackHost } from './loopbackHost';

type Props = LogicFuncProps<unknown, unknown>;

/** 取查询参数中的非空字符串 */
function queryString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  return value.trim().length > 0 ? value : null;
}

/** GET /ide/plugin/asset?installDir=<目录>&path=<包内相对路径>&yunaWinId=<窗口 id> */
export default async function (props: Props): Promise<void> {
  const req = props.requestBody;
  const res = props.responseBody;
  // info 加固：仅接受本机回环 Host（同 file/combo 端点，阻断 DNS rebinding 读文件）
  if (!isLoopbackHost(req.headers.host)) {
    res.status(403).json({ ok: false, error: 'forbidden-host' });
    return;
  }
  const installDir = queryString(req.query.installDir);
  const rawPath = queryString(req.query.path);
  if (!installDir || !rawPath) {
    res.status(400).json({ ok: false, error: 'invalid-query' });
    return;
  }
  const winId = queryString(req.query.yunaWinId) ?? undefined;
  const assetPath = normalizeAssetRequestPath(rawPath);
  if (!assetPath) {
    res.status(400).json({ ok: false, error: 'invalid-asset-path' });
    return;
  }
  const mediaType = packageAssetMediaType(assetPath);
  if (!mediaType) {
    // info 官方同构：未命中 media type 白名单一律 404（不暴露任意文件读取面）
    res.status(404).json({ ok: false, error: 'asset-type-unsupported' });
    return;
  }
  // info 安装目录必须位于用户/项目插件根或已挂载 bundle 行包目录内（同 file/combo）
  const resolvedInstall = path.resolve(installDir);
  const userRoot = getUserPluginsRoot();
  const projectRoot = await getProjectPluginsRoot(winId);
  const roots = [userRoot, projectRoot].filter((root): root is string => Boolean(root));
  const insideRoot =
    roots.some((root) => isPathInsideRoot(resolvedInstall, root)) ||
    listBundleRowPackageDirs().some((dir) => path.resolve(dir) === resolvedInstall);
  if (!insideRoot) {
    res.status(403).json({ ok: false, error: 'path-rejected' });
    return;
  }
  const target =
    resolvePackageSubpathEntry(resolvedInstall, `./${assetPath}`)
    ?? path.resolve(resolvedInstall, assetPath);
  if (!isPathInsideRoot(target, resolvedInstall)) {
    res.status(403).json({ ok: false, error: 'path-rejected' });
    return;
  }
  try {
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      res.status(404).json({ ok: false, error: 'asset-not-found' });
      return;
    }
    // info etag 取内容戳：文件未变回 304，内容变化 etag 翻新
    const stamp = getFileStamp(target);
    if (stamp === 'missing') {
      res.status(404).json({ ok: false, error: 'asset-not-found' });
      return;
    }
    const headers = buildPluginAssetResponseHeaders(mediaType, assetPath, stamp);
    for (const [key, value] of Object.entries(headers)) {
      res.setHeader(key, value);
    }
    if (matchesIfNoneMatch(req.headers['if-none-match'], headers.etag)) {
      res.status(304).end();
      return;
    }
    if (req.method === 'HEAD') {
      res.status(200).end();
      return;
    }
    res.status(200).send(readStampedFileBuffer(target).buffer);
  } catch (error) {
    res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}
