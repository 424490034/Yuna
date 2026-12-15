/**
 * pluginClientCombo — 插件客户端组合脚本（GET /ide/plugin/combo）。
 *
 * 官方 dsh-client-modules 的 `/plugins/??pkg/client.js,...&rev=` combo 语义
 * （宿主等价实现，U6 全套）：多个插件客户端入口按序拼成单份脚本，一次 HTTP
 * 往返完成多包 factory 注册；rev 为内容寻址（各入口 artifactRevision 再哈希），
 * 任一入口文件变化即翻新，驱动渲染层缓存失效。
 *
 * 请求形态：GET /ide/plugin/combo?items=<base64url JSON>&yunaWinId=<窗口 id>
 *   items = [{ key, installDir, path, rev? }, ...]（key 为寻址键，须唯一）
 * 响应：text/javascript 源码原文（头带 X-Combo-Rev）；任一入口非法整体 4xx。
 *
 * 与 pluginClientFile 同口径：回环 Host 限定 + 安装目录必须落在已登记插件根内 +
 * 相对路径不得逃出插件目录 + 只分发脚本扩展名。
 */
import path from 'node:path';
import type { LogicFuncProps } from '../../router';
import {
  getUserPluginsRoot,
  getProjectPluginsRoot,
} from '../../../aiRuntime/ide/plugins/PluginManagerService';
import { isPathInsideRoot } from '../../../aiRuntime/ide/plugins/pluginFs';
import { listBundleRowPackageDirs } from '../../../aiRuntime/ide/plugins/pluginClientRuntime';
import {
  buildFilesStamp,
  getComboScriptCacheMap,
  getNormalizedDirKey,
  getStampedValue,
  readEntryFileState,
  readStampedFileSource,
  setStampedValue,
} from '../../../aiRuntime/ide/plugins/pluginClientRuntimeCache';
import { composeComboScript, type ComboResourceInput } from '../../../aiRuntime/ide/plugins/pluginClientComboCore';
import {
  buildPluginClientContentEtag,
  matchesIfNoneMatch,
} from '../../../aiRuntime/ide/plugins/pluginClientEndpointCore';
import { isLoopbackHost } from './loopbackHost';

type Props = LogicFuncProps<unknown, unknown>;

/** 允许的客户端 bundle 扩展名（与 pluginClientFile 同一口径） */
const ALLOWED_CLIENT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs']);

/** items 查询参数上限（组合条目数；官方 MAX_COMBO_URL_BYTES 的宿主条目化等价） */
const MAX_COMBO_ITEMS = 24;

/** 组合条目（渲染层下发的寻址描述） */
interface ComboItemSpec {
  /** 寻址键（唯一；诊断与节头标注用） */
  key: string;
  /** 插件安装目录 */
  installDir: string;
  /** 插件内入口相对路径 */
  path: string;
}

/** 取查询参数中的非空字符串 */
function queryString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  return value.trim().length > 0 ? value : null;
}

/**
 * 解析 base64url 编码的 items JSON（避免 URL 查询里塞原始 JSON 的转义坑）
 *
 * @param raw 原始查询值
 * @returns 条目清单；形态非法为 null
 */
function parseComboItems(raw: string): ComboItemSpec[] | null {
  let json: string;
  try {
    json = Buffer.from(raw, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > MAX_COMBO_ITEMS) {
    return null;
  }
  const items: ComboItemSpec[] = [];
  const seenKeys = new Set<string>();
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return null;
    }
    const record = entry as Record<string, unknown>;
    const key = typeof record.key === 'string' ? record.key.trim() : '';
    const installDir = typeof record.installDir === 'string' ? record.installDir.trim() : '';
    const filePath = typeof record.path === 'string' ? record.path.trim() : '';
    if (!key || !installDir || !filePath || seenKeys.has(key)) {
      return null;
    }
    seenKeys.add(key);
    items.push({ key, installDir, path: filePath });
  }
  return items;
}

