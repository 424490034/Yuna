/**
 * Brief 卡会议记录 Modal 子组件：fs:readFile 懒加载逐字稿，兜底 EditorThemeModal 只读展示。
 * 状态由父级 BriefCard 持有（open/text/loading），本组件纯展示；读取触发时机与幂等留在父级。
 */

import type { DesignBrief } from '../../../../../../../../shared/ide/discussionSettings';
import { EditorThemeModal } from '../../components/common/editorThemeModal.styles';
import { useI18n } from '../../i18n';

/** 会议记录 Modal 入参 */
export interface BriefTranscriptModalProps {
  /** Modal 开合 */
  open: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 逐字稿全文（读取中为 null） */
  text: string | null;
  /** 读取中 */
  loading: boolean;
  /** 逐字稿读取失败/为空的兜底文案 */
  emptyText: string;
}

/** Brief 卡会议记录 Modal 子组件 */
export function BriefTranscriptModal({ open, onClose, text, loading, emptyText }: BriefTranscriptModalProps) {
  const { t } = useI18n();

  return (
    <EditorThemeModal
      open={open}
      title={t('vc.briefTranscriptTitle')}
      footer={null}
      onCancel={onClose}
      width={720}
    >
      <div className="ref-vb-transcript">
        {loading ? (
          <div className="ref-inline-spinner" aria-hidden="true" />
        ) : text ? (
          <pre className="ref-vb-transcript-pre">{text}</pre>
        ) : (
          <div className="ref-vb-transcript-empty">{emptyText}</div>
        )}
      </div>
    </EditorThemeModal>
  );
}

/** 会话记录相对路径拼接（checkpointPath 为目录相对路径，逐字稿固定 discussion.md） */
export function transcriptRelPath(brief: DesignBrief): string {
  const dir = brief.checkpointPath || ['.yuna', 'discussions', brief.sessionId].join('/');
  return `${dir.replace(/\/+$/, '')}/discussion.md`;
}
