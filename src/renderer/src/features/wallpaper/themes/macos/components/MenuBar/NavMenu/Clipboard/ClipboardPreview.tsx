import React from 'react';
import styled from 'styled-components';
import { Image } from 'antd';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { ClipboardHistoryItem } from '../../../../../../../../apis/clipboard';

const PreviewWrapper = styled.div`
  max-width: 300px;
  max-height: 220px;
  overflow: auto;
  color: var(--theme-text-primary);

  &::-webkit-scrollbar {
    width: 6px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.2);
    border-radius: 3px;
  }
`;

const PreviewText = styled.div`
  white-space: pre-wrap;
  word-break: break-all;
  font-size: ${FontSize.Medium};
  line-height: 1.5;
`;

const PreviewImage = styled(Image)`
  width: 300px;
  height: 200px;
  object-fit: contain;
  display: block;
  border-radius: 6px;
`;

const PreviewFileList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const PreviewFileItem = styled.div`
  font-size: ${FontSize.Medium};
  line-height: 1.4;
  word-break: break-all;
  color: var(--theme-text-primary);
`;

const InvalidPreview = styled.div`
  font-size: ${FontSize.Medium};
  line-height: 1.5;
  color: var(--theme-text-secondary);
`;

export const parseFilePaths = (content: string): string[] => {
  try {
    const value: unknown = JSON.parse(content);
    if (!Array.isArray(value)) return [];
    if (!value.every((v) => typeof v === 'string')) return [];
    return value;
  } catch {
    return [];
  }
};

export const getClipboardStatusText = (item: ClipboardHistoryItem): string => {
  if (item.status === 'missing') return '记录已失效，无法回放';
  if (item.status === 'corrupt') return '记录已损坏，无法回放';
  if (item.status === 'partial') return '部分文件已失效，将仅回放可用文件';
  return '';
};

export const isClipboardItemInvalid = (item: ClipboardHistoryItem): boolean => {
  return item.status === 'missing' || item.status === 'corrupt';
};

export const getItemDisplayText = (item: ClipboardHistoryItem): string => {
  const statusText = getClipboardStatusText(item);
  if (statusText) return `${statusText}：${item.description ?? item.content}`;
  if (item.type === 'text') return item.content;
  if (item.type === 'image') return item.description ?? '图片';
  const files = parseFilePaths(item.content);
  if (files.length === 0) return item.description ?? '文件';
  if (files.length === 1) return `文件：${files[0]}`;
  return item.description ?? `文件：${files[0]} 等 ${files.length} 个`;
};

export const getItemSearchText = (item: ClipboardHistoryItem): string => {
  if (item.type === 'text') return item.content;
  if (item.type === 'image') return item.description ?? '';
  const files = parseFilePaths(item.content);
  return `${item.description ?? ''} ${files.join('\n')}`;
};

export const getPreviewContent = (item: ClipboardHistoryItem) => {
  const statusText = getClipboardStatusText(item);

  if (isClipboardItemInvalid(item)) {
    return (
      <PreviewWrapper onClick={(e) => e.stopPropagation()}>
        <InvalidPreview>{statusText}</InvalidPreview>
      </PreviewWrapper>
    );
  }

  if (item.type === 'image') {
    return (
      <PreviewWrapper
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
        }}
      >
        <PreviewImage src={item.content} alt="" draggable={false} />
      </PreviewWrapper>
    );
  }

  if (item.type === 'file') {
    const files = parseFilePaths(item.content);
    return (
      <PreviewWrapper onClick={(e) => e.stopPropagation()}>
        <PreviewFileList>
          {(statusText ? [statusText] : [])
            .concat(item.description ? [item.description] : [])
            .concat(files)
            .slice(0, 12)
            .map((line, idx) => (
              <PreviewFileItem key={`${idx}-${line}`}>{line}</PreviewFileItem>
            ))}
        </PreviewFileList>
      </PreviewWrapper>
    );
  }

  return (
    <PreviewWrapper onClick={(e) => e.stopPropagation()}>
      <PreviewText>{item.content}</PreviewText>
    </PreviewWrapper>
  );
};