/**
 * 校验单个条目并解析为组合资源（与 pluginClientFile.resolvePluginClientFile 同口径）
 *
 * @param item 条目
 * @param winId 调用窗口 id（项目插件根按窗口解析）
 * @returns 组合资源；不合法为 null
 */
async function resolveComboResource(item: ComboItemSpec, winId: string | undefined): Promise<ComboResourceInput | null> {
  const resolvedInstall = path.resolve(item.installDir);
  const userRoot = getUserPluginsRoot();
  const projectRoot = await getProjectPluginsRoot(winId);
  const roots = [userRoot, projectRoot].filter((root): root is string => Boolean(root));
  // info 安装目录必须位于用户/项目插件根或已挂载 bundle 行包目录内（同 pluginClientFile）
  const insideRoot =
    roots.some((root) => isPathInsideRoot(resolvedInstall, root)) ||
    listBundleRowPackageDirs().some((dir) => path.resolve(dir) === resolvedInstall);
  if (!insideRoot) {
    return null;
  }
  const target = path.resolve(resolvedInstall, item.path);
  // info 相对路径不得逃出插件目录；只放行脚本扩展名
  if (!isPathInsideRoot(target, resolvedInstall)) {
    return null;
  }
  if (!ALLOWED_CLIENT_EXTENSIONS.has(path.extname(target).toLowerCase())) {
    return null;
  }
  const rev = readEntryFileState(target).state.rev;
  return {
    id: item.key,
    absolutePath: target,
    // info rev 用入口当前工件三元组重算（查询里带的 rev 仅寻址比对语义）
    ...(rev ? { rev } : {}),
  };
}

/** GET /ide/plugin/combo?items=<base64url JSON>&yunaWinId=<窗口 id> */
export default async function (props: Props): Promise<void> {
  const req = props.requestBody;
  const res = props.responseBody;
  // info 加固：仅接受本机回环 Host（同 pluginClientFile，阻断 DNS rebinding 读源码）
  if (!isLoopbackHost(req.headers.host)) {
    res.status(403).json({ ok: false, error: 'forbidden-host' });
    return;
  }
  const itemsRaw = queryString(req.query.items);
  const winId = queryString(req.query.yunaWinId) ?? undefined;
  const items = itemsRaw ? parseComboItems(itemsRaw) : null;
  if (!items) {
    res.status(400).json({ ok: false, error: 'invalid-query' });
    return;
  }
  const resources: ComboResourceInput[] = [];
  for (const item of items) {
    const resource = await resolveComboResource(item, winId);
    if (!resource) {
      res.status(403).json({ ok: false, error: `path-rejected: ${item.key}` });
      return;
    }
    resources.push(resource);
  }
  try {
    // info 组合脚本按入口集合 + 各入口文件戳缓存：命中直接复用，任一入口变化自动重拼
    const comboCacheKey = resources
      .map((resource) => `${resource.id}\u0001${getNormalizedDirKey(resource.absolutePath)}`)
      .join('\u0002');
    const stamp = buildFilesStamp(resources.map((resource) => resource.absolutePath));
    const cached = getStampedValue(getComboScriptCacheMap(), comboCacheKey, stamp);
    const result =
      cached?.value ??
      composeComboScript(resources, (absolutePath) => readStampedFileSource(absolutePath).source);
    if (!cached) {
      setStampedValue(getComboScriptCacheMap(), comboCacheKey, stamp, {
        script: result.script,
        rev: result.rev,
      });
    }
    const etag = buildPluginClientContentEtag(`${stamp}\u0003${result.rev}`);
    // info 组合内容随任一入口变化翻新：no-store 由渲染层按 rev 键自缓存，端点不缓存
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('ETag', etag);
    const ifNoneMatch = matchesIfNoneMatch(req.headers['if-none-match'], etag);
    if (result.rev) {
      res.setHeader('X-Combo-Rev', result.rev);
    }
    if (ifNoneMatch) {
      res.status(304).end();
      return;
    }
    if (req.method === 'HEAD') {
      res.status(200).end();
      return;
    }
    res.status(200).send(result.script);
  } catch (error) {
    res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}
