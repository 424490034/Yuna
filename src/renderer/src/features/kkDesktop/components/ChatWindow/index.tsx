/**
 * ChatWindow — 桌宠快速对话弹框外壳（定位避让 + 外部关闭）。
 *
 * 输入/附件/发送状态在 useQuickChatComposer，界面在 QuickChatBody；回复统一走桌宠气泡。
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { computePetPopupPosition } from '../WhalePet/utils/popupPlacement';
import { useQuickChatComposer } from './hooks/useQuickChatComposer';
import { QuickChatBody } from './components/QuickChatBody';
import { QuickChatShell } from './quickChat.styles';

/** 组件入参 */
export interface ChatWindowProps {
  /** 实例 id（对话归属） */
  petId: string;
  /** 是否打开 */
  open: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 宠物窗口内矩形（弹框按该位置自动选边） */
  pet: { x: number; y: number; size: number };
}

/** 桌宠快速对话弹框 */
export const ChatWindow: React.FC<ChatWindowProps> = ({ petId, open, onClose, pet }) => {
  /** 弹框引用 */
  const shellRef = useRef<HTMLDivElement>(null);
  /** 弹框落点 */
  const [position, setPosition] = useState({ left: pet.x, top: pet.y });
  /** 输入控制器 */
  const composer = useQuickChatComposer({ petId, open, onClose });

  /** 实测尺寸后按宠物位置选边避让 */
  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const shell = shellRef.current;
    if (!shell) {
      return;
    }
    const rect = shell.getBoundingClientRect();
    const next = computePetPopupPosition({
      pet,
      size: { width: rect.width, height: rect.height },
      viewport: { width: window.innerWidth, height: window.innerHeight },
    });
    setPosition((prev) =>
      prev.left === next.left && prev.top === next.top ? prev : { left: next.left, top: next.top },
    );
  }, [open, pet, composer.width, composer.inputHeight, composer.hint, composer.error, composer.pendingAttachment]);

  /** 点击外部 / Escape 关闭 */
  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: MouseEvent): void => {
      if (shellRef.current?.contains(event.target as Node)) {
        return;
      }
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <QuickChatShell
      ref={shellRef}
      $left={position.left}
      $top={position.top}
      $width={composer.width}
      data-pet-hit
      data-chat-window
      onPaste={composer.handlePaste}
      onDrop={composer.handleDrop}
      onDragOver={(event) => event.preventDefault()}
    >
      <QuickChatBody composer={composer} />
    </QuickChatShell>
  );
};
