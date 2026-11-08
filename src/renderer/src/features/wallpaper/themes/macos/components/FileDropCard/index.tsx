import React, { ReactNode, useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileDragger } from '../../../../../../components/FileDragger';
import { IconPack } from '../../../../../../components/Icon';
import { DocDetail } from '@icon-park/react';
import { motion } from 'framer-motion';
import { useFileDropOpen } from '../../hooks/useFileDropOpen';
import { useFileDropConvert } from '../../hooks/useFileDropConvert';
import { FileDropConvertMenu } from '../FileDropConvertMenu';
import { useDockMetrics } from '../../providers';
import {
  CaptureLayer,
  DropHintCard,
  DropHintIcon,
  DropHintOverlay,
  DropHintText,
  DropHintTitle,
} from './styles';

type FileDropCardProps = {
  bottom: number;
  children?: ReactNode;
};

export const FileDropCard = ({ bottom, children }: FileDropCardProps) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const { safeArea } = useDockMetrics();
  // info 拖放松手坐标（供格式圆盘跟随光标定位）
  const dropPositionRef = useRef({ x: 0, y: 0 });

  const [, { onFileDropOpen }] = useFileDropOpen();
  const convert = useFileDropConvert(onFileDropOpen);
  const { openForDrop, close: closeMenu } = convert;

  const handleDragEnter = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
      setIsDragOver(true);
    },
    [closeMenu],
  );

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) {
      return;
    }
    setIsDragOver(false);
  }, []);

  // info 记录落点坐标并关闭拖拽高亮
  const handleDrop = useCallback((e: React.DragEvent) => {
    setIsDragOver(false);
    dropPositionRef.current = { x: e.clientX, y: e.clientY };
  }, []);

  // info 拖入完成：打开转换格式圆盘
  const handleResolve = useCallback(
    (entries: Array<{ file: File; path: string; name: string }>) => {
      openForDrop(entries, dropPositionRef.current);
    },
    [openForDrop],
  );

  return (
    <CaptureLayer
      style={{
        position: 'absolute',
        top: safeArea.top,
        left: safeArea.left,
        right: safeArea.right,
        bottom: bottom,
        zIndex: 0,
      }}
    >
      <FileDragger
        style={{
          background: 'transparent',
        }}
        onResolve={handleResolve}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {children}
      </FileDragger>
      {createPortal(
        isDragOver ? (
          <DropHintOverlay>
            <DropHintCard>
              <DropHintIcon>
                <motion.div
                  animate={{ y: [0, -6, 0] }}
                  transition={{ repeat: Infinity, duration: 1.6, ease: 'easeInOut' }}
                >
                  <IconPack Comp={DocDetail} size={32} color="var(--theme-accent)" />
                </motion.div>
              </DropHintIcon>
              <DropHintTitle>松开以转换文件</DropHintTitle>
              <DropHintText>支持图片、文档、音视频等格式，转换结果保存在原文件目录</DropHintText>
            </DropHintCard>
          </DropHintOverlay>
        ) : null,
        document.body,
      )}
      <FileDropConvertMenu
        menu={convert.menu}
        onSelectFormat={(formatId) => void convert.selectFormat(formatId)}
        onOpen={convert.handleOpen}
        onClose={convert.close}
      />
    </CaptureLayer>
  );
};
