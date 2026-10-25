// info 查询子 agent 活动尾流 — renderer 轮询读取 transcript 增量行窗口
import { app } from 'electron';
import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { fieldVerify } from '../../../utils/fieldVerify';
import { getAgentTranscriptPath } from '../../../../aiRuntime/ide/chat/subAgentTranscriptCore';
import { readRuntimeActivityTail } from '../../../../aiRuntime/ide/chat/runtimeObservabilityHost';

// info 活动尾流查询入参
export type GetActivityTailRequest = {
  // info 会话 ID（子 agent 归属线程）
  threadId: string;
  // info 子 agent ID
  agentId: string;
};

// info 活动尾流查询响应
export type GetActivityTailResponse = {
  // info transcript 文件路径（无法解析时为空串）
  transcriptPath: string;
  // info 最近行窗口
  lines: string[];
  // info 本轮是否发生重置（首次读取/轮转/截断）
  reset: boolean;
  // info 本轮新增行数
  added: number;
};

type GetActivityTailProps = LogicFuncProps<
  GetActivityTailResponse,
  GetActivityTailRequest
>;

// info 字段校验：threadId/agentId 必须非空
const fieldGetActivityTail = z.object({
  threadId: z.string().min(1),
  agentId: z.string().min(1),
});

// info 解析 userData 根目录（app 未就绪返回 null）
function resolveStoreDir(): string | null {
  try {
    return app.getPath('userData');
  } catch {
    return null;
  }
}

export default async function (
  requestData: GetActivityTailProps,
): Promise<GetActivityTailResponse> {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<GetActivityTailRequest>(
    fieldGetActivityTail,
    body,
  );

  const transcriptPath = getAgentTranscriptPath(
    resolveStoreDir(),
    verifyData.threadId,
    verifyData.agentId,
  );
  if (!transcriptPath) {
    return { transcriptPath: '', lines: [], reset: false, added: 0 };
  }

  const result = await readRuntimeActivityTail(transcriptPath);
  return {
    transcriptPath,
    lines: result.lines,
    reset: result.reset,
    added: result.added,
  };
}
