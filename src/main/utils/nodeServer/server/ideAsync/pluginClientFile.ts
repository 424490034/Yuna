/**
 * pluginClientFile — 插件客户端 bundle 原始字节（GET /ide/plugin/file）。
 *
 * 渲染层加载插件 UI 走「fetch 源码 → Blob → 动态 import」，需要一个只读的源码分发点。
 * 本端点按插件安装目录与插件内相对路径读出文本，返回 JS 源码（不做 JSON 包装），
 * 并强制限定在「已登记的插件根」内，避免变成任意文件读取。
 *
 * 与插件管理 RPC（POST /ide/plugin/rpc）分开：GET 无请求体、响应为源码原文。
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
import {
  getFileStamp,
  readStampedFileSource,
} from '../../../aiRuntime/ide/plugins/pluginClientRuntimeCache';
import {
  buildPluginClientContentEtag,
  matchesIfNoneMatch,
} from '../../../aiRuntime/ide/plugins/pluginClientEndpointCore';
import { readEntryFileState } from '../../../aiRuntime/ide/plugins/pluginClientRuntimeCache';
import { isLoopbackHost } from './loopbackHost';

type Props = LogicFuncProps<unknown, unknown>;

/** 允许的客户端 bundle 扩展名（只分发脚本，不暴露任意文件） */
const ALLOWED_CLIENT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs']);

/** 取查询参数中的非空字符串 */
function queryString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  return value.trim().length > 0 ? value : null;
}

/**
 * 解析插件客户端文件绝对路径（必须落在用户或项目插件根内）
 *
 * @param installDir 插件安装目录
 * @param relativePath 插件内相对路径
 * @param winId 调用窗口 id（项目根按窗口解析）
 * @returns 绝对路径；不合法为 null
 */
async function resolvePluginClientFile(
  installDir: string,
  relativePath: string,
  winId: string | undefined,
): Promise<string | null> {
  const resolvedInstall = path.resolve(installDir);
  const userRoot = getUserPluginsRoot();
  const projectRoot = await getProjectPluginsRoot(winId);
  const roots = [userRoot, projectRoot].filter((root): root is string => Boolean(root));
  // info 安装目录本身必须位于已登记源码面内：用户/项目插件根，或当前挂载的
  //      bundle 组合行 client 包目录（宿主 node_modules 内，如官方 ui-plugin-market），
  //      避免把任意目录当插件分发源码
  const insideRoot =
    roots.some((root) => isPathInsideRoot(resolvedInstall, root)) ||
    listBundleRowPackageDirs().some((dir) => path.resolve(dir) === resolvedInstall);
  if (!insideRoot) {
    return null;
  }
  const target = path.resolve(resolvedInstall, relativePath);
  // info 相对路径不得逃出插件目录
  if (!isPathInsideRoot(target, resolvedInstall)) {
    return null;
  }
  if (!ALLOWED_CLIENT_EXTENSIONS.has(path.extname(target).toLowerCase())) {
    return null;
  }
  return target;
}

/** GET /ide/plugin/file?installDir=<目录>&path=<插件内相对路径> */
export default async function (props: Props): Promise<void> {
  const req = props.requestBody;
  const res = props.responseBody;
  // info 加固：仅接受本机回环 Host，阻断恶意网页经 DNS rebinding 同域后读取插件源码
  if (!isLoopbackHost(req.headers.host)) {
    res.status(403).json({ ok: false, error: 'forbidden-host' });
    return;
  }
  const installDir = queryString(req.query.installDir);
  const relativePath = queryString(req.query.path);
  if (!installDir || !relativePath) {
    res.status(400).json({ ok: false, error: 'invalid-query' });
    return;
  }
  const winId = queryString(req.query.yunaWinId) ?? undefined;
  const target = await resolvePluginClientFile(installDir, relativePath, winId);
  if (!target) {
    res.status(403).json({ ok: false, error: 'path-rejected' });
    return;
  }
  try {
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      res.status(404).json({ ok: false, error: 'client-file-not-found' });
      return;
    }
    const stamp = getFileStamp(target);
    if (stamp === 'missing') {
      res.status(404).json({ ok: false, error: 'client-file-not-found' });
      return;
    }
  // info 入口 URL 带内容寻址 rev：查询 rev 与当前入口 rev 不一致时拒绝服务（避免旧 URL 拿到新字节）
  const requestedRev = queryString(req.query.rev);
  // info 无缓存头统一 no-cache：每次校验 ETag，未变回 304
  res.setHeader('Cache-Control', 'no-cache');
  if (requestedRev) {
    const currentRev = readEntryFileState(target).state.rev;
    if (currentRev && currentRev !== requestedRev) {
      res.status(409).json({ ok: false, error: 'client-rev-mismatch' });
      return;
    }
  }
  // info 源码按文件戳缓存：未变化不重复读盘；ETag 随内容戳翻新支持 304 协商
  const etag = buildPluginClientContentEtag(stamp);
  res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
  res.setHeader('ETag', etag);
  if (matchesIfNoneMatch(req.headers['if-none-match'], etag)) {
    res.status(304).end();
    return;
  }
  if (req.method === 'HEAD') {
    res.status(200).end();
    return;
  }
  const { source } = readStampedFileSource(target);
  res.status(200).send(source);
  } catch (error) {
    res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}
