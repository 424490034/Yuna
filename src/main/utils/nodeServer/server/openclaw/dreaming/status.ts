import type { LogicFuncProps } from '../../../router';
import { logger } from '../../../../openclaw/utils/logger';
import type { MemoryStatusRpcResponse, DreamingState } from './types';
import { getGatewayManager } from '../instance';

/** 梦境状态响应类型 */
interface DreamingStatusResponse {
  success: boolean;
  data?: DreamingState;
  error?: string;
}

/** 获取梦境系统状态 */
export default async function (
  _props: LogicFuncProps<Record<string, unknown>, unknown>,
): Promise<DreamingStatusResponse> {
  try {
    const manager = getGatewayManager();

    /** 检查 Gateway 连接状态 */
    if (!manager.isConnected()) {
      return { success: false, error: 'Gateway 未连接' };
    }

    /** 调用 RPC 获取记忆状态 */
    const memoryStatus = await manager.rpc<MemoryStatusRpcResponse>(
      'doctor.memory.status',
      { agentId: 'default' },
    );

    /** 返回梦境状态（移除敏感路径信息） */
    return {
      success: true,
      data: memoryStatus.dreaming
        ? {
            enabled: memoryStatus.dreaming.enabled,
            config: memoryStatus.dreaming.config,
            stats: memoryStatus.dreaming.stats
              ? {
                  shortTermCount: memoryStatus.dreaming.stats.shortTermCount,
                  recallSignalCount:
                    memoryStatus.dreaming.stats.recallSignalCount,
                  dailySignalCount:
                    memoryStatus.dreaming.stats.dailySignalCount,
                  totalSignalCount:
                    memoryStatus.dreaming.stats.totalSignalCount,
                  phaseSignalCount:
                    memoryStatus.dreaming.stats.phaseSignalCount,
                  lightPhaseHitCount:
                    memoryStatus.dreaming.stats.lightPhaseHitCount,
                  remPhaseHitCount:
                    memoryStatus.dreaming.stats.remPhaseHitCount,
                  promotedTotal: memoryStatus.dreaming.stats.promotedTotal,
                  promotedToday: memoryStatus.dreaming.stats.promotedToday,
                  lastPromotedAt: memoryStatus.dreaming.stats.lastPromotedAt,
                }
              : undefined,
            nextRunAt: memoryStatus.dreaming.nextRunAt,
            currentPhase: memoryStatus.dreaming.currentPhase,
            isRunning: memoryStatus.dreaming.isRunning,
          }
        : { enabled: false },
    };
  } catch (error) {
    /** 记录详细错误日志 */
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('[DreamingStatus] 获取状态失败:', error);
    return { success: false, error: errorMessage };
  }
}
