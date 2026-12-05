/**
 * 消息媒体附件条：消费工具结果的 mediaPath/displayTargets。
 * 字段缺失或无目标时整块不渲染；存在时逐项签发预览地址并交给纯展示层。
 */

import { useI18n } from '../../../i18n/I18nContext';
import { useMediaAttachmentItems, useMediaAttachmentPreview } from '../../../hooks/useMediaAttachment';
import type { MediaAttachmentItem } from '../../../utils/mediaAttachmentCore';
import { MediaAttachmentView } from './MediaAttachmentView';

/** 媒体附件条 props */
export interface AgentMediaAttachmentsProps {
  /** 图片实际来源文件绝对路径 */
  mediaPath?: string;
  /** 结果对应的展示目标列表 */
  displayTargets?: string[];
  /** 图片显示宽（真实字段存在时） */
  width?: number;
  /** 图片显示高（真实字段存在时） */
  height?: number;
  /** 点击文件产物打开预览（缺省仅展示不可点） */
  onOpenFile?: (path: string) => void;
}

/** 单条媒体项：签发预览地址后交给纯展示层 */
function MediaAttachmentItemView({
  item,
  onOpenFile,
}: {
  item: MediaAttachmentItem;
  onOpenFile?: (path: string) => void;
}) {
  const { t } = useI18n();
  const { loading, src, error } = useMediaAttachmentPreview(item);
  return (
    <MediaAttachmentView
      item={item}
      loading={loading}
      src={src}
      error={error}
      onOpenFile={onOpenFile}
      t={t}
    />
  );
}

/** 消息媒体附件条：字段缺失或无目标时不渲染任何节点 */
export function AgentMediaAttachments({
  mediaPath,
  displayTargets,
  width,
  height,
  onOpenFile,
}: AgentMediaAttachmentsProps) {
  const items = useMediaAttachmentItems({ mediaPath, displayTargets, width, height });
  if (items.length === 0) {
    return null;
  }
  return (
    <div className="ref-msg-media-strip">
      {items.map((item) => (
        <MediaAttachmentItemView key={item.key} item={item} onOpenFile={onOpenFile} />
      ))}
    </div>
  );
}
