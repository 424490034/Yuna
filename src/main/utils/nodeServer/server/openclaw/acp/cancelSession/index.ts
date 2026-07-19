import { getAcpChatService } from '../../instance';
import type { LogicFuncProps } from '../../../../router';

/**
 * 取消 ACP 会话
 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const acpChatService = getAcpChatService();
  const result = await acpChatService.cancelSession(requestBody.body);
  return result;
}