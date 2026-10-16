/**
 * 文件共享浏览器 — 文件卡片列表组件
 * 窄屏（移动端）下替代表格展示文件列表，卡片式布局提升竖屏可读性与触控体验
 */
import React, { useCallback, useMemo } from 'react';
import { Empty } from 'antd';
import { DownloadOutlined, RightOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../styles/Color';
import { FontSize } from '../../../styles/FontSize';
import { FontWeight } from '../../../styles/FontWeight';
import { FileItem } from '../types';
import {
  DEFAULT_FILE_ICON,
  FILE_TYPE_ICON,
  FILE_TYPE_LABEL,
  filterByName,
  formatDate,
  formatFileSize,
} from '../utils/fileMeta';

type FileCardListProps = {
  /** 过滤后的文件列表 */
  files: FileItem[];
  /** 搜索关键词 */
  searchValue: string;
  /** 点击文件夹导航回调 */
  onFolderNavigate: (href: string) => void;
  /** 点击图片/视频预览回调 */
  onMediaPreview: (file: FileItem) => void;
  /** 是否为深色模式 */
  isDark: boolean;
};

export const FileCardList: React.FC<FileCardListProps> = ({
  files,
  searchValue,
  onFolderNavigate,
  onMediaPreview,
  isDark,
}) => {
  /** 搜索过滤后的文件列表 */
  const filtered = useMemo<FileItem[]>(
    () => filterByName(files, searchValue),
    [files, searchValue],
  );

  /** 卡片点击行为：与表格行保持一致 */
  const handleCardClick = useCallback(
    (record: FileItem) => {
      if (record.type === 'directory') {
        onFolderNavigate(record.href);
      } else if (record.type === 'image' || record.type === 'video') {
        onMediaPreview(record);
      } else {
        window.open(record.href, '_blank', 'noopener,noreferrer');
      }
    },
    [onFolderNavigate, onMediaPreview],
  );

  if (filtered.length === 0) {
    return (
      <EmptyWrapper>
        <Empty
          description={searchValue.trim() ? '未找到匹配文件' : '暂无文件'}
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      </EmptyWrapper>
    );
  }

  return (
    <CardList>
      {filtered.map((record) => {
        const icon = FILE_TYPE_ICON[record.type] || DEFAULT_FILE_ICON;
        const sizeText =
          record.type === 'directory' ? '-' : formatFileSize(record.size);
        const metaText = `${sizeText} · ${FILE_TYPE_LABEL[record.type] || '其它'} · ${formatDate(record.modifiedAt)}`;
        // 卡片动作语义：目录导航 / 媒体预览 / 其它文件下载
        const isDirectory = record.type === 'directory';
        const isMedia = record.type === 'image' || record.type === 'video';
        const actionLabel = isDirectory
          ? `打开文件夹 ${record.name}`
          : isMedia
            ? `预览 ${record.name}`
            : `下载 ${record.name}`;

        return (
          <Card
            key={record.href}
            isDark={isDark}
            role="button"
            tabIndex={0}
            aria-label={actionLabel}
            onClick={() => handleCardClick(record)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleCardClick(record);
              }
            }}
          >
            <CardIcon>{icon}</CardIcon>
            <CardMain>
              <CardName isDark={isDark}>{record.name}</CardName>
              <CardMeta isDark={isDark}>{metaText}</CardMeta>
            </CardMain>
            {isDirectory && (
              <CardArrow isDark={isDark}>
                <RightOutlined />
              </CardArrow>
            )}
            {!isDirectory && !isMedia && (
              <CardArrow isDark={isDark}>
                <DownloadOutlined />
              </CardArrow>
            )}
          </Card>
        );
      })}
    </CardList>
  );
};

/** 卡片列表容器，竖向排列 */
const CardList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 单个文件卡片 */
const Card = styled.div<{ isDark: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 10px 12px;
  border: 1px solid ${({ isDark }) => (isDark ? '#2d2d44' : Color.BorderColor)};
  border-radius: 10px;
  background: ${({ isDark }) => (isDark ? '#1e1e2e' : '#ffffff')};
  cursor: pointer;
  transition: background 0.2s ease;
  -webkit-tap-highlight-color: transparent;

  &:focus-visible {
    outline: 2px solid #2c68ff;
    outline-offset: 2px;
  }

  &:active {
    background: ${({ isDark }) =>
      isDark ? 'rgba(44,104,255,0.12)' : 'rgba(44,104,255,0.08)'};
  }
`;

/** 卡片左侧图标 */
const CardIcon = styled.span`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  font-size: ${FontSize.XXXLarge};
`;

/** 卡片中间主体 */
const CardMain = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/** 文件名 */
const CardName = styled.span<{ isDark: boolean }>`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${({ isDark }) => (isDark ? '#e0e0e0' : '#333333')};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 文件元信息（大小 · 类型 · 时间） */
const CardMeta = styled.span<{ isDark: boolean }>`
  font-size: ${FontSize.Small};
  color: ${({ isDark }) => (isDark ? '#888' : '#767676')};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 文件夹箭头 */
const CardArrow = styled.span<{ isDark: boolean }>`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  color: ${({ isDark }) => (isDark ? '#7a7a7a' : '#8c8c8c')};
  font-size: ${FontSize.Small};
`;

/** 空状态容器 */
const EmptyWrapper = styled.div`
  padding: 40px 0;
  display: flex;
  justify-content: center;
`;
