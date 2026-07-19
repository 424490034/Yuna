import { getAcpChatService } from '../../instance';
import type { LogicFuncProps } from '../../../../router';

/**
 * 加载 ACP 会话
 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const acpChatService = getAcpChatService();
  const result = await acpChatService.loadSession(requestBody.body);
  return result;
}