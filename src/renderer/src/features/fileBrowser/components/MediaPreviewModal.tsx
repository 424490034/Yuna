/**
 * 文件共享浏览器 — 媒体预览模态框
 * 使用 antd Modal 支持图片大图预览和视频播放
 */
import React, { useMemo } from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import { FileItem } from '../types';
import { VIDEO_MIME_MAP } from '../consts';

type MediaPreviewModalProps = {
  /** 要预览的文件 */
  file: FileItem | null;
  /** 关闭回调 */
  onClose: () => void;
};

export const MediaPreviewModal: React.FC<MediaPreviewModalProps> = ({
  file,
  onClose,
}) => {
  /** 根据文件扩展名获取视频 MIME 类型 */
  const videoMime = useMemo(() => {
    if (file?.type !== 'video') return '';
    const ext = file.extension.replace('.', '');

    return VIDEO_MIME_MAP[ext] || 'video/mp4';
  }, [file]);

  /** 是否有文件需要预览 */
  const isOpen = file !== null;

  return (
    <Modal
      title={file?.name}
      open={isOpen}
      onCancel={onClose}
      width="80vw"
      footer={null}
      destroyOnClose
      styles={{
        body: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
          maxHeight: '70vh',
        },
      }}
    >
      {file?.type === 'image' && (
        <PreviewImage src={file.href} alt={file.name} />
      )}
      {file?.type === 'video' && (
        <PreviewVideo controls autoPlay>
          <source src={file.href} type={videoMime} />
          您的浏览器不支持视频播放。
        </PreviewVideo>
      )}
    </Modal>
  );
};

/** 预览图片，最大宽度适应容器，保持比例 */
const PreviewImage = styled.img`
  max-width: 100%;
  max-height: 70vh;
  object-fit: contain;
`;

/** 预览视频，最大宽度适应容器，保持比例 */
const PreviewVideo = styled.video`
  max-width: 100%;
  max-height: 70vh;
  outline: none;
`;
