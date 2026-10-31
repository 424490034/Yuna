// info 审批目标键派生：内部 URL 归一、文件系统键归一、递归搜索树键与公网 URL 豁免
// info 会话审批记忆与搜索根键共用；所有键为不透明串，仅用于相等比较，不对外展示

import * as fs from 'node:fs';
import * as path from 'node:path';

import { IdeUrlRouter } from '../../ide/chat/ideUrlRouterCore';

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
