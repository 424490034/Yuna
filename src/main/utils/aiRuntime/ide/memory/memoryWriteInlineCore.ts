// info 记忆写入主线程回退实现：worker 不可用时由既有 memdir 逻辑兜底，结果与 worker 一致
import { appendMemoryNotes, rebuildUserProfile } from './memdir';
import type { MemoryWriteOp, MemoryWriteOpResult } from './memoryWriteTypes';

// info 主线程回退执行一次写入操作（返回类型与 worker 一致）
export async function applyMemoryWriteOpInline<K extends MemoryWriteOp['kind']>(
  op: Extract<MemoryWriteOp, { kind: K }>,
): Promise<MemoryWriteOpResult[K]> {
  // info 拆解为完整操作联合，便于分支内定型
  const input = op as MemoryWriteOp;
  switch (input.kind) {
    case 'appendNotes':
      return (await appendMemoryNotes(input.root, input.notes)) as unknown as MemoryWriteOpResult[K];
    case 'rebuildProfile':
      await rebuildUserProfile(input.root);
      return true as unknown as MemoryWriteOpResult[K];
    default:
      throw new Error('unknown memory write op');
  }
}
