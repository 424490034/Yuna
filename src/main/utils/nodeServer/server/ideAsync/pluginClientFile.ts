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

type Props = LogicFuncProps<unknown, unknown>;

/** 本机回环主机名白名单（nodeServer 仅限本机消费） */
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** 允许的客户端 bundle 扩展名（只分发脚本，不暴露任意文件） */
const ALLOWED_CLIENT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs']);

/** 取查询参数中的非空字符串 */
function queryString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  return value.trim().length > 0 ? value : null;
}

/** 校验请求 Host 是否为本机回环（防 DNS rebinding） */
function isLoopbackHost(host: unknown): boolean {
  if (typeof host !== 'string' || host.length === 0) {
    return false;
  }
  const hostname = host.startsWith('[')
    ? host.slice(0, host.indexOf(']') + 1)
    : (host.split(':')[0] ?? '');
  return LOOPBACK_HOSTNAMES.has(hostname.toLowerCase());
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
  // info 安装目录本身必须位于已登记插件根内，避免把任意目录当插件分发源码
  const insideRoot = roots.some((root) => isPathInsideRoot(resolvedInstall, root));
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
  // info 加固：仅接受本机回环 Host，阻断恶意网页经 DNS rebinding 同源后读取插件源码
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
    const source = fs.readFileSync(target, 'utf8');
    // info 插件内容随安装/卸载变化，禁用缓存避免宿主取到旧版本
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.status(200).send(source);
  } catch (error) {
    res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}
