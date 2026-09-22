// info ideReadFileCache — read_file 结果指纹缓存（LRU + mtime/size 双校验）
// info 推测执行思想落地（借鉴 oh-my-pi speculative-execution 的 effect 指纹 + 结果复用形态）：
// info - 系统提示强制 edit_file 前重读目标文件，同一文件在相邻 step 被反复全文读取；
// info - 指纹（mtime+size）未变时复用缓存文本，省去重复 IO 与编码嗅探；文件变更自动回源；
// info - 缓存为纯读加速：未命中/校验失败一律回退原始读取路径，正确性不依赖缓存；
// info - write_file/edit_file 写成功后主动失效对应条目（双保险），外部进程修改由指纹校验兜底。

import { readTextFileSyncWithMetadata } from '../../core/textEncoding';

/** 缓存条目上限（LRU 淘汰；超 2MB 文件本就被 read_file 拒读，不会入缓存） */
const CACHE_MAX_ENTRIES = 64;

/** 缓存条目：全文文本 + 指纹（修改时间毫秒 + 字节大小） */
interface CachedFileText {
  // info 全文解码文本（read_file 渲染分页的数据源）
  text: string;
  // info 指纹：stat.mtimeMs
  mtimeMs: number;
  // info 指纹：stat.size
  size: number;
}

/** 模块级缓存（跨对话轮共享；Map 插入序近似 LRU，命中即重插尾部） */
const cacheByAbsPath = new Map<string, CachedFileText>();

/**
 * 读取文件全文（带指纹缓存）：stat 指纹命中复用缓存文本，未命中/变更回源并写缓存
 * @param abs 文件绝对路径（调用方已完成白名单/大小上限校验）
 * @param stat 调用方已获取的 stat 指纹（mtimeMs/size）
 * @returns 全文文本（仅含 text 字段；调用方只消费 text）
 */
export function readFileTextWithFingerprintCache(
  abs: string,
  stat: { mtimeMs: number; size: number },
): { text: string } {
  const cached = cacheByAbsPath.get(abs);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    // info LRU 触碰：重插到 Map 尾部保持近期活跃
    cacheByAbsPath.delete(abs);
    cacheByAbsPath.set(abs, cached);
    // info 命中路径同样登记"已读当前版本"（防 seen 表与文本缓存条数不一致时重读仍被编辑门拒绝）
    markFileSeen(abs, stat);
    return { text: cached.text };
  }
  // info 回源读取（含编码嗅探），成功后写缓存并淘汰最旧条目
  const meta = readTextFileSyncWithMetadata(abs);
  cacheByAbsPath.delete(abs);
  cacheByAbsPath.set(abs, {
    text: meta.text,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
  });
  while (cacheByAbsPath.size > CACHE_MAX_ENTRIES) {
    const oldest = cacheByAbsPath.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    cacheByAbsPath.delete(oldest);
  }
  // info 无论命中或回源，登记"模型已读过该版本"（seen 表独立于文本缓存，防 LRU 淘汰误伤编辑校验）
  markFileSeen(abs, stat);
  return { text: meta.text };
}

/** seen 登记条目上限（小条目仅指纹，远大于文本缓存的 64 条即可覆盖长会话） */
const SEEN_MAX_ENTRIES = 512;

/** seen 登记表：模型经 read_file 读过（或写工具写成功）的文件版本指纹 */
const seenFingerprintByAbs = new Map<string, { mtimeMs: number; size: number }>();

/**
 * 登记"模型已见过文件的该版本"（read_file 读取后 / write_file、edit_file 写成功后调用）
 * @param abs 文件绝对路径
 * @param stat 该版本的 stat 指纹
 */
export function markFileSeen(
  abs: string,
  stat: { mtimeMs: number; size: number },
): void {
  seenFingerprintByAbs.delete(abs);
  seenFingerprintByAbs.set(abs, { mtimeMs: stat.mtimeMs, size: stat.size });
  while (seenFingerprintByAbs.size > SEEN_MAX_ENTRIES) {
    const oldest = seenFingerprintByAbs.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    seenFingerprintByAbs.delete(oldest);
  }
}

/**
 * 校验模型是否读过文件的当前版本（edit_file 防过期编辑门，与 omp enforceSeenLines 一致）
 * @param abs 文件绝对路径
 * @param stat 当前 stat 指纹
 * @returns true 已读过当前版本（或写工具刚写过）；false 未读过/已过期/从未读取
 */
export function hasSeenCurrentVersion(
  abs: string,
  stat: { mtimeMs: number; size: number },
): boolean {
  const seen = seenFingerprintByAbs.get(abs);
  return (
    seen !== undefined &&
    seen.mtimeMs === stat.mtimeMs &&
    seen.size === stat.size
  );
}

/**
 * 主动失效缓存条目（write_file/edit_file 写成功后调用）
 * @param abs 文件绝对路径
 */
export function invalidateCachedFileText(abs: string): void {
  cacheByAbsPath.delete(abs);
}
