/**
 * QuickChatBody — 快速对话弹框的输入框、图标工具行、图片预览与录音交互。
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { usePetVoiceInput } from '../../WhalePet/hooks/usePetVoiceInput';
import { CameraIcon, MicIcon, PictureIcon } from '../quickChatIcons';
import {
  QuickChatActions,
  QuickChatAttach,
  QuickChatAttachRemove,
  QuickChatError,
  QuickChatFileInput,
  QuickChatHint,
  QuickChatIcon,
  QuickChatIconButton,
  QuickChatInput,
  QuickChatThumb,
} from '../quickChat.styles';
import type { QuickChatComposerController } from '../hooks/useQuickChatComposer';

/** 组件入参 */
export interface QuickChatBodyProps {
  /** 输入控制器 */
  composer: QuickChatComposerController;
}

/** 快速对话输入主体 */
export const QuickChatBody: React.FC<QuickChatBodyProps> = ({ composer }) => {
  /** 语音输入（按住说话） */
  const {
    transcript,
    clearTranscript,
    recording,
    transcribing,
    sttAvailable,
    startRecording,
    stopAndTranscribe,
  } = usePetVoiceInput();
  /** 麦克风是否按住 */
  const micHeldRef = useRef(false);

  /** 转写结果插入光标处 */
  useEffect(() => {
    if (!transcript) {
      return;
    }
    const input = composer.textareaRef.current;
    const from = input?.selectionStart ?? composer.draft.length;
    const to = input?.selectionEnd ?? from;
    composer.setDraft(composer.draft.slice(0, from) + transcript + composer.draft.slice(to));
    clearTranscript();
    requestAnimationFrame(() => {
      if (!input) {
        return;
      }
      const caret = from + transcript.length;
      input.focus();
      input.setSelectionRange(caret, caret);
    });
  }, [transcript, clearTranscript, composer]);

  /** 录音已启动但松手早于启动完成：立即收尾 */
  useEffect(() => {
    if (recording && !micHeldRef.current) {
      stopAndTranscribe();
    }
  }, [recording, stopAndTranscribe]);

  /** 按住说话 */
  const handleMicDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || composer.sending) {
        return;
      }
      event.preventDefault();
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // info 指针已失焦时忽略，录音上限由底层兜底
      }
      if (!sttAvailable) {
        composer.flash('语音识别未就绪，可在设置中配置');
        return;
      }
      micHeldRef.current = true;
      void startRecording();
    },
    [composer, sttAvailable, startRecording],
  );

  /** 松手结束录音 */
  const handleMicUp = useCallback(() => {
    micHeldRef.current = false;
    if (recording) {
      stopAndTranscribe();
    }
  }, [recording, stopAndTranscribe]);

  /** 提示行（临时提示优先，其次录音状态） */
  const visibleHint = composer.hint
    ? composer.hint
    : recording
      ? '录音中…松开结束'
      : transcribing
        ? '识别中…'
        : '';

  return (
    <>
      <QuickChatInput
        ref={composer.textareaRef}
        $height={composer.inputHeight}
        value={composer.draft}
        rows={1}
        maxLength={2000}
        placeholder="说点什么…"
        disabled={composer.sending}
        onChange={(event) => composer.setDraft(event.target.value)}
        onKeyDown={composer.handleKeyDown}
        onCompositionStart={composer.onCompositionStart}
        onCompositionEnd={composer.onCompositionEnd}
        data-chat-input
      />
      <QuickChatActions>
        <QuickChatIconButton
          type="button"
          disabled={composer.sending}
          onClick={() => composer.fileInputRef.current?.click()}
          title="上传图片"
        >
          <QuickChatIcon><PictureIcon /></QuickChatIcon>
        </QuickChatIconButton>
        <QuickChatIconButton
          type="button"
          disabled={composer.sending || composer.capturing}
          onClick={composer.handleCapture}
          title="截取当前屏幕"
        >
          <QuickChatIcon><CameraIcon /></QuickChatIcon>
        </QuickChatIconButton>
        <QuickChatIconButton
          type="button"
          disabled={composer.sending || transcribing}
          $recording={recording}
          onPointerDown={handleMicDown}
          onPointerUp={handleMicUp}
          onPointerCancel={handleMicUp}
          title="按住说话"
        >
          <QuickChatIcon><MicIcon /></QuickChatIcon>
        </QuickChatIconButton>
        <QuickChatFileInput
          ref={composer.fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) {
              composer.handlePickFile(file);
            }
          }}
          data-chat-file
        />
        {composer.pendingAttachment && (
          <QuickChatAttach>
            <QuickChatThumb src={composer.pendingAttachment.previewUrl} alt="已选图片" />
            <QuickChatAttachRemove type="button" onClick={composer.clear} title="移除图片">
              ✕
            </QuickChatAttachRemove>
          </QuickChatAttach>
        )}
      </QuickChatActions>
      {visibleHint && <QuickChatHint>{visibleHint}</QuickChatHint>}
      {composer.error && (
        <QuickChatError role="alert" data-chat-hint>
          {composer.error}
        </QuickChatError>
      )}
    </>
  );
};
