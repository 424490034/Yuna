/**
 * pluginClientManifestCore — 插件客户端入口声明的解析（纯核心，无 IO）。
 *
 * 清单里 `client` 段声明插件 UI 的入口与要挂载的槽位：
 *   "client": { "entry": "dist/client.js", "slots": ["chat.composer.above"] }
 *
 * 宿主据此计算源码分发地址（nodeServer /ide/plugin/file），渲染层再 fetch → Blob → import。
 *
 * 口径：
 *   - entry 必须是插件内相对路径（不得绝对路径、不得越级）
 *   - slots 只保留非空字符串，去重；空数组视为「不限制槽位」由注册期校验
 *   - 无 client 段或 entry 非法时返回 null（纯后端插件不参与 UI 挂载）
 */
import { statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

/** 客户端声明（归一后） */
export interface PluginClientDeclaration {
  /** 插件内相对入口路径（POSIX 风格） */
  entry: string;
  /** 声明要挂载的槽位 id（可能为空数组） */
  slots: string[];
  /**
   * 官方 dsh.client.inject 包名依赖边（官方 dsh-package-manifest：informational
   * package-name dependencies，NOT Cordis service injection）。宿主消费语义：
   * 渲染层按此把官方 client 模块排入共享依赖表（到达顺序），模块图求值前可见
   */
  inject?: string[];
  /** 官方 dsh.client.external：精确模块表请求（含 <pkg>/client 子路径） */
  external?: string[];
  /** 官方 dsh.client.immediately：一阶段预取（bundle 引导层） */
  immediately?: boolean;
  /**
   * 官方 dsh.client.isolation（ClientIsolation）：'script' | 'style' | 'scriptandstyle'
   * style 域 → 渲染层对该 bundle 的样式注入加 scoped 隔离；script 域宿主以告警降级
   * （渲染层无独立 JS Realm，主页面求值是既有安全边界）
   */
  isolation?: 'script' | 'style' | 'scriptandstyle';
}

/**
 * 判断相对路径是否安全（非绝对、无越级）
 *
 * @param candidate 原始路径
 * @returns 是否可作为插件内相对路径
 */
function isSafeRelativeEntry(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed || isAbsoluteLike(trimmed)) {
    return false;
  }
  return !trimmed.split(/[/\\]/).some((segment) => segment === '..');
}

/**
 * 判定路径是否为绝对路径形态（含 Windows 盘符与 UNC，避免依赖平台 path 实现）
 *
 * @param candidate 路径
 * @returns 是否绝对路径
 */
function isAbsoluteLike(candidate: string): boolean {
  return candidate.startsWith('/') || candidate.startsWith('\\') || /^[a-zA-Z]:[/\\]/.test(candidate);
}

/**
 * 解析插件客户端声明
 *
 * @param raw 清单 client 段原始值
 * @returns 归一后的声明；不可用时 null
 */
export function parsePluginClientDeclaration(raw: unknown): PluginClientDeclaration | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const entryRaw = typeof record.entry === 'string' ? record.entry : '';
  if (!isSafeRelativeEntry(entryRaw)) {
    return null;
  }
  // info 统一为 POSIX 分隔：URL 查询与静态分发都按正斜杠处理
  const entry = entryRaw.trim().replace(/\\/g, '/');
  const slotsRaw = Array.isArray(record.slots) ? record.slots : [];
  const seen = new Set<string>();
  const slots: string[] = [];
  for (const item of slotsRaw) {
    if (typeof item !== 'string') {
      continue;
    }
    const slotId = item.trim();
    if (!slotId || seen.has(slotId)) {
      continue;
    }
    seen.add(slotId);
    slots.push(slotId);
  }
  // info 官方 dsh.client 四字段（inject/external/immediately）：字符串数组归一去重
  const inject = normalizeStringList(record.inject);
  const external = normalizeStringList(record.external);
  const immediately = record.immediately === true;
  // info 官方 dsh.client.isolation（U-isolation）：合法枚举才透传，非法值丢弃不抛错
  const isolationRaw = record.isolation;
  const isolationValid =
    isolationRaw === 'script' || isolationRaw === 'style' || isolationRaw === 'scriptandstyle';
  return {
    entry,
    slots,
    ...(inject.length > 0 ? { inject } : {}),
    ...(external.length > 0 ? { external } : {}),
    ...(immediately ? { immediately } : {}),
    ...(isolationValid ? { isolation: isolationRaw as PluginClientDeclaration['isolation'] } : {}),
  };
}

/**
 * 去掉 exports 目标路径的 ./ 前缀
 *
 * @param target 导出目标路径
 * @returns 净化后的相对路径
 */
function stripClientExportPrefix(target: string): string {
  return target.trim().replace(/^\.\//, '');
}

/**
 * 解析包清单声明的客户端入口（显式 dsh.client.entry 优先，其次 exports["./client"] 默认目标）
 *
 * @param manifest 包清单原始值
 * @returns 客户端入口相对路径；未声明为 undefined
 */
export function resolveDshClientEntryFromPackage(manifest: unknown): string | undefined {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return undefined;
  }
  const record = manifest as Record<string, unknown>;
  const dsh = record.dsh;
  const dshClient =
    dsh && typeof dsh === 'object' && !Array.isArray(dsh)
      ? (dsh as Record<string, unknown>).client
      : undefined;
  if (dshClient && typeof dshClient === 'object' && !Array.isArray(dshClient)) {
    const explicit = (dshClient as Record<string, unknown>).entry;
    if (typeof explicit === 'string' && explicit.trim()) {
      return explicit;
    }
  }
  const exportsField = record.exports;
  if (!exportsField || typeof exportsField !== 'object' || Array.isArray(exportsField)) {
    return undefined;
  }
  const clientExport = (exportsField as Record<string, unknown>)['./client'];
  if (typeof clientExport === 'string') {
    return stripClientExportPrefix(clientExport);
  }
  if (clientExport && typeof clientExport === 'object' && !Array.isArray(clientExport)) {
    const clientRecord = clientExport as Record<string, unknown>;
    // info 条件导出按官方解析优先级取 browser → import → default，跳过 types 声明
    for (const condition of ['browser', 'import', 'default']) {
      const target = clientRecord[condition];
      if (typeof target === 'string' && target.trim()) {
        return stripClientExportPrefix(target);
      }
    }
  }
  return undefined;
}

