/**
 * ChatWindow — 桌宠对话窗（桌宠窗内浮层：历史列表 + 输入区 + 记忆清理）。
 *
 * 发送只派发 PET_CHAT_SEND_EVENT，由既有事件监听方统一执行一轮对话（气泡/动作/念出），
 * 本组件经 PET_CHAT_REPLY_EVENT 与 memory:list 刷新自己的列表，因此不会双份发送。
 */
import React, { useCallback, useMemo, useState } from 'react';
import { ChatMessageList } from './components/ChatMessageList';
import { ChatComposer } from './components/ChatComposer';
import { useChatMemoryWindow } from './hooks/useChatMemoryWindow';
import { useChatSendState } from './hooks/useChatSendState';
import { useChatAttachmentDraft, pickFirstImage } from './hooks/useChatAttachmentDraft';
import {
  ChatHeader,
  ChatHint,
  ChatHintDanger,
  ChatShell,
  ChatTitle,
  HeaderButton,
} from './chatWindow.styles';

/** 浮层坐标兜底（主进程铺放槽为空时贴左上角留白） */
const FALLBACK_POSITION = { x: 40, y: 48 };

/** 组件入参 */
export interface ChatWindowProps {
  /** 实例 id（记忆与对话归属） */
  petId: string;
  /** 是否打开 */
  open: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 浮层左上角窗口内坐标（主进程铺放槽；缺省兜底） */
  position?: { x: number; y: number };
  /** 记忆轮数（画线阈值；缺省取 10） */
  memoryRounds?: number;
  /** 存活实例 id 清单（残留记忆判定） */
  alivePetIds?: string[];
}

/** 桌宠对话窗 */
export const ChatWindow: React.FC<ChatWindowProps> = ({
  petId,
  open,
  onClose,
  position,
  memoryRounds = 10,
  alivePetIds = ['main'],
}) => {
  /** 二次确认删除的轮次 ts（null=未进入确认） */
  const [confirmTs, setConfirmTs] = useState<number | null>(null);
  /** 记忆操作进行中（清空/清理残留防重复） */
  const [busy, setBusy] = useState(false);

  /** 记忆控制器（列表/删除/清空/残留） */
  const memory = useChatMemoryWindow({ petId, alivePetIds, active: open });
  /** 发送态（派发总线 + 本轮收尾回显） */
  const sendState = useChatSendState({ petId, active: open });
  /** 待发送图片（选文件/拖拽/粘贴） */
  const attachmentDraft = useChatAttachmentDraft();

  /** 发送：附件随本轮派发，成功后清空附件标记 */
  const handleSend = useCallback(
    (text: string) => {
      sendState.send(text, attachmentDraft.buildPayload());
      attachmentDraft.clear();
    },
    [sendState, attachmentDraft],
  );

  /** 选中图片落盘 */
  const handlePickFile = useCallback(
    (file: File) => {
      attachmentDraft.accept(file);
    },
    [attachmentDraft],
  );

  /** 粘贴图片（仅取剪贴板首个图片） */
  const handlePaste = useCallback(
    (event: React.ClipboardEvent<HTMLDivElement>) => {
      /** 剪贴板图片文件 */
      const file = pickFirstImage(event.clipboardData?.files);
      if (!file) {
        return;
      }
      event.preventDefault();
      handlePickFile(file);
    },
    [handlePickFile],
  );

  /** 拖拽图片到窗内（仅取首个图片） */
  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      /** 拖入图片文件 */
      const file = pickFirstImage(event.dataTransfer?.files);
      if (!file) {
        return;
      }
      event.preventDefault();
      handlePickFile(file);
    },
    [handlePickFile],
  );

  /** 删除一轮（首次点进入确认态，二次点才执行） */
  const handleDeleteRound = useCallback(
    (ts: number) => {
      if (confirmTs !== ts) {
        setConfirmTs(ts);
        return;
      }
      setConfirmTs(null);
      void memory.deleteRound(ts);
    },
    [confirmTs, memory],
  );

  /** 删除按钮文案（确认态显示「确认删除？」） */
  const deleteLabel = useCallback(
    (ts: number) => (confirmTs === ts ? '确认删除？' : '删除'),
    [confirmTs],
  );

  /** 清空当前实例记忆 */
  const handleClearAll = useCallback(() => {
    if (busy) {
      return;
    }
    setBusy(true);
    void memory.clearAll().finally(() => setBusy(false));
  }, [busy, memory]);

  /** 清理已删宠物残留记忆 */
  const handleClearResidual = useCallback(() => {
    if (busy) {
      return;
    }
    setBusy(true);
    void memory.clearResidual().finally(() => setBusy(false));
  }, [busy, memory]);

  /** 浮层坐标（主进程铺放槽缺省兜底） */
  const layout = position ?? FALLBACK_POSITION;

  /** 头部提示与危险态 */
  const hintText = sendState.sendError || attachmentDraft.error || memory.error;
  /** 常规提示文案 */
  const normalHint = useMemo(
    () => `记忆最近 ${memoryRounds} 轮 · 共 ${memory.history.length} 条`,
    [memoryRounds, memory.history.length],
  );

  if (!open) {
    return null;
  }

  return (
    <ChatShell
      $x={layout.x}
      $y={layout.y}
      data-pet-hit
      data-chat-window
      onPaste={handlePaste}
      onDrop={handleDrop}
      onDragOver={(event) => event.preventDefault()}
    >
      <ChatHeader>
        <ChatTitle>和桌宠聊聊</ChatTitle>
        {hintText ? (
          <ChatHintDanger data-chat-hint>{hintText}</ChatHintDanger>
        ) : (
          <ChatHint data-chat-hint>{normalHint}</ChatHint>
        )}
        {memory.residualIds.length > 0 && (
          <HeaderButton type="button" disabled={busy} onClick={handleClearResidual}>
            清理残留({memory.residualIds.length})
          </HeaderButton>
        )}
        <HeaderButton
          type="button"
          disabled={busy || memory.history.length === 0}
          onClick={handleClearAll}
        >
          清空
        </HeaderButton>
        <HeaderButton type="button" onClick={onClose}>
          关闭
        </HeaderButton>
      </ChatHeader>
      <ChatMessageList
        history={memory.history}
        memoryRounds={memoryRounds}
        sending={sendState.sending}
        onDeleteRound={handleDeleteRound}
        deleteLabel={deleteLabel}
      />
      <ChatComposer
        sending={sendState.sending}
        pendingAttachmentName={attachmentDraft.pending?.name ?? null}
        attachmentError={attachmentDraft.error}
        onPickFile={handlePickFile}
        onClearAttachment={attachmentDraft.clear}
        onSend={handleSend}
      />
    </ChatShell>
  );
};
