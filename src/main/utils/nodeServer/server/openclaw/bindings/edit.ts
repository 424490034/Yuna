/**
 * 消息路由绑定编辑接口
 * 更新现有的绑定规则
 */
import { readOpenClawConfig, writeOpenClawConfig } from '../../../../openclaw/utils/channel-config';
import type { LogicFuncProps } from '../../../router';
import type { BindingRule, BindingMatch, RawBindingData, ExtendedOpenClawConfig } from './types';
import {
  isChannelBinding,
  parseBindingId,
  formatErrorMessage,
  validateBindingId,
  getBindingsFromConfig,
} from './types';

/* 更新绑定参数 */
interface UpdateBindingParams {
  id: string;
  agentId?: string;
  channel?: string;
  accountId?: string;
  peer?: BindingMatch['peer'];
  guildId?: string;
  teamId?: string;
  roles?: string[];
  userId?: string;
  comment?: string;
  priority?: number;
  enabled?: boolean;
}

/* 响应类型 */
interface EditBindingResponse {
  success: boolean;
  binding?: BindingRule;
  error?: string;
}

/* 更新绑定规则 */
export default async function editBinding(
  { requestBody }: LogicFuncProps<UpdateBindingParams, unknown>,
): Promise<EditBindingResponse> {
  try {
    const body = requestBody.body as UpdateBindingParams | undefined;
    const {
      id,
      agentId,
      channel,
      accountId,
      peer,
      guildId,
      teamId,
      roles,
      userId,
      comment,
      priority,
      enabled,
    } = body ?? {};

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
    const config = (await readOpenClawConfig()) as ExtendedOpenClawConfig;
    const bindings = getBindingsFromConfig(config);

    // 解析索引
    const index = parseBindingId(id);
    if (index === null || index >= bindings.length) {
      return { success: false, error: '绑定规则不存在' };
    }

    // 获取现有绑定
    const existingBinding = bindings[index];
    if (!isChannelBinding(existingBinding)) {
      return { success: false, error: '绑定规则格式无效' };
    }

    // 更新绑定
    const updatedBinding: RawBindingData = {
      ...existingBinding,
      agentId: agentId ?? existingBinding.agentId,
      match: {
        ...existingBinding.match,
        channel: channel ?? existingBinding.match.channel,
        accountId: accountId ?? existingBinding.match.accountId,
        peer: peer ?? existingBinding.match.peer,
        guildId: guildId ?? existingBinding.match.guildId,
        teamId: teamId ?? existingBinding.match.teamId,
        roles: roles ?? existingBinding.match.roles,
        userId: userId ?? existingBinding.match.userId,
      },
      comment: comment ?? existingBinding.comment,
      priority: priority ?? existingBinding.priority,
      enabled: enabled ?? existingBinding.enabled,
    };

    // 保存更新
    bindings[index] = updatedBinding;
    config.bindings = bindings;
    await writeOpenClawConfig(config);

    // 构建返回规则
    const rule: BindingRule = {
      id,
      agentId: updatedBinding.agentId,
      channel: updatedBinding.match.channel,
      accountId: updatedBinding.match.accountId,
      match: updatedBinding.match,
      comment: updatedBinding.comment,
      priority: updatedBinding.priority,
      enabled: updatedBinding.enabled ?? true,
      createdAt: Date.now() - index * 1000,
      updatedAt: Date.now(),
    };

    return { success: true, binding: rule };
  } catch (error) {
    return { success: false, error: formatErrorMessage(error) };
  }
}