/**
 * 解析 dsh 官方客户端入口（带文件存在性兜底）
 *
 * 生态插件存在多种客户端入口形态：显式 dsh.client.entry、exports["./client"] 条件导出，
 * 以及仅用 main 指向的 legacy 包。前者均可由包清单静态解析；后两者须在包目录内按
 * 「声明入口 → plugin/client.js → lib/client.js」顺序探测实际文件，避免把不存在的
 * 缺省入口下发到渲染层造成 404。
 *
 * @param manifest 包清单原始值
 * @param packageDir 包目录绝对路径（探测文件存在性用）
 * @returns 实际存在的客户端入口相对路径；均缺失为 undefined
 */
export function resolveDshClientEntryForPackage(
  manifest: unknown,
  packageDir: string,
): string | undefined {
  const declared = resolveDshClientEntryFromPackage(manifest);
  if (declared) {
    return declared;
  }
  const candidates = ['plugin/client.js', 'lib/client.js'];
  const record =
    manifest && typeof manifest === 'object' && !Array.isArray(manifest)
      ? (manifest as Record<string, unknown>)
      : null;
  const mainField = typeof record?.main === 'string' ? record.main.trim().replace(/\\/g, '/') : '';
  // info main 指向 client 入口的 legacy 包作为候选首位（需以 client 命名，宿主入口 index.js 不得当客户端）
  if (mainField && /(^|\/)client(\.[cm]?js)?$/i.test(mainField)) {
    candidates.unshift(stripClientExportPrefix(mainField));
  }
  for (const candidate of candidates) {
    try {
      if (statSync(path.join(packageDir, candidate)).isFile()) {
        return candidate;
      }
    } catch {
      // info 候选文件不存在时继续探测下一个
    }
  }
  return undefined;
}

/**
 * 归一字符串数组字段（官方 dsh.client.inject/external 契约面）
 *
 * @param raw 原始值
 * @returns 非空字符串去重清单
 */
function normalizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue;
    }
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/**
 * 计算插件工件内容修订号（官方 artifactRevision 语义）
 *
 * 官方 dsh-client-modules 的 rev = framedHash('plugin-artifact',
 * [mtimeMs, ctimeMs, size])：sha1 按域分隔后截 12 位 hex。宿主采用同一三元组
 * 口径，文件任何可执行变化（内容/重建/大小）都会翻新 rev，驱动渲染层缓存失效。
 *
 * @param filePath 入口文件绝对路径
 * @returns 12 位 hex 修订号；stat 失败为 undefined（URL 回退恒定键）
 */
export function computePluginArtifactRev(filePath: string): string | undefined {
  try {
    const stat = statSync(filePath);
    const hash = createHash('sha1');
    hash.update('plugin-artifact');
    hash.update('\0');
    const parts = [String(stat.mtimeMs), String(stat.ctimeMs), String(stat.size)];
    for (const part of parts) {
      hash.update(`${String(Buffer.byteLength(part))}:`);
      hash.update(part);
    }
    return hash.digest('hex').slice(0, 12);
  } catch {
    return undefined;
  }
}

/**
 * 构造插件客户端源码分发地址
 *
 * rev 参数采用 artifactRevision 口径（mtime+ctime+size 的 sha1 截 12 hex，U6 全套）：
 * 文件更新后 URL 变化，渲染层模块缓存按 URL 键自然失效（Blob 重求值），无需手动
 * 清缓存；stat 失败（极端竞态）时省略 rev，回退恒定 URL（缓存命中语义不变）。
 *
 * @param params 基址、安装目录、入口与调用窗口 id
 * @returns http(s) 源码地址；参数不合法为 null
 */
export function buildPluginClientEntryUrl(params: {
  /** nodeServer 基址（如 http://127.0.0.1:14520） */
  baseUrl: string;
  /** 插件安装目录 */
  installDir: string;
  /** 插件内入口相对路径 */
  entry: string;
  /** 调用窗口 id（项目插件根按窗口解析） */
  yunaWinId?: string;
}): string | null {
  const base = params.baseUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) {
    return null;
  }
  const entry = params.entry.trim().replace(/\\/g, '/');
  if (!entry) {
    return null;
  }
  // info rev = 官方 artifactRevision 等价（mtime+ctime+size sha1 截 12 hex；U6 全套）
  const rev = computePluginArtifactRev(path.join(params.installDir, entry));
  const query = new URLSearchParams({
    installDir: params.installDir,
    path: entry,
    ...(params.yunaWinId ? { yunaWinId: params.yunaWinId } : {}),
    ...(rev ? { rev } : {}),
  });
  return `${base}/ide/plugin/file?${query.toString()}`;
}
