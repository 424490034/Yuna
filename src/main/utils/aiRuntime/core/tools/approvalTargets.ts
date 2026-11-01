// info 审批目标键派生：内部 URL 归一、文件系统键归一、递归搜索树键与公网 URL 豁免
// info 会话审批记忆与搜索根键共用；所有键为不透明串，仅用于相等比较，不对外展示

import * as fs from 'node:fs';
import * as path from 'node:path';

import { IdeUrlRouter } from '../../ide/chat/ideUrlRouterCore';
import { expandTildePath } from '../../ide/chat/restrictedFolderCore';

// info 递归搜索树键前缀（\0 不可能出现在真实路径/URL 中，键天然不透明）
const APPROVAL_TREE_SEARCH_PREFIX = 'tree\0';

/**
 * 递归搜索树键：目录键加不透明前缀。
 * 递归搜索会读入子目录内容，超出单层目录授权范围，
 * 故以独立树键承载——目录授权不会误放行递归搜索，反之亦然。
 */
export function approvalTreeSearchKey(directoryKey: string): string {
  return `${APPROVAL_TREE_SEARCH_PREFIX}${directoryKey}`;
}

/**
 * 树键反查目录键：还原铸造该树键的目录键。
 * 非树键返回 undefined（目录受限判定等场景需要从树键还原作用目录）。
 */
export function approvalTreeSearchFolderKey(key: string): string | undefined {
  return key.startsWith(APPROVAL_TREE_SEARCH_PREFIX)
    ? key.slice(APPROVAL_TREE_SEARCH_PREFIX.length)
    : undefined;
}

/** 解析最深已存在祖先的 realpath（目标尚不存在时也可归一） */
function realpathThroughMissing(target: string): string {
  let current = path.resolve(target);
  const tail: string[] = [];
  for (;;) {
    try {
      const resolved = fs.realpathSync(current);
      return tail.length > 0 ? path.join(resolved, ...tail.reverse()) : resolved;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        return path.resolve(target);
      }
      tail.push(path.basename(current));
      current = parent;
    }
  }
}

/** 文件系统审批缓存键：绝对化 + symlink 解析 + Windows 大小写折叠 */
export function approvalCacheKeyForPath(target: string): string {
  const resolved = realpathThroughMissing(target);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * read/write/edit 目标文件键派生：绝对化 + symlink 穿越 + Windows 大小写折叠。
 * 三种入参形态（绝对路径 / 相对路径 / 缺失尾部）统一走同一归一，键与既有
 * 文件系统审批键完全同构（复用 approvalCacheKeyForPath，grant 可跨工具命中）。
 */
export function approvalKeyForFilePath(filePath: string): string {
  return approvalCacheKeyForPath(filePath);
}

/** 目录审批键：文件键 + 尾部分隔符（目录授权专属形态，与文件键天然不等） */
export function approvalDirectoryKey(directory: string): string {
  const key = approvalCacheKeyForPath(directory);
  return key.endsWith(path.sep) ? key : `${key}${path.sep}`;
}

/**
 * 内部 URL 归一：路由器 normalize + canHandle 命中时返回归一形态，
 * 未注册 scheme / 非 URL 返回 undefined（单斜杠别名 local:/x 一并归一为 local://x）。
 */
export function normalizeApprovalTargetUrl(input: string): string | undefined {
  const trimmed = input?.trim() ?? '';
  if (trimmed === '') {
    return undefined;
  }
  const router = IdeUrlRouter.instance();
  const normalized = router.normalize(trimmed);
  return router.canHandle(normalized) ? normalized : undefined;
}

// info 显式 http(s) scheme
const WEB_SCHEME_RE = /^https?:\/\//i;

// info 任意其它 scheme 前缀（含 Windows 盘符场景：交给内部路由/路径分支判定）
const OTHER_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

// info 无 scheme 的域名形态首段（www.example.com/docs）
const SCHEMELESS_HOST_RE = /^[\w-]+(\.[\w-]+)+(?=[:/]|$)/;

/** 可读公网 URL 判定：显式 http(s) 或无 scheme 域名形态（其余 scheme 不算可读 URL） */
export function isReadableWebUrl(value: string): boolean {
  if (WEB_SCHEME_RE.test(value)) {
    return true;
  }
  if (OTHER_SCHEME_RE.test(value)) {
    return false;
  }
  return SCHEMELESS_HOST_RE.test(value);
}

/**
 * 公网 URL 判定：公网主机免审、内网/回环按目标审。
 * 单标签主机与 .local/.localhost/.internal 保留后缀视为内网；
 * IPv4 保留/私有网段（0/10/127/224+、192.168、172.16-31、169.254、100.64-127）与
 * IPv6 回环/链路本地/唯一本地/v4-mapped 视为内网；其余为公网。
 */
export function isApprovalPublicUrl(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    // info 无 scheme 形态（www.example.com/docs）补 https 再解析
    try {
      host = new URL(`https://${url}`).hostname.toLowerCase();
    } catch {
      return false;
    }
  }
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  if (host.length === 0) {
    return false;
  }
  // info IPv6 字面量：回环/链路本地/唯一本地/v4-mapped 视为内网，其余公网
  // info （先于点号判定：IPv6 无点号，落在单标签内网分支会把公网 IPv6 误判为内网）
  if (host.includes(':')) {
    return !(
      host === '::1' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:')
    );
  }
  // info 内网名：单标签或保留本地后缀
  if (
    !host.includes('.') ||
    host.endsWith('.local') ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal')
  ) {
    return false;
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 0 || a === 10 || a === 127 || a >= 224) {
      return false;
    }
    if (a === 192 && b === 168) {
      return false;
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return false;
    }
    if (a === 169 && b === 254) {
      return false;
    }
    if (a === 100 && b >= 64 && b <= 127) {
      return false;
    }
    return true;
  }
  return true;
}

