/**
 * ChatComposer — 一体化输入区（附图 pill / 发送圆形键 / 待发送预览 / 拖拽高亮）。
 */
import React, { useState } from 'react';
import type { ChatPanelComposerController } from '../hooks/useChatPanelComposer';
import { useTooltip } from './Tooltip';
import {
  AttachLabel,
  ComposerBar,
  ComposerSpacer,
  ComposerWrap,
  HiddenFile,
  PreviewImg,
  PreviewMeta,
  PreviewRow,
  SendButton,
  SendSpinner,
  TextArea,
  ToolButton,
} from '../chatPanel.styles';

/** 发送箭头图标 */
const SendIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path
      d="M12 19V6M6 12l6-6 6 6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** 组件入参 */
export interface ChatComposerProps {
  /** 输入控制器 */
  composer: ChatPanelComposerController;
}

/** 对话输入区 */
export const ChatComposer: React.FC<ChatComposerProps> = ({ composer }) => {
  const { attachments } = composer;
  /** 拖拽落点高亮 */
  const [dragOver, setDragOver] = useState(false);
  /** 附图按钮悬浮提示 */
  const attachTip = useTooltip('附一张图（也可以直接粘贴）');
  /** 待发送图片 */
  const pending = attachments.pendingAttachment;

  return (
    <ComposerWrap
      $dragOver={dragOver}
      onDragEnter={() => setDragOver(true)}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragOver(false);
        }
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        attachments.handleDrop(event);
        setDragOver(false);
      }}
      onPaste={attachments.handlePaste}
    >
      {pending ? (
        <PreviewRow>
          <PreviewImg src={pending.previewUrl} alt="待发送的图片" />
          <PreviewMeta>
            {pending.width > 0 && pending.height > 0
              ? `${pending.width}×${pending.height}`
              : pending.name}
          </PreviewMeta>
          <ComposerSpacer />
          <ToolButton type="button" onClick={attachments.clear}>
            移除
          </ToolButton>
        </PreviewRow>
      ) : null}
      <TextArea
        ref={composer.inputRef}
        value={composer.draft}
        rows={2}
        $busy={composer.sending}
        placeholder="说点什么…（Enter 发送，Shift+Enter 换行）"
        onChange={(event) => composer.setDraft(event.target.value)}
        onKeyDown={composer.handleKeyDown}
        onCompositionStart={composer.onCompositionStart}
        onCompositionEnd={composer.onCompositionEnd}
      />
      <ComposerBar>
        <AttachLabel {...attachTip.handlers}>
          附图
          <HiddenFile
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) {
                attachments.handlePickFile(file);
              }
            }}
          />
        </AttachLabel>
        <ComposerSpacer />
        <SendButton
          type="button"
          aria-label={composer.sending ? '生成中' : '发送'}
          disabled={composer.sending}
          onClick={composer.send}
        >
          {composer.sending ? <SendSpinner aria-hidden="true" /> : <SendIcon />}
        </SendButton>
      </ComposerBar>
      {attachTip.node}
    </ComposerWrap>
  );
};
