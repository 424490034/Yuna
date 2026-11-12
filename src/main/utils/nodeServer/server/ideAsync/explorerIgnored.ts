/**
 * 资源管理器 .gitignore 忽略标记查询（按目录批量 check-ignore + 短 TTL 缓存）。
 *
 * 忽略项不在后台过滤，只返回 ignored 标记供前端置灰；
 * 目录展开时按当前目录条目批量查询，避免全仓库扫描。
 */

import { runGit } from './gitRunCore';
import { CHECK_IGNORE_BATCH_SIZE, chunkPaths, parseCheckIgnoreLines } from './gitIgnoreCore';

/** 忽略标记缓存有效期（ms）：兼顾 .gitignore 编辑后的及时性与重复展开开销 */
const IGNORE_CACHE_TTL_MS = 2000;
/** 缓存条目上限（防长会话无限增长） */
const IGNORE_CACHE_MAX_ENTRIES = 200;

/** 缓存项：命中忽略规则的条目名集合 */
type IgnoreCacheEntry = { expiresAt: number; ignored: ReadonlySet<string> };

/** 目录级忽略标记缓存（key = 绝对目录 + 条目名清单） */
const ignoreCache = new Map<string, IgnoreCacheEntry>();

/** 构造缓存键 */
function cacheKey(dirAbs: string, names: readonly string[]): string {
  return `${dirAbs}\u0000${names.join('\u0001')}`;
}

/** 写入缓存并裁剪超限旧项（Map 迭代顺序即插入顺序） */
function writeCache(key: string, ignored: ReadonlySet<string>): void {
  ignoreCache.set(key, { expiresAt: Date.now() + IGNORE_CACHE_TTL_MS, ignored });
  while (ignoreCache.size > IGNORE_CACHE_MAX_ENTRIES) {
    const first = ignoreCache.keys().next();
    if (first.done) {
      break;
    }
    ignoreCache.delete(first.value);
  }
}

/**
 * 查询目录条目中命中 .gitignore 的名称集合。
 * @param dirAbs 当前目录绝对路径（作为 git 命令 cwd）
 * @param names 当前目录条目名
 * @param rootKey 根键（日志分组用）
 */
export async function collectIgnoredNames(
  dirAbs: string,
  names: readonly string[],
  rootKey: string,
): Promise<ReadonlySet<string>> {
  if (names.length === 0) {
    return new Set();
  }
  const key = cacheKey(dirAbs, names);
  const cached = ignoreCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.ignored;
  }
  const ignored = new Set<string>();
  for (const batch of chunkPaths([...names], CHECK_IGNORE_BATCH_SIZE)) {
    // info check-ignore 命中时退出码 0，无命中时退出码 1：两种结果都读 stdout
    // info 命令行传参不支持 -z（需 --stdin），用默认换行分隔输出
    const result = await runGit(dirAbs, ['check-ignore', '--', ...batch], {
      rootKey,
      silent: true,
    });
    if (result.exitCode !== null && result.exitCode > 1) {
      continue;
    }
    for (const hit of parseCheckIgnoreLines(result.stdout)) {
      ignored.add(hit);
    }
  }
  writeCache(key, ignored);
  return ignored;
}

/** 清空忽略缓存（测试用） */
export function clearExplorerIgnoredCache(): void {
  ignoreCache.clear();
}
