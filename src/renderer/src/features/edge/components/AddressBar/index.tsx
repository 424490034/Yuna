import React, { memo, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import styled from 'styled-components';
import {
  LeftOutlined,
  RightOutlined,
  ReloadOutlined,
  HomeOutlined,
  ApiOutlined,
  HistoryOutlined,
  StarFilled,
  StarOutlined,
  UnorderedListOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { useEdgeSearchSuggest } from '../../../../apis/edge/settings';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { ADDRESS_BAR_CONFIG } from '../../consts/tabConfig';
import { BookmarkLinkNode, EdgeOmniboxSettings } from '../../types';
import { processUrl } from '../../utils/urlUtils';
import { AddressBookmarkSuggestions } from './components/AddressBookmarkSuggestions';

/** 地址栏历史候选（对齐 VS Code History 建议项） */
export interface AddressHistorySuggestion {
  id: string;
  url: string;
  title: string;
  favicon?: string;
}

/** 默认地址栏候选设置 */
const DEFAULT_OMNIBOX_SETTINGS: EdgeOmniboxSettings = {
  enableBookmarkSuggestions: true,
  enableHistorySuggestions: true,
  enableTabSuggestions: true,
  enableUrlCompletion: true,
  enableSearchSuggestions: false,
  suggestionLimit: 8,
};

// info 浏览器缩放档位表（对齐 VS Code browserZoomFactors / 主进程 BROWSER_ZOOM_FACTORS）
const BROWSER_ZOOM_FACTORS = [
  0.25, 1 / 3, 0.5, 2 / 3, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3,
  4, 5,
];

/**
 * AddressBar 组件属性
 */
interface AddressBarProps {
  /** 当前 URL */
  url: string;

  /** 是否可后退 */
  canGoBack: boolean;

  /** 是否可前进 */
  canGoForward: boolean;

  /** 是否正在加载 */
  isLoading: boolean;

  /** 后退事件 */
  onGoBack: () => void;

  /** 前进事件 */
  onGoForward: () => void;

  /** 刷新事件 */
  onRefresh: () => void;

  /** 主页事件 */
  onHome: () => void;

  /** URL 变更事件 */
  onUrlChange: (url: string) => void;

  /** 书签快捷选择数据 */
  bookmarkItems: BookmarkLinkNode[];

  /** 历史候选数据（输入匹配时展示，对齐 VS Code History suggestions） */
  historyItems?: AddressHistorySuggestion[];

  /** 选择历史候选 */
  onSelectHistory?: (item: AddressHistorySuggestion) => void;

  /** 地址栏候选设置 */
  omniboxSettings?: EdgeOmniboxSettings;

  /** 选择书签 */
  onSelectBookmark: (bookmark: BookmarkLinkNode) => void;

  /** 当前页是否已收藏 */
  isBookmarked: boolean;

  /** 收藏当前页 */
  onToggleBookmark: () => void;

  /** 打开书签管理 */
  onOpenBookmarkManager: () => void;

  /** 打开历史记录 */
  onOpenHistoryManager: () => void;

  /** 打开开发者工具 */
  onOpenDevTools: () => void;

  /** DevTools 是否已打开（驱动按钮激活态） */
  isDevToolsOpen?: boolean;

  /** 当前缩放档位（-1 或 7 = 100% 不显示指示；对齐 VS Code URL 栏缩放 pill） */
  zoomIndex?: number;

  /** 点击缩放指示（重置为 100%，对齐 VS Code pill 点击重置） */
  onZoomReset?: () => void;

  /** 证书不可信态（https 且证书错误未恢复时显示 Not Secure 指示，对齐 VS Code CertUrlRenderer） */
  isCertificateInsecure?: boolean;

  /** 点击安全指示（Not Secure 弹说明） */
  onSecurityIndicatorClick?: () => void;
}

/**
 * 地址栏容器
 */
const AddressBarWrapper = styled.div`
  display: flex;
  align-items: center;
  height: ${ADDRESS_BAR_CONFIG.HEIGHT}px;
  padding: ${ADDRESS_BAR_CONFIG.PADDING};
  background-color: ${Color.EdgeToolbarBackground};
  gap: ${ADDRESS_BAR_CONFIG.NAV_BUTTON_GAP}px;
`;

/**
 * 缩放指示 pill（缩放 ≠ 100% 时显示在 URL 栏内右侧，点击重置；对齐 VS Code 缩放指示）
 */
const ZoomPill = styled.button`
  position: absolute;
  right: 8px;
  padding: 2px 8px;
  border: none;
  border-radius: 10px;
  background-color: ${Color.EdgeWhiteAlpha10};
  color: ${Color.White};
  font-size: 11px;
  cursor: pointer;

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha30};
  }
`;

/**
 * 导航按钮
 */
const NavButton = styled.button<{ disabled?: boolean }>`
  width: ${ADDRESS_BAR_CONFIG.NAV_BUTTON_SIZE}px;
  height: ${ADDRESS_BAR_CONFIG.NAV_BUTTON_SIZE}px;
  border-radius: 6px;
  background-color: transparent;
  color: ${(props) =>
    props.disabled ? Color.EdgeWhiteAlpha30 : Color.White};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: ${(props) => (props.disabled ? 'not-allowed' : 'pointer')};
  transition: all 0.2s ease;
  border: none;

  &:hover:not(:disabled) {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

/**
 * URL 输入框容器
 */
const UrlInputContainer = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  margin: 0 8px;
  position: relative;
`;

/**
 * URL 输入框
 */
const UrlInput = styled.input<{ $insecure?: boolean }>`
  width: 100%;
  height: ${ADDRESS_BAR_CONFIG.INPUT_HEIGHT}px;
  padding: 0 12px;
  padding-left: ${(props) => (props.$insecure ? 76 : 12)}px;
  background-color: ${Color.EdgeWhiteAlpha10};
  border: none;
  border-radius: 6px;
  color: ${Color.White};
  font-size: ${FontSize.Small};
  outline: none;
  transition: all 0.2s ease;

  &:focus {
    background-color: ${Color.EdgeWhiteAlpha15};
  }

  &::placeholder {
    color: ${Color.EdgeWhiteAlpha50};
  }
`;

/**
 * 安全指示（证书不可信时显示在 URL 栏内左侧，对齐 VS Code Not Secure）
 */
const SecurityIndicator = styled.button`
  position: absolute;
  left: 6px;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 2px 8px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: ${Color.Warning};
  font-size: 11px;
  cursor: pointer;

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

/**
 * 工具按钮
 */
const LoadingIcon = styled(ReloadOutlined)<{ $isLoading: boolean }>`
  font-size: 14px;
  animation: ${(props) => (props.$isLoading ? 'edge-address-spin 1s linear infinite' : 'none')};

  @keyframes edge-address-spin {
    to {
      transform: rotate(360deg);
    }
  }
`;

const ToolButton = styled.button<{ $active?: boolean }>`
  width: ${ADDRESS_BAR_CONFIG.NAV_BUTTON_SIZE}px;
  height: ${ADDRESS_BAR_CONFIG.NAV_BUTTON_SIZE}px;
  border-radius: 6px;
  background-color: ${(props) =>
    props.$active ? Color.EdgeWhiteAlpha20 : 'transparent'};
  color: ${Color.White};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s ease;
  border: none;

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

/**
 * 地址栏组件
 * 负责渲染导航按钮、URL 输入框和工具按钮
 */
export const AddressBar = memo<AddressBarProps>(
  ({
    url,
    canGoBack,
    canGoForward,
    isLoading,
    onGoBack,
    onGoForward,
    onRefresh,
    onHome,
    onUrlChange,
    bookmarkItems,
    historyItems = [],
    onSelectHistory,
    omniboxSettings,
    onSelectBookmark,
    isBookmarked,
    onToggleBookmark,
    onOpenBookmarkManager,
    onOpenHistoryManager,
    onOpenDevTools,
    isDevToolsOpen = false,
    zoomIndex = -1,
    onZoomReset,
    isCertificateInsecure = false,
    onSecurityIndicatorClick,
  }) => {
    // 输入框值
    const [inputValue, setInputValue] = useState(url);

    // 是否正在输入
    const [isTyping, setIsTyping] = useState(false);

    // 输入框是否聚焦
    const [isFocused, setIsFocused] = useState(false);

    // 当前高亮的书签候选索引
    const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);

    // 搜索建议列表
    const [searchSuggestions, setSearchSuggestions] = useState<string[]>([]);

    // info 缩放 pill 可见态（命令触发显示，750ms 自动隐藏；对齐 VS Code BrowserZoomPill）
    const [zoomPillVisible, setZoomPillVisible] = useState(false);
    const zoomPillTimerRef = useRef<number | undefined>(undefined);

    // info zoomIndex 变化且非默认档时显示 pill 并 750ms 后自动隐藏
    useEffect(() => {
      if (zoomIndex < 0 || zoomIndex === 7) {
        setZoomPillVisible(false);
        return;
      }
      setZoomPillVisible(true);
      if (zoomPillTimerRef.current) {
        window.clearTimeout(zoomPillTimerRef.current);
      }
      zoomPillTimerRef.current = window.setTimeout(() => {
        setZoomPillVisible(false);
      }, 750);
      return () => {
        if (zoomPillTimerRef.current) {
          window.clearTimeout(zoomPillTimerRef.current);
          zoomPillTimerRef.current = undefined;
        }
      };
    }, [zoomIndex]);

    // 查询搜索建议
    const [, querySearchSuggest] = useEdgeSearchSuggest();

    // 搜索建议请求引用
    const querySearchSuggestRef = useRef(querySearchSuggest);

    // 搜索建议请求序号
    const searchSuggestRequestSeqRef = useRef(0);

    querySearchSuggestRef.current = querySearchSuggest;

    /**
     * 同步 URL 到输入框
     */
    useEffect(() => {
      if (!isTyping) {
        setInputValue(url);
      }
    }, [url, isTyping]);

    /**
     * 当前地址栏候选设置
     */
    const currentOmniboxSettings = useMemo(() => {
      return omniboxSettings || DEFAULT_OMNIBOX_SETTINGS;
    }, [omniboxSettings]);

    // info 搜索服务商（决定搜索词跳转目标，对齐 VS Code searchEngine 设置）
    const searchProvider = currentOmniboxSettings.searchProvider ?? 'bing';

    /**
     * 匹配的书签候选
     */
    const matchedBookmarks = useMemo(() => {
      const keyword = inputValue.trim().toLowerCase();

      if (!keyword || !currentOmniboxSettings.enableBookmarkSuggestions) {
        return [];
      }

      return bookmarkItems
        .filter((bookmark) => {
          return (
            bookmark.title.toLowerCase().includes(keyword) ||
            bookmark.url.toLowerCase().includes(keyword)
          );
        })
        .slice(0, currentOmniboxSettings.suggestionLimit);
    }, [bookmarkItems, currentOmniboxSettings, inputValue]);

    /**
     * 匹配的历史候选（对齐 VS Code：按 url/title 匹配，最多 6 条）
     */
    const matchedHistory = useMemo(() => {
      const keyword = inputValue.trim().toLowerCase();

      if (!keyword || !currentOmniboxSettings.enableHistorySuggestions) {
        return [];
      }

      return historyItems
        .filter(
          (item) =>
            item.title.toLowerCase().includes(keyword) ||
            item.url.toLowerCase().includes(keyword),
        )
        .slice(0, 6);
    }, [historyItems, currentOmniboxSettings, inputValue]);

    /**
     * 合并候选数量
     */
    const suggestionCount = useMemo(() => {
      return (
        matchedBookmarks.length +
        matchedHistory.length +
        searchSuggestions.length
      );
    }, [
      matchedBookmarks.length,
      matchedHistory.length,
      searchSuggestions.length,
    ]);

    /**
     * 是否显示地址栏候选
     */
    const shouldShowSuggestions = isFocused && suggestionCount > 0;

    /**
     * 查询云端搜索建议
     */
    useEffect(() => {
      const keyword = inputValue.trim();

      if (!isFocused || !keyword || !currentOmniboxSettings.enableSearchSuggestions) {
        setSearchSuggestions([]);
        return;
      }

      const limit = Math.max(currentOmniboxSettings.suggestionLimit - matchedBookmarks.length, 0);

      if (limit <= 0) {
        setSearchSuggestions([]);
        return;
      }

      const requestSeq = searchSuggestRequestSeqRef.current + 1;
      searchSuggestRequestSeqRef.current = requestSeq;

      const timeoutId = window.setTimeout(() => {
        void querySearchSuggestRef.current({
          data: {
            keyword,
            provider: 'bing',
            limit,
          },
        }).then((response) => {
          if (requestSeq === searchSuggestRequestSeqRef.current) {
            setSearchSuggestions(response.data.data.suggestions);
          }
        }).catch(() => {
          if (requestSeq === searchSuggestRequestSeqRef.current) {
            setSearchSuggestions([]);
          }
        });
      }, 220);

      return () => {
        window.clearTimeout(timeoutId);
      };
    }, [currentOmniboxSettings, inputValue, isFocused, matchedBookmarks.length]);

    /**
     * 处理输入框变更
     */
    const handleInputChange = useCallback(
      (e: React.ChangeEvent<HTMLInputElement>) => {
        setInputValue(e.target.value);
        setIsTyping(true);
        setIsFocused(true);
        setActiveSuggestionIndex(-1);
      },
      [],
    );

    /**
     * 选择书签候选
     */
    const handleSelectBookmark = useCallback(
      (bookmark: BookmarkLinkNode) => {
        setInputValue(bookmark.url);
        setIsTyping(false);
        setIsFocused(false);
        setActiveSuggestionIndex(-1);
        setSearchSuggestions([]);
        onSelectBookmark(bookmark);
      },
      [onSelectBookmark],
    );

    /**
     * 选择搜索建议
     */
    const handleSelectSearchSuggestion = useCallback(
      (keyword: string) => {
        const processedUrl = processUrl(keyword, searchProvider);
        setInputValue(processedUrl);
        setIsTyping(false);
        setIsFocused(false);
        setActiveSuggestionIndex(-1);
        setSearchSuggestions([]);
        onUrlChange(processedUrl);
      },
      [onUrlChange, searchProvider],
    );

    /**
     * 选择历史候选
     */
    const handleSelectHistory = useCallback(
      (item: AddressHistorySuggestion) => {
        setInputValue(item.url);
        setIsTyping(false);
        setIsFocused(false);
        setActiveSuggestionIndex(-1);
        setSearchSuggestions([]);
        onSelectHistory?.(item);
      },
      [onSelectHistory],
    );

    /**
     * 处理输入框回车
     */
    const handleInputKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.nativeEvent.isComposing) {
          return;
        }

        if (e.key === 'ArrowDown' && suggestionCount > 0) {
          e.preventDefault();
          setActiveSuggestionIndex((prevIndex) => (prevIndex + 1) % suggestionCount);
          return;
        }

        if (e.key === 'ArrowUp' && suggestionCount > 0) {
          e.preventDefault();
          setActiveSuggestionIndex((prevIndex) => {
            if (prevIndex <= 0) {
              return suggestionCount - 1;
            }

            return prevIndex - 1;
          });
          return;
        }

        if (e.key === 'Escape') {
          setInputValue(url);
          setIsTyping(false);
          setActiveSuggestionIndex(-1);
          setIsFocused(false);
          return;
        }

        if (e.key === 'Enter') {
          const activeBookmark = matchedBookmarks[activeSuggestionIndex];
          const activeHistory =
            matchedHistory[activeSuggestionIndex - matchedBookmarks.length];
          const activeSearchSuggestion =
            searchSuggestions[
              activeSuggestionIndex -
                matchedBookmarks.length -
                matchedHistory.length
            ];

          if (activeBookmark) {
            handleSelectBookmark(activeBookmark);
            return;
          }

          if (activeHistory) {
            handleSelectHistory(activeHistory);
            return;
          }

          if (activeSearchSuggestion) {
            handleSelectSearchSuggestion(activeSearchSuggestion);
            return;
          }

          const processedUrl = processUrl(inputValue, searchProvider);
          setInputValue(processedUrl);
          setIsTyping(false);
          setActiveSuggestionIndex(-1);
          setSearchSuggestions([]);
          onUrlChange(processedUrl);
        }
      },
      [
        activeSuggestionIndex,
        handleSelectBookmark,
        handleSelectHistory,
        handleSelectSearchSuggestion,
        inputValue,
        matchedBookmarks,
        matchedHistory,
        onUrlChange,
        searchProvider,
        searchSuggestions,
        suggestionCount,
        url,
      ],
    );

    /**
     * 处理输入框聚焦
     */
    const handleInputFocus = useCallback(() => {
      setIsFocused(true);
    }, []);

    /**
     * 处理输入框失焦
     */
    const handleInputBlur = useCallback(() => {
      setIsTyping(false);
      setIsFocused(false);
      setActiveSuggestionIndex(-1);
      setSearchSuggestions([]);
      setInputValue(url);
    }, [url]);

    /**
     * 处理后退
     */
    const handleGoBack = useCallback(() => {
      if (canGoBack) {
        onGoBack();
      }
    }, [canGoBack, onGoBack]);

    /**
     * 处理前进
     */
    const handleGoForward = useCallback(() => {
      if (canGoForward) {
        onGoForward();
      }
    }, [canGoForward, onGoForward]);

    /**
     * 处理刷新
     */
    const handleRefresh = useCallback(() => {
      onRefresh();
    }, [onRefresh]);

    /**
     * 处理主页
     */
    const handleHome = useCallback(() => {
      onHome();
    }, [onHome]);

    /**
     * 处理收藏
     */
    const handleToggleBookmark = useCallback(() => {
      onToggleBookmark();
    }, [onToggleBookmark]);

    /**
     * 处理打开书签管理
     */
    const handleOpenBookmarkManager = useCallback(() => {
      onOpenBookmarkManager();
    }, [onOpenBookmarkManager]);

    /**
     * 处理打开历史记录
     */
    const handleOpenHistoryManager = useCallback(() => {
      onOpenHistoryManager();
    }, [onOpenHistoryManager]);

    /**
     * 处理打开开发者工具
     */
    const handleOpenDevTools = useCallback(() => {
      onOpenDevTools();
    }, [onOpenDevTools]);

    return (
      <AddressBarWrapper>
        {/* 后退按钮 */}
        <NavButton
          disabled={!canGoBack}
          onClick={handleGoBack}
          title="后退"
        >
          <LeftOutlined style={{ fontSize: 14 }} />
        </NavButton>

        {/* 前进按钮 */}
        <NavButton
          disabled={!canGoForward}
          onClick={handleGoForward}
          title="前进"
        >
          <RightOutlined style={{ fontSize: 14 }} />
        </NavButton>

        {/* 刷新按钮 */}
        <NavButton onClick={handleRefresh} title="刷新">
          <LoadingIcon $isLoading={isLoading} />
        </NavButton>

        {/* 主页按钮 */}
        <NavButton onClick={handleHome} title="主页">
          <HomeOutlined style={{ fontSize: 14 }} />
        </NavButton>

        {/* URL 输入框 */}
        <UrlInputContainer>
          {/* info 安全指示：证书不可信时显示 Not Secure（对齐 VS Code SiteInfoIndicator） */}
          {isCertificateInsecure ? (
            <SecurityIndicator
              onClick={onSecurityIndicatorClick}
              title="证书不受信任，点击查看详情"
            >
              <SafetyCertificateOutlined />
              <span>不安全</span>
            </SecurityIndicator>
          ) : null}
          <UrlInput
            aria-expanded={shouldShowSuggestions}
            aria-haspopup="listbox"
            role="combobox"
            value={inputValue}
            onBlur={handleInputBlur}
            onChange={handleInputChange}
            onFocus={handleInputFocus}
            onKeyDown={handleInputKeyDown}
            placeholder="输入网址或搜索关键词"
            type="text"
            $insecure={isCertificateInsecure}
          />
          {/* 缩放指示（命令触发后 750ms 自动隐藏；点击重置为 100%） */}
          {zoomPillVisible && zoomIndex >= 0 && zoomIndex !== 7 ? (
            <ZoomPill
              onClick={onZoomReset}
              title="重置缩放（Ctrl+0）"
            >
              {Math.round((BROWSER_ZOOM_FACTORS[zoomIndex] ?? 1) * 100)}%
            </ZoomPill>
          ) : null}
          {shouldShowSuggestions ? (
            <AddressBookmarkSuggestions
              activeIndex={activeSuggestionIndex}
              bookmarks={matchedBookmarks}
              historyItems={matchedHistory}
              searchSuggestions={searchSuggestions}
              onSelectBookmark={handleSelectBookmark}
              onSelectHistory={handleSelectHistory}
              onSelectSearchSuggestion={handleSelectSearchSuggestion}
            />
          ) : null}
        </UrlInputContainer>

        {/* 收藏按钮 */}
        <ToolButton onClick={handleToggleBookmark} title={isBookmarked ? '编辑书签' : '收藏当前页'}>
          {isBookmarked ? (
            <StarFilled style={{ fontSize: 15, color: Color.Warning }} />
          ) : (
            <StarOutlined style={{ fontSize: 15 }} />
          )}
        </ToolButton>

        {/* 书签管理按钮 */}
        <ToolButton onClick={handleOpenBookmarkManager} title="书签管理">
          <UnorderedListOutlined style={{ fontSize: 14 }} />
        </ToolButton>

        {/* 历史记录按钮 */}
        <ToolButton onClick={handleOpenHistoryManager} title="历史记录">
          <HistoryOutlined style={{ fontSize: 14 }} />
        </ToolButton>

        {/* 开发者工具按钮 */}
        <ToolButton onClick={handleOpenDevTools} title="开发者工具" $active={isDevToolsOpen}>
          <ApiOutlined style={{ fontSize: 14 }} />
        </ToolButton>
      </AddressBarWrapper>
    );
  },
);

AddressBar.displayName = 'AddressBar';
