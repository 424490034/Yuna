import { getAcpChatService } from '../../instance';
import type { LogicFuncProps } from '../../../../router';

/**
 * 响应 ACP 权限请求
 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const acpChatService = getAcpChatService();
  const result = await acpChatService.respondPermission(requestBody.body);
  return result;
}