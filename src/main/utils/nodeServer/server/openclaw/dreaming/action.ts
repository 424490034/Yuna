import type { LogicFuncProps } from '../../../router';
import { getGatewayManager } from '../instance';

/* 梦境操作请求参数 */
interface DreamingActionParams {
  action: 'backfill' | 'dedupe' | 'repair' | 'resetDiary' | 'resetGrounded';
}

/* 梦境操作 RPC 方法映射 */
const DREAM_ACTION_METHODS: Record<string, string> = {
  backfill: 'doctor.memory.backfillDreamDiary',
  dedupe: 'doctor.memory.dedupeDreamDiary',
  repair: 'doctor.memory.repairDreamingArtifacts',
  resetDiary: 'doctor.memory.resetDreamDiary',
  resetGrounded: 'doctor.memory.resetGroundedShortTerm',
};

/* 判断是否为 Gateway 启动期 memory doctor 未就绪错误 */
function isMemoryDoctorStartupError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('rpc timeout: doctor.memory.') ||
    lower.includes('service not initialized') ||
    lower.includes('not yet ready') ||
    lower.includes('unavailable during gateway startup')
  );
}

export default async function ({
  requestBody,
}: LogicFuncProps<DreamingActionParams, unknown>) {
  const body = requestBody.body || requestBody;
  const { action } = body as DreamingActionParams;
  if (!action || !DREAM_ACTION_METHODS[action]) {
    return {
      success: false,
      error: `无效的梦境操作: ${action}。支持的操作: ${Object.keys(DREAM_ACTION_METHODS).join(', ')}`,
    };
  }

  const method = DREAM_ACTION_METHODS[action];
  const gatewayManager = getGatewayManager();
  if (!gatewayManager) {
    return { success: false, error: 'Gateway 管理器未初始化' };
  }

  try {
    const result = await gatewayManager.rpc(method, {});
    return { success: true, result };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isMemoryDoctorStartupError(message)) {
      return {
        success: false,
        error:
          '梦境系统正在初始化中，请稍后再试。Gateway 启动后 memory doctor 需要一段时间就绪。',
      };
    }
    return { success: false, error: `梦境操作 ${action} 失败: ${message}` };
  }
}
