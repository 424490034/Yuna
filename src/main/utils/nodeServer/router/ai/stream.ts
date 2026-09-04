// info 统一流式对话路由适配器
// info 将 LogicFuncProps 转换为 handleUnifiedStreamChat / handleUnifiedAbort 调用

import { NodeIPCServerUrl } from '../../consts/router';
import type { LogicFuncProps } from '../index';
import type { BrowserWindow } from 'electron';
import {
  handleUnifiedStreamChat,
  handleUnifiedAbort,
  type UnifiedStreamChatRequest,
  type UnifiedStreamChatResult,
} from '../../server/ai/unifiedStreamChat';
import { handleUnifiedStreamApproval } from '../../server/ai/unifiedStreamApproval';

// info 统一流式对话适配器 - LogicFuncProps -> handleUnifiedStreamChat
async function unifiedStreamChatAdapter({
  requestBody,
  mainWindow,
}: LogicFuncProps<unknown, unknown>): Promise<UnifiedStreamChatResult> {
  const params = requestBody.body as UnifiedStreamChatRequest;
  return handleUnifiedStreamChat(
    params,
    (mainWindow as BrowserWindow).webContents,
  );
}

// info 统一中止适配器
async function unifiedAbortAdapter({
  requestBody,
}: LogicFuncProps<unknown, unknown>): Promise<{ data: { ok: boolean } }> {
  const params = requestBody.body as { topicId: string };
  return handleUnifiedAbort(params.topicId);
}

// info 统一审批回传适配器 — LogicFuncProps -> handleUnifiedStreamApproval
// info 审批 handler 消费 requestBody.body（topicId/approvalId/approved/...）
async function unifiedApprovalAdapter(
  requestData: LogicFuncProps<unknown, unknown>,
): Promise<unknown> {
  return handleUnifiedStreamApproval(
    requestData as Parameters<typeof handleUnifiedStreamApproval>[0],
  );
}

// info 路由映射
export default {
  [NodeIPCServerUrl.AIStreamOpen]: unifiedStreamChatAdapter,
  [NodeIPCServerUrl.AIStreamAbort]: unifiedAbortAdapter,
  [NodeIPCServerUrl.AIStreamApproval]: unifiedApprovalAdapter,
};
