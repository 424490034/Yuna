/**
 * HistoryAttachmentImage — 历史轮次里的用户图片（attachmentId → dataURL 展示）。
 *
 * 按需向主进程取压缩后的 dataURL（仅展示，不重新落盘）；加载失败静默不占位。
 */
import React, { useEffect, useState } from 'react';
import { usePetAttachmentRpc } from '../../../../../apis/ai/petDesktop';
import { BubbleImg, ImgButton } from '../chatPanel.styles';
import { useTooltip } from './Tooltip';

/** 组件入参 */
export interface HistoryAttachmentImageProps {
  /** 附件 id */
  attachmentId: string;
  /** 图片说明 */
  alt: string;
  /** 点击放大 */
  onOpen: (url: string) => void;
}

/** 历史用户图片 */
export const HistoryAttachmentImage: React.FC<HistoryAttachmentImageProps> = ({
  attachmentId,
  alt,
  onOpen,
}) => {
  /** 图片 dataURL（空=加载中/失败） */
  const [url, setUrl] = useState('');
  /** 附件取图 RPC */
  const [, fetchAttachment] = usePetAttachmentRpc();
  /** 自绘悬浮提示 */
  const tip = useTooltip('点开看大图');

  /** 取图（附件 id 变化重取；卸载后丢弃响应） */
  useEffect(() => {
    let active = true;
    setUrl('');
    void fetchAttachment({ data: { action: 'attachment:dataUrl', attachmentId } })
      .then((response) => {
        const dataUrl = response?.data?.dataUrl;
        if (active && response?.data?.ok && dataUrl) {
          setUrl(dataUrl);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [attachmentId, fetchAttachment]);

  if (!url) {
    return null;
  }
  return (
    <>
      <ImgButton
        type="button"
        aria-label="点开看大图"
        {...tip.handlers}
        onClick={() => onOpen(url)}
      >
        <BubbleImg src={url} alt={alt} loading="lazy" />
      </ImgButton>
      {tip.node}
    </>
  );
};
