/**
 * threadRegistryRecoveryCore — 会话线程注册表恢复（纯逻辑）
 *
 * 背景：重置/清理操作可能删掉会话线程注册表（快照），而消息权威 JSONL 仍在磁盘。
 * 本模块把磁盘扫描结果映射为可登记的线程摘要（不写任何存储，写回由宿主完成）：
 * - 只收录顶层会话（跳过子代理转录与顾问转录）；
 * - 标题缺省回退「恢复的会话」；损坏 header 回退文件名 id；
 * - 去重以 threadId 为准（已登记的线程不重复产出）。
 */
import { scanSessionStore } from './sessionStoreScanner';
import { readSessionHeader } from './sessionJsonlCore';

/** 恢复产出的线程摘要（字段取 IdeChatThread 注册表所需的最小子集） */
export interface RecoveredThreadSummary {
  /** 线程 id */
  id: string;
  /** 标题（header 缺失时回退缺省文案） */
  title: string;
  /** 创建时间（header 毫秒） */
  createdAt: number;
  /** 最近修改时间（文件 mtime 毫秒） */
  updatedAt: number;
  /** 工作区键（JSONL header；untitled 桶为空） */
  workspaceKey: string;
  /** 消息记录条数（message/custom_message entry 计数，未知为 0） */
  previewCount: number;
}

/** 缺省恢复标题 */
const RECOVERED_TITLE = '恢复的会话';

/**
 * 从会话存储根扫描磁盘 JSONL 并产出待登记线程摘要
 *
 * @param root 会话存储根（userData/yuna-sessions）
 * @param existingThreadIds 已登记线程 id 集合（命中即跳过）
 * @returns 未登记线程的摘要列表（按最近修改倒序）
 */
export async function collectRecoveredThreads(
  root: string,
  existingThreadIds: ReadonlySet<string>,
): Promise<RecoveredThreadSummary[]> {
  const scanned = await scanSessionStore(root);
  const recovered: RecoveredThreadSummary[] = [];
  const seen = new Set<string>();
  for (const item of scanned) {
    // info 已登记线程不重复恢复；同 id 多文件（续写副本）只取首个
    if (existingThreadIds.has(item.threadId) || seen.has(item.threadId)) {
      continue;
    }
    seen.add(item.threadId);
    // info 工作区键优先取 header 原文（身份键 folder:/untitled:/file: 或历史裸路径）；
    // info header 缺失/损坏时由 untitled 桶回推为空（无工作区归属）
    let workspaceKey = '';
    try {
      const header = await readSessionHeader(item.file);
      if (header && !header.damaged && header.workspaceKey && header.workspaceKey !== 'untitled') {
        workspaceKey = header.workspaceKey;
      }
    } catch {
      // info header 读取失败按无工作区处理
    }
    recovered.push({
      id: item.threadId,
      title: item.meta.title?.trim() || RECOVERED_TITLE,
      createdAt: item.meta.lastActiveAt,
      updatedAt: item.updatedAt,
      workspaceKey,
      previewCount: 0,
    });
  }
  recovered.sort((left, right) => right.updatedAt - left.updatedAt);
  return recovered;
}
