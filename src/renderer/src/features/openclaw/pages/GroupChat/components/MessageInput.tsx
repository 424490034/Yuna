/**
 * 消息输入组件
 * 支持文本输入、回复引用、@提及选择器、发送消息、快捷键
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { SendOutlined, CloseOutlined } from '@ant-design/icons';
import { useMessageStore } from '../stores/messageStore';
import { useMentionStore } from '../stores/mentionStore';
import { useMentionInput } from '../hooks/useMentionInput';
import { isImeComposingEvent } from '../../../../../utils/imeComposition';
import { MentionPicker } from './MentionPicker';
import type { RoleDefinition } from '../types/role';
import {
  InputWrapper,
  ReplyPreview,
  ReplyPreviewText,
  CancelReplyBtn,
  InputRow,
  TextAreaWrapper,
  MessageTextArea,
  SendButton,
  CharCount,
  InputFooter,
  ShortcutHint,
  StreamingHint,
  StreamingDot,
} from './MessageInputStyles';

/* 消息文本最大长度 */
const MAX_TEXT_LENGTH = 2000;

/* 组件属性 */
interface MessageInputProps {
  /* 发送消息回调（含提及角色ID列表） */
  onSend: (text: string, replyToId: string | null, mentionRoleIds: string[]) => void;
  /* 是否正在流式响应中 */
  isStreaming?: boolean;
}

/* 消息输入组件 */
export const MessageInput: React.FC<MessageInputProps> = ({
  onSend,
  isStreaming = false,
}) => {
  /* 输入文本 */
  const [text, setText] = useState('');
  /* 回复目标消息ID */
  const replyToId = useMessageStore((s) => s.replyToId);
  /* 回复目标消息内容 */
  const messages = useMessageStore((s) => s.messages);
  /* 清除回复目标 */
  const setReplyToId = useMessageStore((s) => s.setReplyToId);
  /* 文本框ref */
  const textAreaRef = useRef<HTMLTextAreaElement>(null);

  /* @提及输入处理 */
  const {
    handleInputChange: mentionInputChange,
    handleKeyDown: mentionKeyDown,
    mentionTags,
    isPickerVisible,
    filterText,
    clearTags,
  } = useMentionInput();

  /* 选择提及角色 */
  const selectMention = useMentionStore((s) => s.selectMention);

  /* 回复目标消息内容 */
  const replyToContent = useMemo(() => {
    if (!replyToId) return null;
    const msg = messages.find((m) => m.id === replyToId);
    if (!msg) return null;
    const textBlock = msg.content.find((b) => b.type === 'text');
    return textBlock?.text ?? msg.senderName;
  }, [replyToId, messages]);

  /* 是否可发送 */
  const canSend = useMemo(
    () => text.trim().length > 0 && text.length <= MAX_TEXT_LENGTH && !isStreaming,
    [text, isStreaming],
  );

  /* 是否超出字数限制 */
  const isOverLimit = useMemo(
    () => text.length > MAX_TEXT_LENGTH,
    [text],
  );

  /* 输入变化（集成@提及检测） */
  const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    const cursorPos = e.target.selectionStart ?? value.length;
    setText(value);
    /* 检测@触发和过滤文本更新 */
    mentionInputChange(value, cursorPos);
    /* 自动调整高度 */
    if (textAreaRef.current) {
      textAreaRef.current.style.height = 'auto';
      textAreaRef.current.style.height = `${Math.min(textAreaRef.current.scrollHeight, 120)}px`;
    }
  }, [mentionInputChange]);

  /* 发送消息 */
  const handleSend = useCallback(() => {
    if (!canSend) return;
    /* 提取提及角色ID列表 */
    const mentionRoleIds = mentionTags.map((tag) => tag.roleId);
    onSend(text.trim(), replyToId, mentionRoleIds);
    setText('');
    setReplyToId(null);
    clearTags();
    /* 重置文本框高度 */
    if (textAreaRef.current) {
      textAreaRef.current.style.height = 'auto';
    }
  }, [canSend, text, replyToId, mentionTags, onSend, setReplyToId, clearTags]);

  /* 键盘事件（集成@提及Esc关闭） */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      /* 输入法组合期间 Enter/Esc 属于候选词操作，不交给提及选择器与发送逻辑 */
      if (isImeComposingEvent(e)) {
        return;
      }
      /* 先交给提及选择器处理 */
      mentionKeyDown(e);
      /* Enter发送，Shift+Enter换行 */
      if (e.key === 'Enter' && !e.shiftKey && !isPickerVisible) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend, mentionKeyDown, isPickerVisible],
  );

  /* 选择提及角色后的处理 */
  const handleMentionSelect = useCallback((role: RoleDefinition) => {
    selectMention(role.id, role.name, role.icon ?? '🤖');
    /* 在文本中替换@过滤文本为@角色名 */
    const triggerPos = useMentionStore.getState().pickerTriggerPosition;
    const beforeAt = text.slice(0, triggerPos);
    const afterFilter = text.slice(text.indexOf('@', triggerPos) + 1 + filterText.length);
    const newText = `${beforeAt}@${role.name} ${afterFilter}`;
    setText(newText);
    /* 聚焦回输入框 */
    setTimeout(() => {
      if (textAreaRef.current) {
        const newCursorPos = beforeAt.length + role.name.length + 2;
        textAreaRef.current.focus();
        textAreaRef.current.setSelectionRange(newCursorPos, newCursorPos);
      }
    }, 0);
  }, [text, filterText, selectMention]);

  /* 取消回复 */
  const handleCancelReply = useCallback(() => {
    setReplyToId(null);
  }, [setReplyToId]);

  return (
    <InputWrapper>
      {/* 回复预览 */}
      {replyToId && replyToContent && (
        <ReplyPreview>
          <ReplyPreviewText>↩ {replyToContent.slice(0, 60)}{replyToContent.length > 60 ? '...' : ''}</ReplyPreviewText>
          <CancelReplyBtn onClick={handleCancelReply}>
            <CloseOutlined style={{ fontSize: 12 }} />
          </CancelReplyBtn>
        </ReplyPreview>
      )}

      {/* 输入行 */}
      <InputRow>
        <TextAreaWrapper>
          <MessageTextArea
            ref={textAreaRef}
            value={text}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder={isStreaming ? 'Agent正在响应中...' : '输入消息... (@提及角色, Enter发送, Shift+Enter换行)'}
            disabled={isStreaming}
            rows={1}
          />
          {/* @提及选择器 */}
          <MentionPicker
            visible={isPickerVisible}
            filterText={filterText}
            onSelect={handleMentionSelect}
            onClose={() => useMentionStore.getState().hidePicker()}
          />
        </TextAreaWrapper>
        <SendButton $disabled={!canSend} onClick={handleSend} disabled={!canSend}>
          <SendOutlined />
        </SendButton>
      </InputRow>

      {/* 底部提示 */}
      <InputFooter>
        {isStreaming ? (
          <StreamingHint>
            <StreamingDot />
            Agent响应中...
          </StreamingHint>
        ) : (
          <ShortcutHint>Enter 发送 · Shift+Enter 换行 · @ 提及</ShortcutHint>
        )}
        <CharCount $overLimit={isOverLimit}>
          {text.length}/{MAX_TEXT_LENGTH}
        </CharCount>
      </InputFooter>
    </InputWrapper>
  );
};
