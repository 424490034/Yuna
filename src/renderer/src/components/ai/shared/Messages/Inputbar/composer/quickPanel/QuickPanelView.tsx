// info QuickPanelView — 面板内容视图组件
// info 负责面板渲染、键盘导航、搜索过滤、项选择
// info 基于 Cherry Studio QuickPanelView.tsx 迁移，适配 yuan-platform 技术栈
import React, {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { QuickPanelContext } from './QuickPanelProvider';
import { defaultFilterFn, defaultSortFn } from './defaultStrategies';
import {
  getQuickPanelBodyVerticalSpace,
  getQuickPanelHeights,
  QUICK_PANEL_ITEM_HEIGHT,
  QUICK_PANEL_SAFE_MARGIN,
} from './heights';
import {
  firstQuickPanelSelectableIndex,
  moveQuickPanelSelectableIndex,
  QuickPanelFooter,
  QuickPanelReadOnlyHeader,
  QuickPanelRow,
} from './QuickPanelList';
import type {
  QuickPanelCallBackOptions,
  QuickPanelCloseAction,
  QuickPanelInputAdapter,
  QuickPanelKeyDownEvent,
  QuickPanelListItem,
  QuickPanelOpenOptions,
  QuickPanelScrollTrigger,
} from './types';
import {
  PanelBodyContainer,
  PanelWrapper,
  PanelCollapsedText,
  PanelListRegion,
  PanelFixedBottom,
} from './QuickPanelStyles';

const ITEM_HEIGHT = QUICK_PANEL_ITEM_HEIGHT;

// info 输入查询终止符正则
const INPUT_QUERY_TERMINATOR_REGEX = /\s/;

// info 检查查询锚点是否合法
function isInputQueryAnchorAllowed(text: string, queryAnchor: number): boolean {
  if (queryAnchor === 0) return true;
  return /\s/.test(text.slice(queryAnchor - 1, queryAnchor));
}

// info 检查输入查询是否终止
function isInputQueryTerminated(searchText: string): boolean {
  return INPUT_QUERY_TERMINATOR_REGEX.test(searchText.slice(1));
}

// info 检查输入查询是否重新开始
function isInputQueryRestarted(searchText: string, triggerSymbol?: string): boolean {
  return Boolean(
    triggerSymbol && searchText.slice(triggerSymbol.length).includes(triggerSymbol),
  );
}

// info 检查光标是否在末尾
function isInputQueryCursorAtEnd(text: string, cursorOffset: number): boolean {
  const nextChar = text.slice(cursorOffset, cursorOffset + 1);
  return nextChar.length === 0 || /\s/.test(nextChar);
}

// info 获取输入查询文本（去除触发符号）
function getInputQueryText(searchText: string, triggerSymbol?: string): string {
  if (!triggerSymbol) return searchText;
  return searchText.startsWith(triggerSymbol)
    ? searchText.slice(triggerSymbol.length)
    : searchText;
}

// info 获取跟踪的输入搜索文本
function getTrackedInputSearchText(options: {
  triggerType?: string;
  inputSearchText: string;
  initialSearchText?: string;
}): string {
  if (
    options.triggerType === 'button' &&
    options.inputSearchText.length === 0 &&
    options.initialSearchText
  ) {
    return options.initialSearchText;
  }
  return options.inputSearchText;
}

// info QuickPanelView Props
interface QuickPanelViewProps {
  inputAdapter?: QuickPanelInputAdapter;
}

// info 面板内容视图组件
const QuickPanelView: React.FC<QuickPanelViewProps> = ({ inputAdapter }) => {
  const ctx = useContext(QuickPanelContext);

  if (!ctx) {
    throw new Error('QuickPanelView must be used within a QuickPanelProvider');
  }

  const closePanel = ctx.close;
  const isPanelVisible = ctx.isVisible;
  const isPanelPresent = ctx.isVisible || Boolean(ctx.symbol);
  const registerKeyDownHandler = ctx.registerKeyDownHandler;
  const getPanelGeneration = ctx.getPanelGeneration;

  const [isAssistiveKeyPressed, setIsAssistiveKeyPressed] = useState(false);
  const [isMouseOver, setIsMouseOver] = useState(false);

  const scrollTriggerRef = useRef<QuickPanelScrollTrigger>('initial');
  const [activeIndex, setActiveIndex] = useState(-1);

  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const [availableHeight, setAvailableHeight] = useState<number | null>(null);
  const fill = ctx.fillToAvailableHeight;

  const [inputSearchText, setInputSearchText] = useState('');
  const queryAnchorRef = useRef<number | undefined>(undefined);
  const inputTriggerConsumedRef = useRef(false);
  const inputQueryConsumedRef = useRef(false);
  const prevPanelGenerationRef = useRef<number | undefined>(undefined);
  const inputTriggerSymbol = ctx.triggerInfo?.originalText?.slice(0, 1);
  const isTrackedInputPanel = Boolean(
    ctx.trackInputQuery &&
      (ctx.triggerInfo?.type === 'input' || ctx.triggerInfo?.type === 'button'),
  );
  const activeSearchText = isTrackedInputPanel ? inputSearchText : '';
  const activeSearchQuery = getInputQueryText(activeSearchText, inputTriggerSymbol);

  // info 拼音缓存（按项缓存）
  const pinyinCacheRef = useRef<WeakMap<QuickPanelListItem, string>>(new WeakMap());

  const prevSearchTextRef = useRef('');
  const prevSymbolRef = useRef('');

  const filterFn = ctx.filterFn || defaultFilterFn;
  const sortFn = ctx.sortFn || defaultSortFn;

  // info 处理搜索和过滤
  const list = useMemo(() => {
    if (!ctx.isVisible && !ctx.symbol) {
      return [];
    }

    const baseList = (ctx.list || []).filter((item) => !item.hidden);
    const fixedBottomItems = baseList.filter((item) => item.fixedToBottom);
    const flowItems = baseList.filter((item) => !item.fixedToBottom);

    if (ctx.manageListExternally || !isTrackedInputPanel) {
      return [...flowItems, ...fixedBottomItems];
    }

    const _searchText = activeSearchQuery;
    const lowerSearchText = _searchText.toLowerCase();
    const fuzzyPattern = lowerSearchText
      .split('')
      .map((char) => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*');
    const fuzzyRegex = new RegExp(fuzzyPattern, 'ig');

    const pinnedItems = flowItems.filter((item) => item.alwaysVisible);
    const normalItems = flowItems.filter((item) => !item.alwaysVisible);

    const filteredNormalItems = normalItems.filter((item) => {
      return filterFn(item, _searchText, fuzzyRegex, pinyinCacheRef.current);
    });

    const sortedNormalItems = sortFn(filteredNormalItems, _searchText);

    return [...pinnedItems, ...sortedNormalItems, ...fixedBottomItems];
  }, [
    ctx.isVisible,
    ctx.symbol,
    ctx.manageListExternally,
    ctx.list,
    isTrackedInputPanel,
    activeSearchQuery,
    filterFn,
    sortFn,
  ]);

  const fixedBottomItems = useMemo(
    () => list.filter((item) => item.fixedToBottom),
    [list],
  );
  const scrollableItems = useMemo(
    () => list.filter((item) => !item.fixedToBottom),
    [list],
  );

  // info 面板可见性变化时重置状态
  useLayoutEffect(() => {
    if (!ctx.isVisible && !ctx.symbol) {
      prevSymbolRef.current = '';
      prevSearchTextRef.current = '';
      queryAnchorRef.current = undefined;
      inputTriggerConsumedRef.current = false;
      inputQueryConsumedRef.current = false;
      prevPanelGenerationRef.current = undefined;
      setActiveIndex(-1);
      return;
    }

    if (!ctx.isVisible) return;

    const panelGeneration = getPanelGeneration();
    const isPanelGenerationChanged =
      prevPanelGenerationRef.current !== panelGeneration;
    if (isPanelGenerationChanged) {
      inputQueryConsumedRef.current = false;
      prevPanelGenerationRef.current = panelGeneration;
    }

    if (ctx.readOnly) {
      setActiveIndex(-1);
      prevSearchTextRef.current = activeSearchQuery;
      prevSymbolRef.current = ctx.symbol;
      return;
    }

    if (ctx.manageListExternally) {
      const isSearchChanged = prevSearchTextRef.current !== activeSearchQuery;
      const isSymbolChanged = prevSymbolRef.current !== ctx.symbol;
      if (
        isSymbolChanged ||
        (ctx.trackInputQuery && (isSearchChanged || isPanelGenerationChanged))
      ) {
        setActiveIndex(firstQuickPanelSelectableIndex(list));
      } else {
        setActiveIndex((prevIndex) =>
          prevIndex >= list.length ? (list.length > 0 ? list.length - 1 : -1) : prevIndex,
        );
      }

      prevSearchTextRef.current = activeSearchQuery;
      prevSymbolRef.current = ctx.symbol;
      return;
    }

    const isSearchChanged = prevSearchTextRef.current !== activeSearchQuery;
    const isSymbolChanged = prevSymbolRef.current !== ctx.symbol;

    if (isSearchChanged || isSymbolChanged) {
      setActiveIndex(firstQuickPanelSelectableIndex(list));
    } else {
      setActiveIndex((prevIndex) =>
        prevIndex >= list.length ? (list.length > 0 ? list.length - 1 : -1) : prevIndex,
      );
    }

    prevSearchTextRef.current = activeSearchQuery;
    prevSymbolRef.current = ctx.symbol;
  }, [
    ctx.isVisible,
    ctx.manageListExternally,
    ctx.readOnly,
    ctx.symbol,
    ctx.trackInputQuery,
    getPanelGeneration,
    activeSearchQuery,
    list,
  ]);

  // info 关闭面板
  const handleClose = useCallback(
    (action?: QuickPanelCloseAction) => {
      const cleanSearchText = activeSearchQuery.trim();
      ctx.close(action, cleanSearchText);
      scrollTriggerRef.current = 'initial';
    },
    [ctx, activeSearchQuery],
  );

  // info 获取当前面板选项
  const getCurrentPanelOptions = useCallback(
    (defaultIdx?: number): QuickPanelOpenOptions => ({
      title: ctx.title,
      list: ctx.list,
      symbol: ctx.symbol,
      multiple: ctx.multiple,
      readOnly: ctx.readOnly,
      defaultIndex: defaultIdx,
      pageSize: ctx.pageSize,
      queryAnchor: queryAnchorRef.current ?? ctx.queryAnchor,
      parentPanel: ctx.parentPanel,
      triggerInfo: ctx.triggerInfo,
      trackInputQuery: ctx.trackInputQuery,
      initialSearchText: activeSearchQuery,
      beforeAction: ctx.beforeAction,
      afterAction: ctx.afterAction,
      onClose: ctx.onClose,
      manageListExternally: ctx.manageListExternally,
      filterFn: ctx.filterFn,
      sortFn: ctx.sortFn,
    }),
    [activeSearchQuery, ctx],
  );

  // info 消费输入查询
  const consumeInputQuery = useCallback(() => {
    if (!inputAdapter) return;

    const queryAnchor = queryAnchorRef.current ?? ctx.queryAnchor;
    if (queryAnchor === undefined) return;

    const text = inputAdapter.getText();
    const cursorOffset = inputAdapter.getCursorOffset?.() ?? text.length;
    if (cursorOffset <= queryAnchor) return;

    if (ctx.triggerInfo?.type === 'button') {
      const currentInputQuery = text.slice(queryAnchor, cursorOffset);
      if (!activeSearchQuery || currentInputQuery !== activeSearchQuery) return;
    }

    inputAdapter.deleteTriggerRange({ from: queryAnchor, to: cursorOffset });
  }, [activeSearchQuery, ctx.queryAnchor, ctx.triggerInfo?.type, inputAdapter]);

  const consumeInputQueryOnce = useCallback(() => {
    if (inputQueryConsumedRef.current) return;
    inputQueryConsumedRef.current = true;
    consumeInputQuery();
  }, [consumeInputQuery]);

  // info 消费输入触发符号
  const consumeInputTriggerSymbol = useCallback(() => {
    if (!inputAdapter) return;

    const queryAnchor = queryAnchorRef.current ?? ctx.queryAnchor;
    if (queryAnchor === undefined) return;

    const text = inputAdapter.getText();
    const cursorOffset = inputAdapter.getCursorOffset?.() ?? text.length;
    if (cursorOffset <= queryAnchor) return;

    if (!inputTriggerSymbol) return;

    const triggerSymbol = text.slice(queryAnchor, queryAnchor + inputTriggerSymbol.length);
    if (triggerSymbol !== inputTriggerSymbol) return;

    inputTriggerConsumedRef.current = true;
    inputAdapter.deleteTriggerRange({
      from: queryAnchor,
      to: queryAnchor + inputTriggerSymbol.length,
    });
    queryAnchorRef.current = queryAnchor;
    setInputSearchText(text.slice(queryAnchor + inputTriggerSymbol.length, cursorOffset));
  }, [ctx.queryAnchor, inputAdapter, inputTriggerSymbol]);

  // info 处理项操作
  const handleItemAction = useCallback(
    (item: QuickPanelListItem, action?: QuickPanelCloseAction) => {
      if (ctx.readOnly && !item.fixedToBottom) return;
      if (item.disabled) return;
      const cleanSearchText = activeSearchQuery;
      const parentPanel = getCurrentPanelOptions(activeIndex);
      const queryAnchor = queryAnchorRef.current ?? ctx.queryAnchor;
      const panelGenerationBeforeAction = ctx.getPanelGeneration();

      if (ctx.multiple && !item.isMenu) {
        const newSelectedState = !item.isSelected;
        ctx.updateItemSelection(item, newSelectedState);

        const updatedItem = { ...item, isSelected: newSelectedState };
        const quickPanelCallBackOptions: QuickPanelCallBackOptions = {
          context: ctx,
          action,
          item: updatedItem,
          parentPanel,
          queryAnchor,
          searchText: cleanSearchText,
          inputAdapter,
        };

        consumeInputQueryOnce();
        ctx.beforeAction?.(quickPanelCallBackOptions);
        item?.action?.(quickPanelCallBackOptions);
        ctx.afterAction?.(quickPanelCallBackOptions);
        queryAnchorRef.current = inputAdapter?.getCursorOffset?.() ?? queryAnchor;
        setInputSearchText('');
        return;
      }

      const quickPanelCallBackOptions: QuickPanelCallBackOptions = {
        context: ctx,
        action,
        item,
        parentPanel,
        queryAnchor,
        searchText: cleanSearchText,
        inputAdapter,
      };

      if (item.isMenu) {
        if (ctx.triggerInfo?.type === 'button' && ctx.trackInputQuery) {
          consumeInputQueryOnce();
        } else {
          consumeInputTriggerSymbol();
        }
      } else {
        consumeInputQuery();
      }
      ctx.beforeAction?.(quickPanelCallBackOptions);
      item?.action?.(quickPanelCallBackOptions);
      ctx.afterAction?.(quickPanelCallBackOptions);

      if (item.isMenu) {
        return;
      }

      if (ctx.multiple || item.keepOpenOnAction) return;

      if (ctx.getPanelGeneration() !== panelGenerationBeforeAction) {
        return;
      }

      handleClose(action);
    },
    [
      ctx,
      activeSearchQuery,
      getCurrentPanelOptions,
      activeIndex,
      consumeInputTriggerSymbol,
      consumeInputQuery,
      consumeInputQueryOnce,
      inputAdapter,
      handleClose,
    ],
  );

  // info 从输入更新搜索文本
  const updateSearchFromInput = useCallback(() => {
    if (!isPanelVisible || !inputAdapter || !isTrackedInputPanel) return;

    const queryAnchor = queryAnchorRef.current;
    if (queryAnchor === undefined) return;

    const text = inputAdapter.getText();
    const cursorOffset = inputAdapter.getCursorOffset?.() ?? text.length;
    const shouldRequireInputTrigger =
      ctx.triggerInfo?.type === 'input' && inputTriggerSymbol !== undefined;

    if (cursorOffset < queryAnchor) {
      closePanel('input_session_invalid');
      return;
    }

    if (ctx.triggerInfo?.type === 'input' && !isInputQueryAnchorAllowed(text, queryAnchor)) {
      closePanel('input_prefix_invalid');
      return;
    }

    if (
      shouldRequireInputTrigger &&
      !inputTriggerConsumedRef.current &&
      text.slice(queryAnchor, queryAnchor + inputTriggerSymbol.length) !==
        inputTriggerSymbol
    ) {
      closePanel('input_trigger_removed');
      return;
    }

    const nextSearchText = text.slice(queryAnchor, cursorOffset);
    if (ctx.triggerInfo?.type === 'input' && isInputQueryTerminated(nextSearchText)) {
      closePanel('input_query_terminated');
      return;
    }

    if (
      ctx.triggerInfo?.type === 'input' &&
      isInputQueryRestarted(nextSearchText, inputTriggerSymbol)
    ) {
      closePanel('input_trigger_restarted');
      return;
    }

    if (
      ctx.triggerInfo?.type === 'input' &&
      !isInputQueryCursorAtEnd(text, cursorOffset)
    ) {
      closePanel('input_cursor_invalid');
      return;
    }

    setInputSearchText(
      getTrackedInputSearchText({
        triggerType: ctx.triggerInfo?.type,
        inputSearchText: nextSearchText,
        initialSearchText: ctx.initialSearchText,
      }),
    );
  }, [
    closePanel,
    ctx.initialSearchText,
    ctx.triggerInfo?.type,
    inputAdapter,
    inputTriggerSymbol,
    isPanelVisible,
    isTrackedInputPanel,
  ]);

  // info 面板打开时初始化输入跟踪
  useEffect(() => {
    if (!ctx.isVisible) return;

    if (!inputAdapter) {
      queryAnchorRef.current = undefined;
      setInputSearchText('');
      return;
    }

    const text = inputAdapter.getText();
    const cursorOffset = inputAdapter.getCursorOffset?.() ?? text.length;
    const queryAnchor = Math.max(
      0,
      Math.min(
        ctx.queryAnchor ?? ctx.triggerInfo?.position ?? cursorOffset,
        cursorOffset,
      ),
    );

    if (ctx.triggerInfo?.type === 'input' && inputTriggerSymbol !== undefined) {
      inputTriggerConsumedRef.current = false;
    }

    queryAnchorRef.current = queryAnchor;
    if (!isTrackedInputPanel) {
      setInputSearchText('');
      inputAdapter.focus();
      return;
    }

    if (
      ctx.triggerInfo?.type === 'input' &&
      !isInputQueryAnchorAllowed(text, queryAnchor)
    ) {
      closePanel('input_prefix_invalid');
      return;
    }

    if (
      inputTriggerSymbol &&
      text.slice(queryAnchor, queryAnchor + inputTriggerSymbol.length) !==
        inputTriggerSymbol
    ) {
      closePanel('input_trigger_removed');
      return;
    }

    const nextSearchText = text.slice(queryAnchor, cursorOffset);
    if (ctx.triggerInfo?.type === 'input' && isInputQueryTerminated(nextSearchText)) {
      closePanel('input_query_terminated');
      return;
    }

    if (
      ctx.triggerInfo?.type === 'input' &&
      isInputQueryRestarted(nextSearchText, inputTriggerSymbol)
    ) {
      closePanel('input_trigger_restarted');
      return;
    }

    if (
      ctx.triggerInfo?.type === 'input' &&
      !isInputQueryCursorAtEnd(text, cursorOffset)
    ) {
      closePanel('input_cursor_invalid');
      return;
    }

    setInputSearchText(
      getTrackedInputSearchText({
        triggerType: ctx.triggerInfo?.type,
        inputSearchText: nextSearchText,
        initialSearchText: ctx.initialSearchText,
      }),
    );
    inputAdapter.focus();

    return inputAdapter.subscribeInput?.((event) => {
      if (event?.isComposing) return;
      updateSearchFromInput();
    });
  }, [
    ctx.isVisible,
    ctx.queryAnchor,
    ctx.symbol,
    ctx.initialSearchText,
    ctx.triggerInfo?.originalText,
    ctx.triggerInfo?.position,
    ctx.triggerInfo?.type,
    ctx.trackInputQuery,
    closePanel,
    inputAdapter,
    inputTriggerSymbol,
    isTrackedInputPanel,
    updateSearchFromInput,
  ]);

  // info 面板关闭后清理状态
  useEffect(() => {
    if (ctx.isVisible) return;

    const timer = setTimeout(() => {
      setInputSearchText('');
      queryAnchorRef.current = undefined;
      inputTriggerConsumedRef.current = false;
      inputQueryConsumedRef.current = false;
      prevPanelGenerationRef.current = undefined;
    }, 200);

    return () => clearTimeout(timer);
  }, [ctx.isVisible]);

  // info 键盘事件处理
  const handlePanelKeyDown = useCallback(
    (e: QuickPanelKeyDownEvent) => {
      const assistivePressed = e.ctrlKey || e.metaKey;

      if (assistivePressed) {
        setIsAssistiveKeyPressed(true);
      }

      if (
        ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Escape'].includes(e.key)
      ) {
        e.preventDefault();
        e.stopPropagation();
        setIsMouseOver(false);
      }
      if (e.key === 'ArrowRight' && assistivePressed) {
        e.preventDefault();
        e.stopPropagation();
        setIsMouseOver(false);
      }
      if (ctx.readOnly) {
        const footerNavItems = list.map((item) => ({
          disabled: !(item.fixedToBottom && !!item.action && !item.disabled),
        }));
        const hasFooterAction = footerNavItems.some((item) => !item.disabled);
        if (
          hasFooterAction &&
          ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)
        ) {
          e.preventDefault();
          e.stopPropagation();
          setIsMouseOver(false);
          const dir = e.key === 'ArrowUp' || e.key === 'PageUp' ? -1 : 1;
          setActiveIndex((prev) =>
            moveQuickPanelSelectableIndex(footerNavItems, prev, dir, { wrap: true }),
          );
          return true;
        }
        if (
          hasFooterAction &&
          !e.shiftKey &&
          ['Enter', 'NumpadEnter', 'Tab'].includes(e.key)
        ) {
          e.preventDefault();
          e.stopPropagation();
          setIsMouseOver(false);
          const activeItem = list?.[activeIndex];
          if (activeItem?.fixedToBottom && activeItem.action)
            handleItemAction(activeItem, 'enter');
          return true;
        }
        return true;
      }

      switch (e.key) {
        case 'ArrowUp':
          scrollTriggerRef.current = 'keyboard';
          setActiveIndex((prev) =>
            moveQuickPanelSelectableIndex(
              list,
              prev,
              assistivePressed ? -ctx.pageSize : -1,
              { wrap: true },
            ),
          );
          return true;

        case 'ArrowDown':
          scrollTriggerRef.current = 'keyboard';
          setActiveIndex((prev) =>
            moveQuickPanelSelectableIndex(
              list,
              prev,
              assistivePressed ? ctx.pageSize : 1,
              { wrap: true },
            ),
          );
          return true;

        case 'PageUp':
          scrollTriggerRef.current = 'keyboard';
          setActiveIndex((prev) =>
            moveQuickPanelSelectableIndex(list, prev, -ctx.pageSize, {
              wrap: false,
            }),
          );
          return true;

        case 'PageDown':
          scrollTriggerRef.current = 'keyboard';
          setActiveIndex((prev) =>
            moveQuickPanelSelectableIndex(list, prev, ctx.pageSize, {
              wrap: false,
            }),
          );
          return true;

        case 'ArrowRight':
          if (!assistivePressed) return false;
          if (!list?.[activeIndex]?.isMenu) return false;
          scrollTriggerRef.current = 'initial';
          handleItemAction(list[activeIndex], 'enter');
          return true;

        case 'Tab': {
          const isComposing =
            'nativeEvent' in e ? e.nativeEvent.isComposing : e.isComposing;
          if (isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey)
            return false;

          e.preventDefault();
          e.stopPropagation();
          setIsMouseOver(false);

          const hasSearch = activeSearchQuery.length > 0;
          const nonPinnedCount = list.filter(
            (i) => !i.alwaysVisible && !i.fixedToBottom,
          ).length;
          const isCollapsed =
            !ctx.manageListExternally && hasSearch && nonPinnedCount === 0;
          if (!isCollapsed && list?.[activeIndex]) {
            handleItemAction(list[activeIndex], 'enter');
          }
          return true;
        }

        case 'Enter':
        case 'NumpadEnter': {
          const isComposing =
            'nativeEvent' in e ? e.nativeEvent.isComposing : e.isComposing;
          if (isComposing) return false;

          if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
            setIsMouseOver(false);
            return false;
          }

          const hasSearch = activeSearchQuery.length > 0;
          const nonPinnedCount = list.filter(
            (i) => !i.alwaysVisible && !i.fixedToBottom,
          ).length;
          const isCollapsed =
            !ctx.manageListExternally && hasSearch && nonPinnedCount === 0;
          if (isCollapsed) {
            e.preventDefault();
            e.stopPropagation();
            setIsMouseOver(false);
            return true;
          }

          if (e.ctrlKey || e.metaKey || e.altKey) {
            e.preventDefault();
            e.stopPropagation();
            setIsMouseOver(false);
            return true;
          }

          if (list?.[activeIndex]) {
            e.preventDefault();
            e.stopPropagation();
            setIsMouseOver(false);

            handleItemAction(list[activeIndex], 'enter');
          } else {
            e.preventDefault();
            e.stopPropagation();
          }
          return true;
        }
        case 'Escape':
          e.preventDefault();
          e.stopPropagation();
          handleClose('esc');
          return true;
      }

      return false;
    },
    [activeIndex, ctx, list, handleItemAction, handleClose, activeSearchQuery],
  );

  useLayoutEffect(() => {
    if (!isPanelVisible) return;
    return registerKeyDownHandler(handlePanelKeyDown);
  }, [isPanelVisible, registerKeyDownHandler, handlePanelKeyDown]);

  // info 全局 Escape 键监听
  useEffect(() => {
    if (!isPanelVisible) return;

    const handleGlobalEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      handlePanelKeyDown(event);
    };

    window.addEventListener('keydown', handleGlobalEscape, true);
    return () => window.removeEventListener('keydown', handleGlobalEscape, true);
  }, [handlePanelKeyDown, isPanelVisible]);

  // info 键盘松开时重置辅助键状态
  const handlePanelKeyUp = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) {
      setIsAssistiveKeyPressed(false);
    }
  }, []);

  // info 辅助键状态重置
  useEffect(() => {
    if (!ctx.isVisible) {
      setIsAssistiveKeyPressed(false);
      return;
    }

    const handleAssistiveKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Control' || !event.ctrlKey) {
        setIsAssistiveKeyPressed(false);
      }
    };
    const resetAssistiveKey = () => setIsAssistiveKeyPressed(false);

    window.addEventListener('keyup', handleAssistiveKeyUp);
    window.addEventListener('blur', resetAssistiveKey);
    document.addEventListener('visibilitychange', resetAssistiveKey);

    return () => {
      window.removeEventListener('keyup', handleAssistiveKeyUp);
      window.removeEventListener('blur', resetAssistiveKey);
      document.removeEventListener('visibilitychange', resetAssistiveKey);
    };
  }, [ctx.isVisible]);

  // info 点击外部关闭面板
  useEffect(() => {
    if (!ctx.isVisible) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('#inputbar')) return;
      if (bodyRef.current && !bodyRef.current.contains(target)) {
        handleClose('outsideclick');
      }
    };

    window.addEventListener('click', handleClickOutside, true);

    return () => {
      window.removeEventListener('click', handleClickOutside, true);
    };
  }, [ctx.isVisible, handleClose]);

  // info Footer 尺寸测量
  const [footerWidth, setFooterWidth] = useState(0);
  const [measuredChromeHeight, setMeasuredChromeHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (!isPanelPresent || ctx.readOnly) {
      setMeasuredChromeHeight(null);
      return;
    }
    if (!footerRef.current || !bodyRef.current) return;

    const footerElement = footerRef.current;
    const bodyElement = bodyRef.current;
    const updateFooterMetrics = () => {
      setFooterWidth(footerElement.clientWidth);
      const nextChromeHeight =
        footerElement.clientHeight > 0
          ? footerElement.clientHeight +
            getQuickPanelBodyVerticalSpace(getComputedStyle(bodyElement))
          : null;
      setMeasuredChromeHeight((prev) =>
        prev === nextChromeHeight ? prev : nextChromeHeight,
      );
    };

    updateFooterMetrics();
    if (typeof ResizeObserver === 'undefined') return;

    const resizeObserver = new ResizeObserver(updateFooterMetrics);
    resizeObserver.observe(footerElement);
    resizeObserver.observe(bodyElement);

    return () => resizeObserver.disconnect();
  }, [isPanelPresent, ctx.readOnly]);

  // info fill 模式高度约束
  useLayoutEffect(() => {
    if (!isPanelPresent || !ctx.fillToAvailableHeight) {
      setAvailableHeight(null);
      return;
    }
    const panel = panelRef.current;
    if (!panel) return;

    const dockEl = panel.closest('[data-composer-dock-layer]');
    if (!dockEl) {
      setAvailableHeight(null);
      return;
    }

    const syncPlacementMetrics = () => {
      const panelBottom = panel.getBoundingClientRect().bottom;
      const dockTop = dockEl.getBoundingClientRect().top;
      const next = panelBottom - dockTop - QUICK_PANEL_SAFE_MARGIN;
      setAvailableHeight((prev) => (prev === next ? prev : next));
    };

    syncPlacementMetrics();

    const resizeObserver =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(syncPlacementMetrics);
    resizeObserver?.observe(dockEl);
    if (panel.parentElement) resizeObserver?.observe(panel.parentElement);

    window.addEventListener('resize', syncPlacementMetrics);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', syncPlacementMetrics);
    };
  }, [isPanelPresent, ctx.fillToAvailableHeight]);

  const hasSearchText = useMemo(
    () => activeSearchQuery.length > 0,
    [activeSearchQuery],
  );
  const visibleNonPinnedCount = useMemo(
    () => list.filter((item) => !item.alwaysVisible && !item.fixedToBottom).length,
    [list],
  );
  const collapsed =
    !ctx.manageListExternally && hasSearchText && visibleNonPinnedCount === 0;
  const fillEffective = fill && !ctx.readOnly;
  const { panelMaxHeight, listHeight } = getQuickPanelHeights({
    isVisible: isPanelPresent,
    collapsed,
    readOnly: ctx.readOnly ?? false,
    pageSize: ctx.pageSize,
    fixedItemCount: fixedBottomItems.length,
    itemCount: scrollableItems.length,
    availableHeight,
    fill: fillEffective,
    chromeHeight: measuredChromeHeight ?? undefined,
  });
  const fixedBottomHeight = fixedBottomItems.length * ITEM_HEIGHT;

  const handlePanelMouseMove = useCallback(() => {
    scrollTriggerRef.current = 'initial';
    if (!ctx.readOnly) {
      setActiveIndex((active) => (active === -1 ? active : -1));
    }
    setIsMouseOver((prev) => (prev ? prev : true));
  }, [ctx.readOnly]);

  // info 列表项渲染
  const renderRow = useCallback(
    (item: QuickPanelListItem, itemIndex: number) => {
      if (!item) return null;

      return (
        <QuickPanelRow
          active={
            (!(ctx.readOnly ?? false) || (item.fixedToBottom ?? false)) && itemIndex === activeIndex
          }
          dataId={item.id}
          hoverEnabled={isMouseOver}
          item={item}
          readOnly={ctx.readOnly}
          selected={!(ctx.readOnly ?? false) && (item.isSelected ?? false)}
          onSelect={() => handleItemAction(item, 'click')}
        />
      );
    },
    [activeIndex, ctx.readOnly, handleItemAction, isMouseOver],
  );

  return (
    <PanelWrapper
      ref={panelRef}
      $isVisible={ctx.isVisible}
      $maxHeight={panelMaxHeight}
    >
      <PanelBodyContainer
        ref={bodyRef}
        $isVisible={ctx.isVisible}
        onKeyDown={handlePanelKeyDown}
        onKeyUp={handlePanelKeyUp}
        onMouseMove={handlePanelMouseMove}
      >
        {ctx.readOnly ? (
          <QuickPanelReadOnlyHeader
            title={ctx.title}
            onClose={() => handleClose('click')}
          />
        ) : null}
        {collapsed ? (
          <PanelCollapsedText>无匹配结果</PanelCollapsedText>
        ) : null}
        {!collapsed || fixedBottomItems.length > 0 ? (
          <PanelListRegion
            $height={
              (collapsed ? 0 : listHeight) + fixedBottomHeight
            }
          >
            {!collapsed
              ? scrollableItems.map((item, index) => (
                  <div key={item.id ?? index}>{renderRow(item, index)}</div>
                ))
              : null}
            {fixedBottomItems.length > 0 ? (
              <PanelFixedBottom>
                {fixedBottomItems.map((item, index) => (
                  <div key={item.id ?? index}>
                    {renderRow(item, scrollableItems.length + index)}
                  </div>
                ))}
              </PanelFixedBottom>
            ) : null}
          </PanelListRegion>
        ) : null}
        {!ctx.readOnly ? (
          <QuickPanelFooter
            containerRef={footerRef}
            title={ctx.title}
            assistiveKey={footerWidth >= 500 ? 'Ctrl' : undefined}
            assistiveKeyActive={isAssistiveKeyPressed}
            showPageHint
            confirmLabel={ctx.multiple ? '多选' : undefined}
          />
        ) : null}
      </PanelBodyContainer>
    </PanelWrapper>
  );
};

export { QuickPanelView };