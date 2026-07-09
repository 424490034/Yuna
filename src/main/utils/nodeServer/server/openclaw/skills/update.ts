import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 更新技能配置（通过 Gateway skills.update 更新，将 skillId 映射为 skillKey） */
async function updateSkill({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const manager = getGatewayManager();
  if (!manager.isConnected()) return { success: false, error: 'Gateway 未连接' };
  try {
    const body = requestBody.body as Record<string, unknown>;
    const payload: Record<string, unknown> = { ...body };
    if (body.skillId && !body.skillKey) {
      payload.skillKey = body.skillId;
      delete payload.skillId;
    }
    const result = await manager.rpc('skills.update', payload);
    return { success: true, data: result };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

export default updateSkill;
