/**
 * 消息路由绑定测试接口
 * 测试消息是否匹配绑定规则
 */
import { readOpenClawConfig } from '../../../../openclaw/utils/channel-config';
import type { LogicFuncProps } from '../../../router';
import type { RawBindingData, ExtendedOpenClawConfig } from './types';
import { isChannelBinding, formatErrorMessage, validateRequiredFields, getBindingsFromConfig } from './types';

/* 测试参数 */
interface BindingTestParams {
  channel: string;
  accountId?: string;
  peerKind?: 'direct' | 'group' | 'channel';
  peerId?: string;
  guildId?: string;
  teamId?: string;
  userId?: string;
  message?: string;
}

/* 测试结果 */
interface BindingTestResult {
  matched: boolean;
  matchedBindingId?: string;
  matchedAgentId?: string;
  reason?: string;
}

/* 响应类型 */
interface TestResponse {
  success: boolean;
  result: BindingTestResult;
  error?: string;
}

/* 检查是否匹配 */
function checkMatch(binding: RawBindingData, params: BindingTestParams): boolean {
  const { match } = binding;

  /* 渠道必须匹配 */
  if (match.channel !== params.channel) {
    return false;
  }

  /* 账户ID检查 */
  if (match.accountId && match.accountId !== params.accountId) {
    return false;
  }

  /* Peer 检查 */
  if (match.peer) {
    if (params.peerKind && match.peer.kind !== params.peerKind) {
      return false;
    }
    if (params.peerId && match.peer.id !== params.peerId) {
      return false;
    }
  }

  /* Guild 检查 */
  if (match.guildId && match.guildId !== params.guildId) {
    return false;
  }

  /* Team 检查 */
  if (match.teamId && match.teamId !== params.teamId) {
    return false;
  }

  /* User 检查 */
  if (match.userId && match.userId !== params.userId) {
    return false;
  }

  return true;
}

/* 测试路由匹配 */
export default async function testBinding(
  { requestBody }: LogicFuncProps<BindingTestParams, unknown>,
): Promise<TestResponse> {
  try {
    const body = requestBody.body as BindingTestParams | undefined;
    const channel = body?.channel;

    // 验证必填字段
    const validation = validateRequiredFields({ channel }, ['channel']);
    if (!validation.valid) {
      return {
        success: false,
        error: validation.error,
        result: { matched: false },
      };
    }

    // 读取配置
    const config = (await readOpenClawConfig()) as ExtendedOpenClawConfig;
    const bindings = getBindingsFromConfig(config);

    const result: BindingTestResult = { matched: false };

    // 遍历绑定规则查找匹配
    for (let i = 0; i < bindings.length; i++) {
      const binding = bindings[i];
      if (!isChannelBinding(binding)) {
        continue;
      }

      if (checkMatch(binding, body as BindingTestParams)) {
        result.matched = true;
        result.matchedBindingId = `binding-${i}`;
        result.matchedAgentId = binding.agentId;
        result.reason = `匹配绑定规则 #${i + 1}`;
        break;
      }
    }

    if (!result.matched) {
      result.reason = '未找到匹配的绑定规则';
    }

    return { success: true, result };
  } catch (error) {
    return {
      success: false,
      error: formatErrorMessage(error),
      result: { matched: false },
    };
  }
}
