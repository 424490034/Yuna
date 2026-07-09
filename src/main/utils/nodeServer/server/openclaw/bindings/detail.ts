/**
 * 消息路由绑定详情接口
 * 获取单个绑定规则的详细信息
 */
import { readOpenClawConfig } from '../../../../openclaw/utils/channel-config';
import type { LogicFuncProps } from '../../../router';
import type { BindingRule } from './types';
import {
  isChannelBinding,
  parseBindingId,
  formatErrorMessage,
  validateBindingId,
} from './types';

/* 请求参数类型 */
interface DetailParams {
  id: string;
}

/* 响应类型 */
interface DetailResponse {
  success: boolean;
  binding?: BindingRule;
  error?: string;
}

/* 获取绑定详情 */
export default async function getBindingDetail(
  { requestBody }: LogicFuncProps<DetailParams, unknown>,
): Promise<DetailResponse> {
  try {
    const body = requestBody.body as DetailParams | undefined;
    const id = body?.id;

    // 验证 ID
    const idValidation = validateBindingId(id);
    if (!idValidation.valid) {
      return { success: false, error: idValidation.error };
    }

    // 确保 id 存在
    if (!id) {
      return { success: false, error: '绑定规则 ID 不能为空' };
    }

    // 读取配置
    const config = await readOpenClawConfig();
    const bindings = Array.isArray(config.bindings) ? config.bindings : [];

    // 解析索引
    const index = parseBindingId(id);
    if (index === null || index >= bindings.length) {
      return { success: false, error: '绑定规则不存在' };
    }

    // 获取绑定数据
    const binding = bindings[index];
    if (!isChannelBinding(binding)) {
      return { success: false, error: '绑定规则格式无效' };
    }

    // 构建返回规则
    const rule: BindingRule = {
      id,
      agentId: binding.agentId,
      channel: binding.match.channel,
      accountId: binding.match.accountId,
      match: binding.match,
      comment: binding.comment,
      priority: binding.priority ?? index,
      enabled: binding.enabled ?? true,
      createdAt: Date.now() - index * 1000,
    };

    return { success: true, binding: rule };
  } catch (error) {
    return { success: false, error: formatErrorMessage(error) };
  }
}
