import { getGatewayManager } from '../instance';
import {
  getAllSkillConfigs,
  updateSkillConfig,
} from '../../../../openclaw/utils/skill-config';
import type { LogicFuncProps } from '../../../router';

/** 技能配置更新参数 */
interface SkillConfigUpdatePayload {
  skillKey: string;
  apiKey?: string;
  env?: Record<string, string>;
}

/** 技能配置查询参数 */
interface SkillConfigQueryPayload {
  skillId?: string;
}

/** 获取/更新技能配置（混合实现：本地 openclaw.json + Gateway skills.bins） */
async function handleSkillConfig({
  requestBody,
}: LogicFuncProps<SkillConfigUpdatePayload, unknown>) {
  const method = requestBody.method?.toUpperCase();

  /* GET 请求：读取所有技能配置（本地 openclaw.json） */
  if (!method || method === 'GET') {
    try {
      const configs = await getAllSkillConfigs();
      return configs;
    } catch {
      return {};
    }
  }

  /* POST 请求：更新单个技能配置 */
  const body = requestBody.body as SkillConfigUpdatePayload | undefined;
  if (body?.skillKey) {
    try {
      const result = await updateSkillConfig(body.skillKey, {
        apiKey: body.apiKey,
        env: body.env,
      });
      return result;
    } catch (error) {
      return { success: false, error: String(error) };
    }
  }

  /* POST 但无 skillKey：尝试 Gateway skills.bins */
  const query = requestBody.body as SkillConfigQueryPayload | undefined;
  if (query?.skillId) {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return null;
    try {
      return await manager.rpc('skills.bins', { skillId: query.skillId });
    } catch {
      return null;
    }
  }

  return {};
}

export default handleSkillConfig;
