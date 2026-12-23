/**
 * 语音讨论底部控制：麦克风按钮（muted 切换 + 斜线图标态）/ 黑色「结束」文字胶囊
 * （全窗唯一文字按钮，converging 期间 loading）/ 附件按钮（antd Upload 读文本）。
 */

import type { ReactElement } from 'react';
import { Upload } from 'antd';
import { useI18n } from '../../i18n';

/** 底部控制入参 */
interface VoiceControlsProps {
  /** 麦克风静音 */
  muted: boolean;
  /** 收敛进行中（结束按钮 loading） */
  converging: boolean;
  /** 附件上行进行中（附件按钮 loading + 防重复触发） */
  uploading: boolean;
  /** 麦克风切换 */
  onToggleMuted: () => void;
  /** 结束讨论 */
  onEnd: () => void;
  /** 附件文件选择（hook 已含超限/读取失败提示） */
  onAttachFile: (file: File) => void;
}

/** 麦克风图标 */
function MicIcon(): ReactElement {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <rect x="7.5" y="2.5" width="5" height="9" rx="2.5" />
      <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" />
    </svg>
  );
}

/** 附件图标 */
function AttachIcon(): ReactElement {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13.5 6l-6.2 6.2a2.3 2.3 0 0 0 3.2 3.2l6.4-6.4a4 4 0 0 0-5.7-5.7L4.6 9.9a5.8 5.8 0 0 0 8.2 8.2l4.7-4.7" />
    </svg>
  );
}

/** 底部控制组件 */
export function VoiceControls({ muted, converging, uploading, onToggleMuted, onEnd, onAttachFile }: VoiceControlsProps) {
  const { t } = useI18n();
  return (
    <div className="ref-vc-controls">
      <button
        type="button"
        className={`ref-vc-cbtn${muted ? ' is-muted' : ''}`}
        title={t('vc.mic')}
        aria-label={t('vc.mic')}
        onClick={onToggleMuted}
      >
        <MicIcon />
        {muted && <span className="ref-vc-cbtn-slash" aria-hidden="true" />}
      </button>
      <button
        type="button"
        className={`ref-vc-cbtn ref-vc-cbtn--end${converging ? ' is-loading' : ''}`}
        onClick={onEnd}
        disabled={converging}
        aria-busy={converging}
      >
        {converging && <span className="ref-vc-end-spinner" aria-hidden="true" />}
        <span>{t('vc.end')}</span>
      </button>
      <Upload beforeUpload={(file) => {
        onAttachFile(file);
        return false;
      }} showUploadList={false} disabled={uploading}>
        <button
          type="button"
          className={`ref-vc-cbtn${uploading ? ' is-loading' : ''}`}
          title={t('vc.attach')}
          aria-label={t('vc.attach')}
          disabled={uploading}
          aria-busy={uploading}
        >
          {uploading && <span className="ref-vc-end-spinner" aria-hidden="true" />}
          {!uploading && <AttachIcon />}
        </button>
      </Upload>
    </div>
  );
}
