import React, { ReactNode, useCallback, useState } from 'react';
import { FileDragger } from '../../../../../../components/FileDragger';
import styled from 'styled-components';
import { IconPack } from '../../../../../../components/Icon';
import { DocDetail } from '@icon-park/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useFileDropOpen } from '../../hooks/useFileDropOpen';
import { useDockMetrics } from '../../providers';

type FileDropCardProps = {
  bottom: number;
  children?: ReactNode;
};

export const FileDropCard = ({ bottom, children }: FileDropCardProps) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const { safeArea } = useDockMetrics();

  const [, { onFileDropOpen }] = useFileDropOpen();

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

  const handleDrop = useCallback(() => {
    setIsDragOver(false);
  }, []);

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
        onResolve={onFileDropOpen}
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
                <Text>松开即可打开该文件</Text>
              </Content>
            )}
          </AnimatePresence>
        </Wrapper>
      </FileDragger>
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
