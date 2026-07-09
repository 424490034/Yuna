import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileOutlined, FileTextOutlined, PictureOutlined, SearchOutlined } from '@ant-design/icons';
import { Input } from 'antd';
import styled from 'styled-components';
import {
  useClipboardHistory,
  useReplayClipboard,
} from '../../../../../../../../apis/clipboard';
import { Popover } from '../../../../../../../../components/Popover';
import { useMessage } from '../../../../../../../../hooks/useMessage';
import type { ClipboardHistoryItem } from '../../../../../../../../apis/clipboard';
import { FontSize } from '../../../../../../../../styles/FontSize';
import type { MacMenuItem } from '../../../../providers/ContextMenuProvider';
import {
  getClipboardStatusText,
  getItemDisplayText,
  getItemSearchText,
  getPreviewContent,
  isClipboardItemInvalid,
} from './ClipboardPreview';

const Container = styled.div`
  width: 300px;
  display: flex;
  flex-direction: column;
  max-height: 400px;
`;

const ListContainer = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 8px 0;
  max-height: 350px;

  &::-webkit-scrollbar {
    width: 6px;
  }

  &::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.2);
    border-radius: 3px;
  }
`;

const ListItem = styled.div<{ $invalid: boolean }>`
  padding: 8px 12px;
  cursor: ${({ $invalid }) => ($invalid ? 'not-allowed' : 'pointer')};
  display: flex;
  align-items: flex-start;
  gap: 8px;
  transition: background 0.2s;
  opacity: ${({ $invalid }) => ($invalid ? 0.55 : 1)};

  &:hover {
    background: var(--theme-bg-tertiary);
  }
`;

const Index = styled.span`
  color: var(--theme-text-secondary);
  font-size: ${FontSize.Small};
  min-width: 20px;
  margin-top: 2px;
`;

const TypeIcon = styled.span`
  width: 16px;
  min-width: 16px;
  height: 16px;
  margin-top: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--theme-text-secondary);
`;

const ImageThumb = styled.img`
  width: 48px;
  height: 32px;
  object-fit: cover;
  border-radius: 6px;
  display: block;
`;

const Content = styled.div`
  flex: 1;
  font-size: ${FontSize.Medium};
  color: var(--theme-text-primary);
  line-height: 1.4;

  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
  word-break: break-all;
  max-width: 260px;
`;

const SearchContainer = styled.div`
  padding: 8px 12px;
  border-top: 1px solid var(--theme-border-primary);
  background: var(--theme-glass-bg);
  position: sticky;
  bottom: 0;
`;

type ClipboardPanelProps = {
  item: MacMenuItem;
  onDone?: () => void;
};

export const ClipboardPanel: React.FC<ClipboardPanelProps> = ({ item, onDone }) => {
  void item;
  const [{ data, loading }, run] = useClipboardHistory(true);
  const [, replayClipboard] = useReplayClipboard();
  const [searchText, setSearchText] = useState('');
  const { success, error } = useMessage();

  const historyList = useMemo(() => {
    if (!data?.list) return [];
    const q = searchText.trim().toLowerCase();
    if (!q) return data.list;
    return data.list.filter((item) =>
      getItemSearchText(item).toLowerCase().includes(q),
    );
  }, [data?.list, searchText]);

  useEffect(() => {
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCopy = useCallback(
    (item: ClipboardHistoryItem) => {
      try {
        if (isClipboardItemInvalid(item)) {
          error(getClipboardStatusText(item) || '记录已失效');
          return;
        }

        replayClipboard({ data: { id: item.id } })
          .then((res) => {
            if (res.data.invalidTotal > 0 && item.type === 'file') {
              success(`回放成功，已跳过 ${res.data.invalidTotal} 个失效文件`);
            } else {
              success('回放成功');
            }
            run();
          })
          .catch((err) => {
            error(err?.message || '回放失败');
          });
      } catch {
        error('回放失败');
      }
    },
    [error, replayClipboard, run, success],
  );

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearchText(e.target.value);
    },
    [],
  );

  const popoverContainer = useCallback(() => {
    return document.querySelector(
      '.absolute.top-0.left-0.right-0.h-8.z-50',
    ) as HTMLElement;
  }, []);

  const handleRootClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
  }, []);

  const handleRootKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') onDone?.();
    },
    [onDone],
  );

  const renderRow = useCallback(
    (item: ClipboardHistoryItem, index: number) => {
      const displayText = getItemDisplayText(item);
      const preview = getPreviewContent(item);
      const invalid = isClipboardItemInvalid(item);
      const titleText =
        item.type === 'image' ? (item.description ?? '图片') : displayText;
      const iconNode =
        item.type === 'image' ? (
          <PictureOutlined />
        ) : item.type === 'file' ? (
          <FileOutlined />
        ) : (
          <FileTextOutlined />
        );
      return (
        <Popover
          key={item.id}
          placement="right"
          content={preview}
          mouseEnterDelay={0.15}
          color={'var(--theme-glass-bg)'}
          styles={{
            root: { padding: 0 },
            container: {
              padding: 12,
              background: 'var(--theme-glass-bg)',
            },
          }}
          getPopupContainer={popoverContainer}
          zIndex={10003}
          arrow={false}
        >
          <ListItem $invalid={invalid} onClick={() => handleCopy(item)}>
            <Index>{index + 1}.</Index>
            <TypeIcon>{iconNode}</TypeIcon>
            {item.type === 'image' && !invalid ? (
              <ImageThumb src={item.content} alt="" draggable={false} />
            ) : (
              <Content title={titleText}>{displayText}</Content>
            )}
          </ListItem>
        </Popover>
      );
    },
    [handleCopy, popoverContainer],
  );

  const emptyNode = useMemo(() => {
    if (loading || (data?.list?.length ?? 0) > 0) return null;
    return (
      <div
        style={{
          padding: '16px',
          textAlign: 'center',
          color: 'var(--theme-text-secondary)',
        }}
      >
        暂无记录
      </div>
    );
  }, [data?.list?.length, loading]);

  return (
    <Container onClick={handleRootClick} onKeyDown={handleRootKeyDown}>
      <ListContainer>
        {historyList.map(renderRow)}
        {!loading && historyList.length === 0 ? emptyNode : null}
      </ListContainer>

      <SearchContainer>
        <Input
          placeholder="搜索剪贴板..."
          prefix={<SearchOutlined />}
          value={searchText}
          onChange={handleSearchChange}
          bordered={false}
          style={{ borderRadius: '4px' }}
        />
      </SearchContainer>
    </Container>
  );
};
