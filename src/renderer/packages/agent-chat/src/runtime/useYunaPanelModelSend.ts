// info 面板模型与发送桥：装配模型目录并把当前模型 id 透传给旧内核发送字段
import { useCallback, useMemo } from 'react';
import { readSelectedModelId, useYunaModelBridge } from './modelBridge';
import type { YunaModelBridgeResult } from './modelBridge';
import { buildYunaSendRequest, dispatchYunaEditResend, dispatchYunaSend } from './yunaSendAdapter';
import type { YunaPanelChatSource, YunaPanelSendSegments } from './types';
import type { YunaPanelProps } from './types';

// info 模型与发送桥返回
export interface YunaPanelModelSendResult {
  // info 模型目录与选择能力
  model: YunaModelBridgeResult;
  // info 已注入模型 id 的对话源（发送/重试均同步使用当前模型）
  bridgedChat: YunaPanelChatSource;
}

// info 组装模型目录与发送包装
export function useYunaPanelModelSend(params: {
  // info 宿主真实对话源
  chat: YunaPanelChatSource;
  // info 面板翻译函数
  t: YunaPanelProps['t'];
  // info 当前线程模型覆盖（空=回落全局默认）
  currentThreadModelId?: string;
}): YunaPanelModelSendResult {
  const { chat, t, currentThreadModelId = '' } = params;
  // info 有效模型：线程覆盖优先，其次全局默认
  const threadModelId = currentThreadModelId.trim();

  // info 真实模型目录：无 yunaShell 时由 nodeServer 设置桥加载
  const model = useYunaModelBridge({ t, threadModelId });

  // info 解析发送模型：线程覆盖优先，其次全局默认
  const resolveSendModelId = useCallback(
    (): string => threadModelId || readSelectedModelId(),
    [threadModelId],
  );

  // info 发送包装：有有效模型时追加 modelId，并原样透传结构化片段
  const sendMessageWithModel = useCallback(
    (text: string, _modelId?: string, segments?: YunaPanelSendSegments): void | Promise<void> => {
      const request = buildYunaSendRequest(text, segments);
      if (!request) {
        return;
      }
      const selectedModelId = resolveSendModelId();
      return dispatchYunaSend(chat.sendMessage, request, selectedModelId || undefined);
    },
    [chat, resolveSendModelId],
  );

  // info 编辑重发包装：与普通发送同口径解析模型并透传结构化片段
  const editResendWithModel = useCallback(
    (
      visibleIndex: number,
      text: string,
      _modelId?: string,
      segments?: YunaPanelSendSegments,
    ): void | Promise<void> => {
      const request = buildYunaSendRequest(text, segments);
      const editResend = chat.editResend;
      if (!request || !editResend) {
        return;
      }
      const selectedModelId = resolveSendModelId();
      return dispatchYunaEditResend(
        editResend,
        visibleIndex,
        request,
        selectedModelId || undefined,
      );
    },
    [chat.editResend, resolveSendModelId],
  );

  // info 重试包装：锚点重生成同样按线程/全局模型决定是否携带 modelId
  const regenerateWithModel = useCallback(
    (messageId: string): void => {
      if (!chat.regenerateFrom) {
        return;
      }
      const modelId = resolveSendModelId();
      if (modelId) {
        chat.regenerateFrom(messageId, modelId);
        return;
      }
      chat.regenerateFrom(messageId);
    },
    [chat, resolveSendModelId],
  );

  // info 面板发送与重试统一走当前模型包装（无模型时省略 modelId）
  const bridgedChat = useMemo<YunaPanelChatSource>(
    () => ({
      ...chat,
      sendMessage: sendMessageWithModel,
      ...(chat.editResend ? { editResend: editResendWithModel } : {}),
      ...(chat.regenerateFrom ? { regenerateFrom: regenerateWithModel } : {}),
    }),
    [chat, editResendWithModel, regenerateWithModel, sendMessageWithModel],
  );

  return { model, bridgedChat };
}