/**
 * 公网读豁免：目标键为公网 http(s)/无 scheme 域名形态 URL 时读取免审批。
 * isApprovalPublicUrl 判定的语义封装——生产接线于 searchApprovalTargets 的
 * 搜索根审批键派生（公网根不产键即跳过审批检查）；read 工具主链
 * （ideNativeTools read 分支 / executeInternalUrlRead）无审批决策点，
 * 未来 readTier 门接入读审批时可复用本判定。
 * 内网/回环/文件键/树键/内部 URL 均不豁免（返回 false）。
 */
export function shouldExemptPublicUrlRead(targetKey: string): boolean {
  return isReadableWebUrl(targetKey) && isApprovalPublicUrl(targetKey);
}

/**
 * 目标键是否指向真实文件：树键恒 false（不透明键，磁盘上无对应物）；
 * 内部 URL 与可读公网 URL 非文件；其余按 statSync 判定——
 * 目录为 false，文件为 true，尚不存在的路径按文件算（write 目标靠审批才存在）。
 */
export function approvalTargetNamesFile(target: string): boolean {
  // info 递归搜索树键是不透明键：磁盘上没有东西叫这个名字，永不为文件
  if (target.startsWith(APPROVAL_TREE_SEARCH_PREFIX)) {
    return false;
  }
  // info 已注册内部 URL 与可读公网 URL 不是文件
  if (normalizeApprovalTargetUrl(target) !== undefined || isReadableWebUrl(target)) {
    return false;
  }
  try {
    return !fs.statSync(target).isDirectory();
  } catch {
    return true;
  }
}

// info 目录列举扫描上限：超出后计数为下界，巨目录不会拖死审批提示
const APPROVAL_FOLDER_SCAN_LIMIT = 200;

/** 目录一层授权可达的内容：自身条目（最多 limit 条具名） */
export interface ApprovalFolderListing {
  /** 条目名（排序后，目录带尾斜杠），至多 limit 条 */
  readonly entries: readonly string[];
  /** 超出 limit 未具名的条目数 */
  readonly rest: number;
  readonly folders: number;
  readonly files: number;
  readonly total: number;
  /** 扫描在上限处停止，各计数为下界 */
  readonly truncated: boolean;
}

/**
 * 目录键一层内容列举（供审批提示展示「目录授权将放行什么」）：
 * 只列一层——目录授权就覆盖这么深；目录条目带尾斜杠（它们需各自审批）。
 * 异步读取并在 {@link APPROVAL_FOLDER_SCAN_LIMIT} 处截断，巨目录不阻塞事件循环；
 * 目录不可读返回 undefined。
 */
