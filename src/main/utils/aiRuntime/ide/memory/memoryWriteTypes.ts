// info 记忆写入 worker 操作类型：追加主题记忆 / 重建用户画像整目录读改写下沉线程
import type { MemoryNoteInput } from './memdir';

// info 写入操作（appendNotes 追加主题记忆并重建入口索引；rebuildProfile 聚合用户画像）
export type MemoryWriteOp =
  | { kind: 'appendNotes'; root: string; notes: MemoryNoteInput[] }
  | { kind: 'rebuildProfile'; root: string };

// info 操作结果映射（追加返回写入文件名列表；重建固定 true）
export interface MemoryWriteOpResult {
  appendNotes: string[];
  rebuildProfile: true;
}
