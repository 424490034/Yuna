import type { LogicFuncProps } from '../../../router';
import { logger } from '../../../../openclaw/utils/logger';
import type { DreamDiaryRpcResponse } from './types';
import { getGatewayManager } from '../instance';

/** 梦境日记响应类型（脱敏后） */
interface DreamDiaryResponse {
  success: boolean;
  data?: {
    agentId: string;
    found: boolean;
    content?: string;
    updatedAtMs?: number;
  };
  error?: string;
}

/** 获取梦境日记 */
export default async function (
  _props: LogicFuncProps<Record<string, unknown>, unknown>,
): Promise<DreamDiaryResponse> {
  try {
    const manager = getGatewayManager();

    /** 检查 Gateway 连接状态 */
    if (!manager.isConnected()) {
      return { success: false, error: 'Gateway 未连接' };
    }

    /** 调用 RPC 获取梦境日记 */
    const diary = await manager.rpc<DreamDiaryRpcResponse>(
      'doctor.memory.dreamDiary',
      { agentId: 'default' },
    );

    /** 返回日记内容（不返回路径信息） */
    return {
      success: true,
      data: {
        agentId: diary.agentId,
        found: diary.found,
        content: diary.content,
        updatedAtMs: diary.updatedAtMs,
      },
    };
  } catch (error) {
    /** 记录详细错误日志 */
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('[DreamDiary] 获取日记失败:', error);
    return { success: false, error: errorMessage };
  }
}
