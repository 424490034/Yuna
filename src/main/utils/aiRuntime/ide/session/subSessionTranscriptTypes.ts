/**
 * 子会话 / 顾问转录收集类型
 *
 * 口径：
 * - 键为相对线程目录的斜杠路径，父键为最近的已收集子会话；
 * - 损坏转录只上报，不影响其余可读转录；
 * - 树形结构由收集结果回读，节点键与转录键一致。
 */

import type { SubSessionTree } from './subSessionTreeTypes';

/** 转录来源种类 */
export type SubSessionTranscriptKind = 'subagent' | 'advisor';

/** 转录文件格式 */
export type SubSessionTranscriptFormat = 'jsonl' | 'markdown';

/** 转录头信息 */
export interface SubSessionTranscriptHeader {
  /** 会话线程 id */
  threadId: string;
  /** 标题 */
  title?: string;
  /** 工作区键 */
  workspaceKey?: string;
  /** 创建时间（毫秒） */
  createdAt?: number;
}

/** 单条转录记录 */
export interface SubSessionTranscriptRecord {
  /** 相对线程目录的斜杠键 */
  key: string;
  /** 转录 id（文件名去后缀） */
  agentId: string;
  /** 父转录键（根为 null） */
  parentKey: string | null;
  /** 来源种类 */
  kind: SubSessionTranscriptKind;
  /** 文件格式 */
  format: SubSessionTranscriptFormat;
  /** 转录文件绝对路径 */
  filePath: string;
  /** 转录头（markdown 无头时为 null） */
  header: SubSessionTranscriptHeader | null;
  /** 可读 entry 条数 */
  entryCount: number;
  /** 末条 entry id */
  leafId?: string;
  /** 是否已被显式停止（存在墓碑标记） */
  aborted: boolean;
  /** 损坏行数 */
  malformedRecords: number;
}

/** 损坏转录原因 */
export type SubSessionTranscriptUnreadableReason = 'invalid-header' | 'read-failed';

/** 损坏转录上报 */
export interface SubSessionTranscriptUnreadable {
  /** 转录键 */
  key: string;
  /** 转录文件绝对路径 */
  filePath: string;
  /** 原因 */
  reason: SubSessionTranscriptUnreadableReason;
  /** 可读补充说明 */
  detail?: string;
}

/** 收集结论 */
export interface SubSessionTranscriptCollection {
  /** 线程 id */
  threadId: string;
  /** 转录目录绝对路径 */
  directory: string;
  /** 转录记录（按键稳定排序） */
  records: SubSessionTranscriptRecord[];
  /** 回读出的树 */
  tree: SubSessionTree;
  /** 损坏转录 */
  unreadable: SubSessionTranscriptUnreadable[];
  /** 损坏行总数 */
  malformedRecords: number;
}

/** 收集入参 */
export interface CollectSubSessionTranscriptsInput {
  /** 转录根目录 */
  transcriptsRoot: string;
  /** 线程 id */
  threadId: string;
  /** 是否包含顾问转录（缺省包含） */
  includeAdvisors?: boolean;
  /** 目录递归深度上限（缺省 8） */
  maxDepth?: number;
}
