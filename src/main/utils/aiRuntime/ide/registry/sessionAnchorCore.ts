// info 会话锚点：线程级工件目录锚点 + 只读快照包装（跨会话索引消费）
import { app } from 'electron';
import * as os from 'node:os';
import * as path from 'node:path';

import { sanitizeTranscriptFilePart } from '../chat/subAgentTranscriptCore';

// info 子 agent transcript 根目录缓存（app ready 前 userData 未就绪，惰性求值）
let transcriptsRootCache: string | undefined;

// info 子 agent transcript 根目录（<userData>/subagent_transcripts；app 不可用时退系统临时目录）
function subAgentTranscriptsRoot(): string {
  if (transcriptsRootCache !== undefined) {
    return transcriptsRootCache;
  }
  try {
    transcriptsRootCache = path.join(app.getPath('userData'), 'subagent_transcripts');
  } catch {
    // info app 未就绪（测试/非 electron）退系统临时目录
    transcriptsRootCache = path.join(os.tmpdir(), 'subagent_transcripts');
  }
  return transcriptsRootCache;
}

// info 解析线程工件目录锚点（按线程稳定；跨会话枚举/补全的 preferredDir 来源）
// info 目录名按 transcript 落盘同规则清洗（与 <root>/<sanitize(threadId)> 布局一致）
export function resolveThreadArtifactsDir(threadId: string): string {
  return path.join(subAgentTranscriptsRoot(), sanitizeTranscriptFilePart(threadId));
}

// info 只读快照包装：返回冻结浅拷贝（防调用方改写权威缓存；原对象不受影响）
export function toReadonlySnapshot<T extends object>(snapshot: T): Readonly<T> {
  return Object.freeze({ ...snapshot });
}
