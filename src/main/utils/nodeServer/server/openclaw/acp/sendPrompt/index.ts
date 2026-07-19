import { getAcpChatService } from '../../instance';
import type { LogicFuncProps } from '../../../../router';

/**
 * 发送 ACP prompt
 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const acpChatService = getAcpChatService();
  const result = await acpChatService.sendPrompt(requestBody.body);
  return result;
}