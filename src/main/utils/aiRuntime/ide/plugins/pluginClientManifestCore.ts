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

/** 客户端声明（归一后） */
export interface PluginClientDeclaration {
  /** 插件内相对入口路径（POSIX 风格） */
  entry: string;
  /** 声明要挂载的槽位 id（可能为空数组） */
  slots: string[];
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
  return { entry, slots };
}

/**
 * 构造插件客户端源码分发地址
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
  const query = new URLSearchParams({
    installDir: params.installDir,
    path: entry,
    ...(params.yunaWinId ? { yunaWinId: params.yunaWinId } : {}),
  });
  return `${base}/ide/plugin/file?${query.toString()}`;
}
