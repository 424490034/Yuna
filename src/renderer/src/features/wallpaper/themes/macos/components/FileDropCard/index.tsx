import React, { ReactNode, useCallback, useRef, useState } from 'react';
import { FileDragger } from '../../../../../../components/FileDragger';
import styled from 'styled-components';
import { IconPack } from '../../../../../../components/Icon';
import { DocDetail } from '@icon-park/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useFileDropOpen } from '../../hooks/useFileDropOpen';
import { useFileDropConvert } from '../../hooks/useFileDropConvert';
import { FileDropConvertMenu } from '../FileDropConvertMenu';
import { useDockMetrics } from '../../providers';

type FileDropCardProps = {
  bottom: number;
  children?: ReactNode;
};

export const FileDropCard = ({ bottom, children }: FileDropCardProps) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const { safeArea } = useDockMetrics();
  // info 拖放松手坐标（供格式网格跟随光标定位）
  const dropPositionRef = useRef({ x: 0, y: 0 });

  const [, { onFileDropOpen }] = useFileDropOpen();
  const convert = useFileDropConvert(onFileDropOpen);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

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

  // info 拖入完成：打开转换格式网格
  const handleResolve = useCallback(
    (entries: Array<{ file: File; path: string; name: string }>) => {
      convert.openForDrop(entries, dropPositionRef.current);
    },
    [convert],
  );

  return (
    <div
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
          background: 'rgba(0,0,0,0)',
        }}
        onResolve={handleResolve}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <Wrapper $isDragOver={isDragOver}>
          {children}
          <AnimatePresence>
            {isDragOver && (
              <Content
                initial={{ opacity: 0, scale: 0.8, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.8, y: 20 }}
                transition={{ type: 'spring' as const, stiffness: 300, damping: 20 }}
              >
                <IconWrapper
                  animate={{ y: [0, -10, 0] }}
                  transition={{
                    repeat: Infinity,
                    duration: 1.5,
                    ease: 'easeInOut',
                  }}
                >
                  <IconPack Comp={DocDetail} size={48} color="#fff" />
                </IconWrapper>
                <Text>松开选择转换格式</Text>
              </Content>
            )}
          </AnimatePresence>
        </Wrapper>
      </FileDragger>
      <FileDropConvertMenu
        menu={convert.menu}
        onSelectFormat={(formatId) => void convert.selectFormat(formatId)}
        onOpen={convert.handleOpen}
        onClose={convert.close}
      />
    </div>
  );
};

const Wrapper = styled.div<{ $isDragOver: boolean }>`
  width: 100%;
  height: 100%;
  background: ${(props) =>
    props.$isDragOver ? 'rgba(0, 0, 0, 0.4)' : 'rgba(0,0,0,0)'};
  transition: all 0.3s;
  border-radius: 8px;
  border: ${(props) =>
    props.$isDragOver ? '2px dashed rgba(255, 255, 255, 0.6)' : 'none'};
  display: flex;
  align-items: center;
  justify-content: center;
  backdrop-filter: ${(props) => (props.$isDragOver ? 'blur(4px)' : 'none')};
`;

const Content = styled(motion.div)`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  pointer-events: none;
`;

const IconWrapper = styled(motion.div)`
  display: flex;
  align-items: center;
  justify-content: center;
  filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.2));
`;

const Text = styled.span`
  font-size: 18px;
  font-weight: 600;
  color: white;
  text-shadow: 0 2px 4px rgba(0, 0, 0, 0.4);
  letter-spacing: 1px;
`;
