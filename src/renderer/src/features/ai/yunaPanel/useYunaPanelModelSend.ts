// info 面板模型与发送桥：装配模型目录并把当前模型 id 透传给旧内核发送字段
import { useCallback, useMemo } from 'react';
import { readSelectedModelId, useYunaModelBridge } from './modelBridge';
import type { YunaModelBridgeResult } from './modelBridge';
import { buildYunaSendRequest, dispatchYunaSend } from './yunaSendAdapter';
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
}): YunaPanelModelSendResult {
  const { chat, t } = params;

  // info 真实模型目录：无 yunaShell 时由 nodeServer 设置桥加载
  const model = useYunaModelBridge({ t });

  // info 发送包装：有有效模型时追加 modelId，并原样透传结构化片段
  const sendMessageWithModel = useCallback(
    (text: string, _modelId?: string, segments?: YunaPanelSendSegments): void | Promise<void> => {
      const request = buildYunaSendRequest(text, segments);
      if (!request) {
        return;
      }
      const selectedModelId = readSelectedModelId();
      return dispatchYunaSend(chat.sendMessage, request, selectedModelId || undefined);
    },
    [chat],
  );

  // info 重试包装：锚点重生成同样按当前模型决定是否携带 modelId
  const regenerateWithModel = useCallback(
    (messageId: string): void => {
      if (!chat.regenerateFrom) {
        return;
      }
      const modelId = readSelectedModelId();
      if (modelId) {
        chat.regenerateFrom(messageId, modelId);
        return;
      }
      chat.regenerateFrom(messageId);
    },
    [chat],
  );

  // info 面板发送与重试统一走当前模型包装（无模型时省略 modelId）
  const bridgedChat = useMemo<YunaPanelChatSource>(
    () => ({
      ...chat,
      sendMessage: sendMessageWithModel,
      ...(chat.regenerateFrom ? { regenerateFrom: regenerateWithModel } : {}),
    }),
    [chat, regenerateWithModel, sendMessageWithModel],
  );

  return { model, bridgedChat };
}
