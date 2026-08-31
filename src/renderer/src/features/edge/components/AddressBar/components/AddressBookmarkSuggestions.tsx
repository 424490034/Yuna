import React, { memo, useCallback } from 'react';
import styled from 'styled-components';
import { ClockCircleOutlined, SearchOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { BookmarkLinkNode } from '../../../types';
import { BookmarkFavicon } from '../../BookmarkFavicon';
import type { AddressHistorySuggestion } from '../index';

interface AddressBookmarkSuggestionsProps {
  /** 匹配的书签列表 */
  bookmarks: BookmarkLinkNode[];

  /** 匹配的历史候选列表 */
  historyItems: AddressHistorySuggestion[];

  /** 搜索建议列表 */
  searchSuggestions: string[];

  /** 当前高亮的候选索引 */
  activeIndex: number;

  /** 选择书签 */
  onSelectBookmark: (bookmark: BookmarkLinkNode) => void;

  /** 选择历史候选 */
  onSelectHistory: (item: AddressHistorySuggestion) => void;

  /** 选择搜索建议 */
  onSelectSearchSuggestion: (keyword: string) => void;
}

/**
 * 书签候选面板
 */
const SuggestionPanel = styled.div`
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  z-index: 50;
  padding: 6px;
  border-radius: 10px;
  background: ${Color.EdgePanelBackground};
  border: 1px solid ${Color.EdgeWhiteAlpha12};
  box-shadow: 0 14px 36px ${Color.EdgeShadow};
`;

/**
 * 书签候选项
 */
const SuggestionItem = styled.button<{ $active: boolean }>`
  width: 100%;
  display: grid;
  grid-template-columns: 18px 1fr;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: none;
  border-radius: 8px;
  background: ${(props) => (props.$active ? Color.EdgeWhiteAlpha15 : 'transparent')};
  color: ${Color.White};
  cursor: pointer;
  text-align: left;

  &:hover {
    background: ${Color.EdgeWhiteAlpha15};
  }
`;

/**
 * 书签图标
 */
const BookmarkIcon = styled.span`
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: ${Color.EdgeWhiteAlpha82};
`;

/**
 * 书签信息
 */
const BookmarkInfo = styled.span`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

/**
 * 书签标题
 */
const BookmarkTitle = styled.span`
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: ${FontSize.Small};
  color: ${Color.White};
`;

/**
 * 书签地址
 */
const BookmarkUrl = styled.span`
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: ${FontSize.XSmall};
  color: ${Color.EdgeWhiteAlpha55};
`;

/**
 * 地址栏书签候选组件
 */
export const AddressBookmarkSuggestions = memo<AddressBookmarkSuggestionsProps>(
  ({
    bookmarks,
    historyItems,
    searchSuggestions,
    activeIndex,
    onSelectBookmark,
    onSelectHistory,
    onSelectSearchSuggestion,
  }) => {
    /**
     * 处理书签鼠标选择
     */
    const handleSelectBookmark = useCallback(
      (bookmark: BookmarkLinkNode) => (event: React.MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        onSelectBookmark(bookmark);
      },
      [onSelectBookmark],
    );

    /**
     * 处理历史候选鼠标选择
     */
    const handleSelectHistory = useCallback(
      (item: AddressHistorySuggestion) => (event: React.MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        onSelectHistory(item);
      },
      [onSelectHistory],
    );

    /**
     * 处理搜索建议鼠标选择
     */
    const handleSelectSearchSuggestion = useCallback(
      (keyword: string) => (event: React.MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        onSelectSearchSuggestion(keyword);
      },
      [onSelectSearchSuggestion],
    );

    return (
      // info data-edge-overlay：浮层遮挡检测标记（原生视图隐藏让位，见 utils/overlayDetector.ts）
      <SuggestionPanel role="listbox" data-edge-overlay="address-suggestions">
        {bookmarks.map((bookmark, index) => (
          <SuggestionItem
            $active={activeIndex === index}
            aria-selected={activeIndex === index}
            key={bookmark.id}
            onMouseDown={handleSelectBookmark(bookmark)}
            role="option"
            title={bookmark.title}
            type="button"
          >
            <BookmarkIcon>
              <BookmarkFavicon
                pageUrl={bookmark.url}
                fallbackIcon={bookmark.icon}
                size={16}
              />
            </BookmarkIcon>
            <BookmarkInfo>
              <BookmarkTitle>{bookmark.title}</BookmarkTitle>
              <BookmarkUrl>{bookmark.url}</BookmarkUrl>
            </BookmarkInfo>
          </SuggestionItem>
        ))}
        {historyItems.map((item, index) => {
          const itemIndex = bookmarks.length + index;

          return (
            <SuggestionItem
              $active={activeIndex === itemIndex}
              aria-selected={activeIndex === itemIndex}
              key={item.id}
              onMouseDown={handleSelectHistory(item)}
              role="option"
              title={item.url}
              type="button"
            >
              <BookmarkIcon>
                {item.favicon ? (
                  <img alt="" height={16} src={item.favicon} width={16} />
                ) : (
                  <ClockCircleOutlined />
                )}
              </BookmarkIcon>
              <BookmarkInfo>
                <BookmarkTitle>{item.title || item.url}</BookmarkTitle>
                <BookmarkUrl>{item.url}</BookmarkUrl>
              </BookmarkInfo>
            </SuggestionItem>
          );
        })}
        {searchSuggestions.map((suggestion, index) => {
          const suggestionIndex = bookmarks.length + historyItems.length + index;

          return (
            <SuggestionItem
              $active={activeIndex === suggestionIndex}
              aria-selected={activeIndex === suggestionIndex}
              key={suggestion}
              onMouseDown={handleSelectSearchSuggestion(suggestion)}
              role="option"
              title={suggestion}
              type="button"
            >
              <BookmarkIcon>
                <SearchOutlined />
              </BookmarkIcon>
              <BookmarkInfo>
                <BookmarkTitle>{suggestion}</BookmarkTitle>
                <BookmarkUrl>搜索建议</BookmarkUrl>
              </BookmarkInfo>
            </SuggestionItem>
          );
        })}
      </SuggestionPanel>
    );
  },
);

AddressBookmarkSuggestions.displayName = 'AddressBookmarkSuggestions';
