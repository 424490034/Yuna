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
} from '../../../aiRuntime/ide/plugins/pluginClientRuntimeCache';
import { composeComboScript, computeComboRev, type ComboResourceInput } from '../../../aiRuntime/ide/plugins/pluginClientComboCore';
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
  /** 入口内容修订号（URL 寻址携带；缺省不校验） */
  rev?: string;
}

/** 组合资源解析结果 */
type ComboResolveResult =
  | { kind: 'ok'; resource: ComboResourceInput }
  | { kind: 'rejected' }
  | { kind: 'rev-mismatch' };

/** 组合脚本缓存条目上限 */
const MAX_COMBO_CACHE_ENTRIES = 64;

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
    const rev = typeof record.rev === 'string' && record.rev.trim() ? record.rev.trim() : undefined;
    if (!key || !installDir || !filePath || seenKeys.has(key)) {
      return null;
    }
    seenKeys.add(key);
    items.push({ key, installDir, path: filePath, ...(rev ? { rev } : {}) });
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
async function resolveComboResource(item: ComboItemSpec, winId: string | undefined): Promise<ComboResolveResult> {
  const resolvedInstall = path.resolve(item.installDir);
  const userRoot = getUserPluginsRoot();
  const projectRoot = await getProjectPluginsRoot(winId);
  const roots = [userRoot, projectRoot].filter((root): root is string => Boolean(root));
  // info 安装目录必须位于用户/项目插件根或已挂载 bundle 行包目录内（同 pluginClientFile）
  const insideRoot =
    roots.some((root) => isPathInsideRoot(resolvedInstall, root)) ||
    listBundleRowPackageDirs().some((dir) => path.resolve(dir) === resolvedInstall);
  if (!insideRoot) {
    return { kind: 'rejected' };
  }
  const target = path.resolve(resolvedInstall, item.path);
  // info 相对路径不得逃出插件目录；只放行脚本扩展名
  if (!isPathInsideRoot(target, resolvedInstall)) {
    return { kind: 'rejected' };
  }
  if (!ALLOWED_CLIENT_EXTENSIONS.has(path.extname(target).toLowerCase())) {
    return { kind: 'rejected' };
  }
  const rev = readEntryFileState(target).state.rev;
  // info 内容寻址：请求携带 rev 且与当前入口 rev 不一致时拒绝服务新字节
  if (item.rev && rev && item.rev !== rev) {
    return { kind: 'rev-mismatch' };
  }
  return {
    kind: 'ok',
    resource: {
      id: item.key,
      absolutePath: target,
      ...(rev ? { rev } : {}),
    },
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
    const resolved = await resolveComboResource(item, winId);
    if (resolved.kind === 'rejected') {
      res.status(403).json({ ok: false, error: `path-rejected: ${item.key}` });
      return;
    }
    if (resolved.kind === 'rev-mismatch') {
      res.status(409).json({ ok: false, error: `rev-mismatch: ${item.key}` });
      return;
    }
    resources.push(resolved.resource);
  }
  try {
    // info 组合脚本按入口集合 + 各入口文件戳缓存：命中直接复用，任一入口变化自动重拼
    const comboCacheKey = resources
      .map((resource) => `${resource.id}\u0001${getNormalizedDirKey(resource.absolutePath)}`)
      .join('\u0002');
    const stamp = buildFilesStamp(resources.map((resource) => resource.absolutePath));
    const cached = getStampedValue(getComboScriptCacheMap(), comboCacheKey, stamp);
    // info 组合 rev 由各入口当前 rev 计算（含缓存命中路径），供响应头与渲染层校验
    const comboRev = computeComboRev(resources.map((resource) => [resource.id, resource.rev] as const)) ?? '';
    const etag = buildPluginClientContentEtag(`${stamp}\u0003${comboRev}`);
    // info 组合内容随任一入口变化翻新：no-cache 协商（未变 304），不缓存新字节
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('ETag', etag);
    if (comboRev) {
      res.setHeader('X-Combo-Rev', comboRev);
    }
    if (matchesIfNoneMatch(req.headers['if-none-match'], etag)) {
      res.status(304).end();
      return;
    }
    if (req.method === 'HEAD') {
      res.status(200).end();
      return;
    }
    if (cached) {
      res.status(200).send(cached.value.script);
      return;
    }
    const result = composeComboScript(resources, (absolutePath) => readStampedFileSource(absolutePath).source);
    // info 组合脚本缓存有界：超过上限淘汰最早写入条目
    const comboCache = getComboScriptCacheMap();
    comboCache.set(comboCacheKey, { stamp, value: { script: result.script, rev: result.rev } });
    while (comboCache.size > MAX_COMBO_CACHE_ENTRIES) {
      const oldestKey = comboCache.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      comboCache.delete(oldestKey);
    }
    res.status(200).send(result.script);
  } catch (error) {
    res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}