export async function approvalFolderListing(
  directory: string,
  limit: number,
): Promise<ApprovalFolderListing | undefined> {
  let handle: fs.Dir;
  try {
    handle = await fs.promises.opendir(directory);
  } catch {
    return undefined;
  }
  const scanned: string[] = [];
  let folders = 0;
  let total = 0;
  let truncated = false;
  try {
    for await (const entry of handle) {
      if (scanned.length >= APPROVAL_FOLDER_SCAN_LIMIT) {
        truncated = true;
        break;
      }
      const isFolder = entry.isDirectory();
      if (isFolder) {
        folders++;
      }
      total++;
      scanned.push(isFolder ? `${entry.name}/` : entry.name);
    }
  } catch {
    // info 中途读失败仍展示已列出的部分
  } finally {
    await handle.close().catch(() => {});
  }
  scanned.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const entries = scanned.slice(0, Math.max(0, limit));
  return { entries, rest: total - entries.length, folders, files: total - folders, total, truncated };
}

/** candidate 是否为 root 自身或其下级（键域内比较，兄弟前缀天然不误配） */
function isApprovalPathWithin(rootKey: string, candidateKey: string): boolean {
  const relative = path.relative(rootKey, candidateKey);
  if (relative === '') {
    return true;
  }
  // info `..name` 是下级不是逃逸：仅 `..` 段开头才离开 root
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

/**
 * 受限目录升级理由（按键比对）：目标键命中受限目录时返回提示理由，未命中返回 undefined。
 * 受限目录覆盖自身及全部下级；树键根在受限目录上方同样命中（递归会读入受限内容）；
 * 配置条目支持 ~ 与相对路径（相对条目按 cwd 解析，缺省进程 cwd）；
 * URL 类目标键（内部/公网）与目录无涉，恒 undefined。
 * @param key 审批目标键（文件键/目录键/树键）
 * @param restrictedFolders 受限目录配置条目
 * @param cwd 相对条目的解析基准（缺省进程 cwd）
 */
export function restrictedFolderReason(
  key: string,
  restrictedFolders: readonly string[],
  cwd?: string,
): string | undefined {
  if (restrictedFolders.length === 0) {
    return undefined;
  }
  // info 树键还原目录键并标记递归；非树键按原键单层判定
  const treeFolder = approvalTreeSearchFolderKey(key);
  const subjectKey = treeFolder ?? key;
  const recursive = treeFolder !== undefined;
  // info URL 类目标键不是绝对路径，与目录无涉
  if (!path.isAbsolute(subjectKey)) {
    return undefined;
  }
  const base = cwd ?? process.cwd();
  for (const entry of restrictedFolders) {
    if (typeof entry !== 'string' || entry.trim() === '') {
      continue;
    }
    // info 与配置同形态展示（未大小写折叠），键比对走同一归一
    const label = path.resolve(base, expandTildePath(entry.trim()));
    const folderKey = approvalCacheKeyForPath(label);
    if (
      isApprovalPathWithin(folderKey, subjectKey) ||
      (recursive && isApprovalPathWithin(subjectKey, folderKey))
    ) {
      return `受限目录：${label}`;
    }
  }
  return undefined;
}

/**
 * 单个工具目标 → 审批缓存键：
 * 内部 URL 取路由器归一形态；可读公网 URL 原文保留；
 * 其余按文件系统键（cwd 解析 + symlink 归一 + 大小写折叠）。
 * 空目标返回 undefined。
 */
export function approvalTargetKey(cwd: string, target: string): string | undefined {
  // info trim 仅用于空判定：文件名首尾空格是真实字节，不做去空白归一
  const trimmed = target.trim();
  if (trimmed === '') {
    return undefined;
  }
  const normalizedUrl = normalizeApprovalTargetUrl(trimmed);
  if (normalizedUrl !== undefined) {
    return normalizedUrl;
  }
  if (isReadableWebUrl(trimmed)) {
    return trimmed;
  }
  return approvalCacheKeyForPath(path.resolve(cwd, target));
}

/**
 * 从 URL 提取规则引擎匹配字段（写类规则按 path 字段做 glob/后缀匹配）。
 * 内部 URL 以归一形态入字段，未注册 scheme / 普通目标按原文（trim）保留。
 */
export function urlApprovalMatchFields(url: string): { path: string } {
  const trimmed = url?.trim() ?? '';
  const normalized = normalizeApprovalTargetUrl(trimmed);
  return { path: normalized ?? trimmed };
}
