/**
 * ChatComposer — 对话输入区（多行输入 + Enter 发送 + 话筒转写 + 发图入口）。
 *
 * 转写结果只填入输入框不自动发送；附件由父级落盘后以徽标展示，发送时随本轮派发。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePetVoiceInput } from '../../WhalePet/hooks/usePetVoiceInput';
import {
  ComposerBar,
  ComposerInput,
  ComposerTools,
  HiddenFileInput,
  InlineHint,
  SendButton,
  ToolButton,
  ToolsSpacer,
} from '../chatComposer.styles';

/** 组件入参 */
export interface ChatComposerProps {
  /** 是否发送中（按钮 loading + 全控件禁用） */
  sending: boolean;
  /** 待发送附件名（null=无） */
  pendingAttachmentName: string | null;
  /** 附件落盘失败原因（空串=无） */
  attachmentError: string;
  /** 选择图片文件（父级落盘） */
  onPickFile: (file: File) => void;
  /** 取消待发送附件 */
  onClearAttachment: () => void;
  /** 发送（text 已归一化） */
  onSend: (text: string) => void;
}

/** 对话输入区 */
export const ChatComposer: React.FC<ChatComposerProps> = ({
  sending,
  pendingAttachmentName,
  attachmentError,
  onPickFile,
  onClearAttachment,
  onSend,
}) => {
  /** 输入草稿 */
  const [draft, setDraft] = useState('');
  /** 文件选择器引用 */
  const fileInputRef = useRef<HTMLInputElement>(null);
  /** 语音输入（挂载自检 STT；不可用时隐藏话筒） */
  const voice = usePetVoiceInput();
  /** 转写文本引用（避免 effect 依赖 voice 对象） */
  const transcript = voice.transcript;

  /** 转写完成即填入输入框（不自动发送） */
  useEffect(() => {
    if (!transcript) {
      return;
    }
    setDraft((prev) => (prev.trim() ? `${prev}\n${transcript}` : transcript));
    voice.clearTranscript();
    // info clearTranscript 引用稳定，仅按转写文本触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transcript]);

  /** 当前是否可发送 */
  const canSend = useMemo(() => !sending && draft.trim().length > 0, [sending, draft]);

  /** 发送当前草稿（成功后清空草稿与附件标记） */
  const handleSend = useCallback(() => {
    if (!canSend) {
      return;
    }
    /** 归一化正文 */
    const text = draft.trim();
    onSend(text);
    setDraft('');
  }, [canSend, draft, onSend]);

  /** 键盘：Enter 发送 / Shift+Enter 换行 */
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) {
        return;
      }
      event.preventDefault();
      handleSend();
    },
    [handleSend],
  );

  /** 文件选择完成（父级落盘，选择器复位以便重复选同一文件） */
  const handleFileChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      /** 选中文件 */
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) {
        onPickFile(file);
      }
    },
    [onPickFile],
  );

  return (
    <ComposerBar>
      <ComposerInput
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="和桌宠说点什么…（Enter 发送，Shift+Enter 换行）"
        disabled={sending}
        data-chat-input
      />
      {(pendingAttachmentName || attachmentError || voice.recording || voice.transcribing) && (
        <InlineHint data-danger={attachmentError ? 'true' : undefined}>
          {attachmentError
            ? attachmentError
            : pendingAttachmentName
              ? `已附图片：${pendingAttachmentName}`
              : voice.recording
                ? '正在录音，点击话筒结束并识别…'
                : '正在识别语音…'}
        </InlineHint>
      )}
      <ComposerTools>
        {voice.sttAvailable && (
          <ToolButton
            type="button"
            $active={voice.recording}
            disabled={sending}
            onClick={voice.toggleRecording}
            title={voice.recording ? '结束并识别' : '语音输入'}
          >
            {voice.recording ? '⏹ 停止' : voice.transcribing ? '… 识别中' : '🎤 语音'}
          </ToolButton>
        )}
        <ToolButton
          type="button"
          disabled={sending}
          onClick={() => fileInputRef.current?.click()}
          title="发送图片"
        >
          🖼 发图
        </ToolButton>
        {pendingAttachmentName && (
          <ToolButton type="button" disabled={sending} onClick={onClearAttachment} title="取消附件">
            取消附件
          </ToolButton>
        )}
        <HiddenFileInput
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          data-chat-file
        />
        <ToolsSpacer />
        <SendButton type="button" disabled={!canSend} onClick={handleSend} data-chat-send>
          {sending ? '发送中…' : '发送'}
        </SendButton>
      </ComposerTools>
    </ComposerBar>
  );
};
