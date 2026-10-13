/**
 * readLoopGuardCore — read_file 重复读取环路提示纯核心（洋葱圈 Core 层）
 * ：会话级 tracker 记录同路径最近几次读取输出的指纹，
 * 连续相同达到阈值即在结果尾部注入「重读无意义」指引——
 * 防弱模型对同一文件反复全量重读烧 token（缓存省 IO 但不破环，本层破环）。
 */

/** 连续相同输出次数阈值（达到即注入指引） */
export const READ_LOOP_THRESHOLD = 3;

/** 指引文本（注入在 read 结果尾部） */
export const READ_LOOP_NOTICE =
  '[notice: the last 3 reads of this file returned identical output — re-reading will not change anything. ' +
  'Use a narrower offset/limit window, grep for the specific content, or apply edit_file directly.]';

/** FNV-1a 32 位指纹（纯函数；输出文本级比对用，非安全哈希） */
export function fnv1aHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** 每线程/每路径的连续相同输出记录（ThreadKey → path → 指纹游标） */
interface LoopCursor {
  lastHash: number;
  consecutive: number;
}

/**
 * 重读环路 tracker（实例由调用方按线程持有，跨该线程轮次存活）：
 * record 输出指纹并返回指引（连续相同达阈值时注入一次，之后继续静默计数——
 * 内容变化即重置游标）。
 */
export class ReadLoopTracker {
  private readonly cursors = new Map<string, LoopCursor>();

  /**
   * 记录一次读取并判定是否注入环路提示
   * @param threadKey 线程隔离键
   * @param relPath 读取路径（同路径不同 selector 视为不同窗口？——IDE 按输出指纹判定，此处按 path 聚合）
   * @param outputText 本次读取的完整输出文本
   */
  record(threadKey: string, relPath: string, outputText: string): string | null {
    const key = `${threadIdOf(threadKey)}\u0000${relPath}`;
    const hash = fnv1aHash(outputText);
    const cursor = this.cursors.get(key);
    if (!cursor || cursor.lastHash !== hash) {
      this.cursors.set(key, { lastHash: hash, consecutive: 1 });
      return null;
    }
    cursor.consecutive += 1;
    return cursor.consecutive >= READ_LOOP_THRESHOLD ? READ_LOOP_NOTICE : null;
  }

  /** 清空线程记录（线程删除联动；防长会话表膨胀） */
  disposeThread(threadKey: string): void {
    const prefix = `${threadIdOf(threadKey)}\u0000`;
    for (const key of this.cursors.keys()) {
      if (key.startsWith(prefix)) {
        this.cursors.delete(key);
      }
    }
  }
}

/** 线程键规整（空值归一为单例键，防 undefined 组合键漂移） */
function threadIdOf(threadKey: string): string {
  return threadKey || '(no-thread)';
}
