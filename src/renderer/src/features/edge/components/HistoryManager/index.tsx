import React, { memo, useCallback } from 'react';
import { ClockCircleOutlined, DeleteOutlined, LinkOutlined } from '@ant-design/icons';
import { Button, Empty, Input, Popconfirm } from 'antd';
import styled from 'styled-components';
import type { EdgeHistoryModel } from '../../../../apis/edge/history';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import type { BookmarkOpenDisposition, EdgeHistoryGroup } from '../../types';
import { formatHistoryTime } from '../../utils/historyUtils';

interface HistoryManagerProps {
  open: boolean;
  loading: boolean;
  keyword: string;
  groupedHistoryItems: EdgeHistoryGroup<EdgeHistoryModel>[];
  onKeywordChange: (keyword: string) => void;
  onRefreshHistory: () => Promise<void>;
  onOpenHistoryItem: (item: EdgeHistoryModel, disposition: BookmarkOpenDisposition) => void;
  onDeleteHistoryItem: (historyId: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
  onClose: () => void;
}

const Overlay = styled.div`
  position: absolute;
  inset: 0;
  z-index: 30;
  background: ${Color.EdgeOverlayBackground};
  display: flex;
  justify-content: flex-end;
`;

const Panel = styled.div`
  width: min(420px, 100%);
  height: 100%;
  background: ${Color.EdgePanelBackground};
  color: ${Color.White};
  border-left: 1px solid ${Color.EdgeWhiteAlpha10};
  box-shadow: -18px 0 42px ${Color.EdgeShadow};
  display: flex;
  flex-direction: column;
`;

const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid ${Color.EdgeWhiteAlpha08};
`;

const Title = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: 600;
`;

const ActionGroup = styled.div`
  display: flex;
  gap: 6px;
`;

const ActionButton = styled.button`
  border: none;
  border-radius: 6px;
  padding: 5px 8px;
  background: ${Color.EdgeWhiteAlpha10};
  color: ${Color.White};
  cursor: pointer;
  font-size: ${FontSize.XSmall};

  &:hover {
    background: ${Color.EdgeWhiteAlpha18};
  }
`;

const PanelBody = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  overflow: hidden;
`;

const ListArea = styled.div`
  flex: 1;
  min-height: 0;
  overflow: auto;
`;

const GroupTitle = styled.div`
  margin: 12px 0 8px;
  color: ${Color.EdgeWhiteAlpha82};
  font-size: ${FontSize.Small};
  font-weight: 600;
`;

const HistoryCard = styled.button`
  width: 100%;
  display: grid;
  grid-template-columns: 24px 1fr auto;
  gap: 8px;
  align-items: center;
  padding: 9px 10px;
  margin-bottom: 8px;
  border-radius: 8px;
  border: 1px solid ${Color.EdgeWhiteAlpha08};
  background: ${Color.EdgeWhiteAlpha07};
  color: ${Color.White};
  text-align: left;
  cursor: pointer;

  &:hover {
    background: ${Color.EdgeWhiteAlpha12};
  }
`;

const HistoryIcon = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
`;

const HistoryInfo = styled.div`
  min-width: 0;
`;

const HistoryTitle = styled.div`
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: ${FontSize.Small};
`;

const HistoryUrl = styled.div`
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: ${Color.EdgeWhiteAlpha50};
  font-size: ${FontSize.XSmall};
`;

const HistoryMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  color: ${Color.EdgeWhiteAlpha55};
  font-size: ${FontSize.XSmall};
`;

const DeleteButton = styled.button`
  border: none;
  background: transparent;
  color: ${Color.EdgeWhiteAlpha55};
  cursor: pointer;

  &:hover {
    color: ${Color.White};
  }
`;

export const HistoryManager = memo<HistoryManagerProps>(
  ({
    open,
    loading,
    keyword,
    groupedHistoryItems,
    onKeywordChange,
    onRefreshHistory,
    onOpenHistoryItem,
    onDeleteHistoryItem,
    onClearHistory,
    onClose,
  }) => {
    const handleKeywordChange = useCallback(
      (event: React.ChangeEvent<HTMLInputElement>) => {
        onKeywordChange(event.target.value);
      },
      [onKeywordChange],
    );

    const handleOpenItem = useCallback(
      (item: EdgeHistoryModel, event: React.MouseEvent) => {
        onOpenHistoryItem(item, event.ctrlKey || event.metaKey ? 'new-tab' : 'current');
      },
      [onOpenHistoryItem],
    );

    const handleClearHistory = useCallback(async () => {
      await onClearHistory();
    }, [onClearHistory]);

    if (!open) {
      return null;
    }

    return (
      <Overlay onClick={onClose}>
        <Panel onClick={(event) => event.stopPropagation()}>
          <PanelHeader>
            <Title>历史记录</Title>
            <ActionGroup>
              <Popconfirm
                cancelText="取消"
                okText="清空"
                onConfirm={handleClearHistory}
                title="确定清空全部历史记录吗？"
              >
                <ActionButton type="button">清空</ActionButton>
              </Popconfirm>
              <ActionButton onClick={onClose} type="button">
                关闭
              </ActionButton>
            </ActionGroup>
          </PanelHeader>
          <PanelBody>
            <Input
              allowClear
              onChange={handleKeywordChange}
              onPressEnter={() => void onRefreshHistory()}
              placeholder="搜索标题或网址"
              value={keyword}
            />
            <Button loading={loading} onClick={() => void onRefreshHistory()}>
              搜索
            </Button>
            <ListArea>
              {groupedHistoryItems.length > 0 ? (
                groupedHistoryItems.map((group) => (
                  <div key={group.dateKey}>
                    <GroupTitle>{group.title}</GroupTitle>
                    {group.items.map((item) => (
                      <HistoryCard key={item.id} onClick={(event) => handleOpenItem(item, event)} type="button">
                        <HistoryIcon>
                          {item.favicon ? <img alt="" height={16} src={item.favicon} width={16} /> : <LinkOutlined />}
                        </HistoryIcon>
                        <HistoryInfo>
                          <HistoryTitle>{item.title}</HistoryTitle>
                          <HistoryUrl>{item.url}</HistoryUrl>
                          <HistoryMeta>
                            <ClockCircleOutlined />
                            <span>{formatHistoryTime(item.lastVisitedAt)}</span>
                            <span>访问 {item.visitCount} 次</span>
                          </HistoryMeta>
                        </HistoryInfo>
                        <DeleteButton
                          aria-label="删除历史记录"
                          onClick={(event) => {
                            event.stopPropagation();
                            void onDeleteHistoryItem(item.id);
                          }}
                          type="button"
                        >
                          <DeleteOutlined />
                        </DeleteButton>
                      </HistoryCard>
                    ))}
                  </div>
                ))
              ) : (
                <Empty description={keyword ? '未找到匹配的历史记录' : '暂无历史记录'} />
              )}
            </ListArea>
          </PanelBody>
        </Panel>
      </Overlay>
    );
  },
);

HistoryManager.displayName = 'HistoryManager';
