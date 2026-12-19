import { motion, useAnimation, AnimatePresence } from 'framer-motion';
import { useWacosReducedMotion } from '../../hooks/useWacosReducedMotion';
import { useContextMenu, useDesktop, useDockMetrics } from '../../providers';
import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useResizeDetector } from 'react-resize-detector';
import styled from 'styled-components';
import {
  DesktopLnkQueryResponse,
  useDesktopLnk,
  useDesktopTrashFile,
} from '../../../../../../apis/desktop';
import { AppIcon } from './AppIcon';
import {
  DockInitMenuNames,
  DockInitMenuOptions,
  DockItem,
  DockPosition,
  DockRunningState,
  IconSize,
  SystemDockType,
  isHorizontalDockPosition,
} from '../../consts/dock';
import {
  MacContextMenuConfigs,
  MacContextMenuData,
  MacContextMenuKeys,
} from '../../consts/contextMenu';
import { MacContextActionKeys } from '../../consts/contextMenu/contextMenuKeys';
import { ReactSortable } from 'react-sortablejs';
import { DockSeparator } from './DockSeparator';
import { KKOrbSection } from './KKOrbSection';
import { DockOverflowTrigger } from './DockOverflowTrigger';
import { DockOverflowPanel } from './DockOverflowPanel';
import { DockMeasureContent } from './DockMeasureContent';
import { DockPoof } from './DockPoof';
import { DOCK_ICON_CONTAINER_WIDTH, DOCK_SAFE_HORIZONTAL_PADDING } from './consts';
import { useDockOverflowSplit } from './hooks/useDockOverflowSplit';
import {
  LAUNCHPAD_APP_DRAG_MIME,
  parseLaunchpadDragPayload,
} from '../../utils/launchpadDragPayload';
import { useIdeAppFileDrop } from '../../hooks/useIdeAppFileDrop';
import { useWallpaperSuspended } from '../../../../providers/WallpaperVisibilityProvider';

// info 顶部Dock最小留白
const DOCK_TOP_MARGIN = 10;

// info Dock双击打开防抖间隔
const DOCK_OPEN_DEBOUNCE_MS = 600;

type DockButtonProps = {
  // info 快捷栏项数据
  item: DockItem;
  // info 打开回调
  onOpen: (filePath?: string, rect?: DOMRect) => void;
  // info 右键菜单Key
  menuKey: string;
  // info 图标尺寸
  size: IconSize;
  // info 是否支持文件拖放
  enableFileDrop: boolean;
  // info 拖放整包委托处理（IDE 拖放打开项目等场景；命中后不走默认单文件打开）
  onDropFiles?: (files: File[]) => void | Promise<void>;
  // info 运行状态
  runningState?: DockRunningState;
  // info 移入回收站回调
  onTrashFiles: (paths: string[]) => Promise<void>;
  // info WacOS 放大：外层注入的缩放系数（1 = 原始大小）
  magnifyScale?: number;
  // info WacOS 放大：鼠标按住时的黑罩（dock.rs:2417-2420）
  pressed?: boolean;
};

// info 快捷栏按钮组件
const DockButton: React.FC<DockButtonProps> = ({
  item,
  onOpen,
  menuKey,
  size,
  enableFileDrop,
  onDropFiles,
  runningState = DockRunningState.NotRunning,
  onTrashFiles,
  magnifyScale = 1,
  pressed = false,
}) => {
  const controls = useAnimation();
  const lastOpenTimeRef = useRef(0);
  const isRecycleBin = item.app.id === DockInitMenuNames.Garbage;
  // info reduce-motion：弹跳禁用（dock.rs animar_abertura 降级源）
  const shouldReduceMotion = useWacosReducedMotion();

  // info 单击=打开/还原（dock.rs:2962-3045：macOS Dock 单击激活/启动；
  // 动作放 click，双击只补弹跳，避免 click+dblclick 双触发）
  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      const now = Date.now();

      if (now - lastOpenTimeRef.current < DOCK_OPEN_DEBOUNCE_MS) {
        return;
      }

      lastOpenTimeRef.current = now;
      const rect = e.currentTarget.getBoundingClientRect();
      onOpen(undefined, rect);
    },
    [onOpen],
  );

  // info 双击处理（仅弹跳动画；动作由 click 完成）
  const handleDoubleClick = useCallback(
    () => {
      const now = Date.now();

      if (now - lastOpenTimeRef.current < DOCK_OPEN_DEBOUNCE_MS) {
        return;
      }

      lastOpenTimeRef.current = now;
      // info WacOS Dock 启动弹跳：620ms 纯位移抛物线 4u(1-u)，幅度 0.5·tile（dock.rs:1454,1461-1467）
      // medium tile 64 → hop 32px；无 scale 分量（WacOS 弹跳不改尺寸）
      if (!shouldReduceMotion) {
        controls.start({
          y: [0, -32, 0],
          transition: {
            duration: 0.62,
            times: [0, 0.5, 1],
            ease: ['linear', 'linear'] as const,
          },
        });
      }
    },
    [controls, shouldReduceMotion],
  );

  // info 拖拽经过处理
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // info 文件拖放处理
  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const files = Array.from(e.dataTransfer.files);
      if (files.length === 0) return;

      // info 拖放整包委托（IDE 打开项目等），命中后不走默认单文件打开
      if (onDropFiles) {
        await onDropFiles(files);
        return;
      }

      if (isRecycleBin) {
        const filePaths = files
          .map((file) => window.electron?.utils.onQueryFilePath(file))
          .filter((filePath): filePath is string => Boolean(filePath));

        if (filePaths.length > 0) {
          await onTrashFiles(filePaths);
        }

        return;
      }

      const file = files[0];
      const filePath = window.electron?.utils.onQueryFilePath(file);
      if (filePath) {
        onOpen(filePath);
      }
    },
    [isRecycleBin, onDropFiles, onOpen, onTrashFiles],
  );

  return (
    <DockButtonWrapper
      id={item.app.id}
      /* info WacOS 放大：scale 由父级按 cos² 曲线统一驱动（dock.rs:882-1040），
         底部锚定（origin bottom），邻位推移交给外层 flex 布局 */
      animate={controls}
      style={{ scale: magnifyScale, transformOrigin: 'bottom center' }}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onDragOver={enableFileDrop ? handleDragOver : undefined}
      onDrop={enableFileDrop ? handleDrop : undefined}
      data-menu={menuKey}
      data-lnk-path={String(item.app.id)}
      data-icon-path={item.app.icon}
    >
      <AppIcon
        app={item.app}
        size={size}
        runningState={runningState}
        pressed={pressed}
        magnifyScale={magnifyScale}
      />
    </DockButtonWrapper>
  );
};

type EnhancedDockProps = {
  // info 快捷栏距离底部的距离
  bottom: number;
};

export const EnhancedDock = ({ bottom }: EnhancedDockProps) => {
  const [{ data: desktopLnkData }, refreshDesktopLnk] = useDesktopLnk(true);
  const { width, height, ref } = useResizeDetector();
  const {
    width: dockAreaWidth,
    height: dockAreaHeight,
    ref: dockAreaRef,
  } = useResizeDetector();
  const {
    width: fullDockWidth,
    height: fullDockHeight,
    ref: fullDockMeasureRef,
  } = useResizeDetector();
  const {
    width: fixedDockWidth,
    height: fixedDockHeight,
    ref: fixedDockMeasureRef,
  } = useResizeDetector();
  const { dockPosition, safeArea, setDockMetrics } = useDockMetrics();
  const overflowAreaRef = useRef<HTMLDivElement>(null);
  const [overflowExpanded, setOverflowExpanded] = useState(false);
  const [isLaunchpadDragOver, setIsLaunchpadDragOver] = useState(false);
  const dockBottom = bottom + 12;

  // info dock位置切换动画：生效位置延迟更新，收缩完成后才切换到新位置
  const [effectiveDockPosition, setEffectiveDockPosition] =
    useState(dockPosition);
  // info 顶部Dock位置：保留最小留白并避开菜单栏
  const dockTop = useMemo(() => {
    if (effectiveDockPosition !== DockPosition.Top) {
      return safeArea.top;
    }

    return Math.max(DOCK_TOP_MARGIN, safeArea.top - (height ?? 0));
  }, [effectiveDockPosition, height, safeArea.top]);
  // info 上一次dock位置引用，用于检测位置变化
  const prevDockPositionRef = useRef(dockPosition);
  // info dock内容缩放动画控制器
  const dockTransitionControls = useAnimation();
  // info 是否正在进行位置切换动画
  const [isDockPositionTransitioning, setIsDockPositionTransitioning] =
    useState(false);

  const isVerticalDock = !isHorizontalDockPosition(effectiveDockPosition);
  const {
    dockItems,
    quickDockItems,
    temporaryDockItems,
    dockRunningState,
    launchApp,
    reorderQuickApps,
    openInternalApp,
    restoreInternalApp,
    internalWindowState,
    addQuickDockItem,
    removeQuickDockItem,
    kkOrbEnabled,
  } = useDesktop();
  const {
    iconSize,
    showAt,
    macOSKKOrbFixedPositionEnabled,
    macOSKKOrbPosition,
    setMacOSKKOrbPosition,
  } = useContextMenu();
  const [, trashFilesRequest] = useDesktopTrashFile();
  const { onIdeFileDrop } = useIdeAppFileDrop();

  const desktopLnkPaths = useMemo(() => {
    const resp = desktopLnkData as DesktopLnkQueryResponse | undefined;

    return new Set((resp?.lnkFiles ?? []).map((file) => file.lnkPath));
  }, [desktopLnkData]);

  const queryDesktopLnkPaths = useCallback(async () => {
    if (desktopLnkData) {
      return desktopLnkPaths;
    }

    const { data } = await refreshDesktopLnk();

    return new Set((data?.lnkFiles ?? []).map((file) => file.lnkPath));
  }, [desktopLnkData, desktopLnkPaths, refreshDesktopLnk]);

  // info 移动拖拽文件到系统回收站
  const handleTrashFiles = useCallback(
    async (paths: string[]) => {
      await trashFilesRequest({ data: { paths } });
    },
    [trashFilesRequest],
  );

  // info 内置应用右键菜单处理
  const handleSystemDockContextMenu = useCallback(
    (e: React.MouseEvent, item: DockItem) => {
      e.preventDefault();
      e.stopPropagation();
      const menuKey = MacContextMenuKeys.SystemDock;
      const dataset = {
        lnkPath: String(item.app.id),
        iconPath: item.app.icon,
      };
      const processedItems = MacContextMenuData[menuKey].map((it) => ({
        ...it,
        params: { ...it.params, ...dataset },
      }));

      showAt(
        { x: e.clientX, y: e.clientY, button: 'right', dataset },
        processedItems,
        MacContextMenuConfigs[menuKey],
      );
    },
    [showAt],
  );

  // info 快捷应用右键菜单处理（绕过ReactSortable事件冒泡阻断）
  const handleQuickDockContextMenu = useCallback(
    (e: React.MouseEvent, item: DockItem) => {
      e.preventDefault();
      e.stopPropagation();
      const menuKey = MacContextMenuKeys.Dock;
      const srcItems = MacContextMenuData[menuKey];
      const dataset = {
        lnkPath: String(item.app.id),
        iconPath: item.app.icon,
      };
      // info 将dataset合并到每个菜单项的params中
      void queryDesktopLnkPaths().then((paths) => {
        const processedItems = srcItems
          .filter(
            (it) =>
              it.action !== MacContextActionKeys.OpenExplorerPath ||
              paths.has(String(item.app.id)),
          )
          .map((it) => ({
            ...it,
            params: { ...it.params, ...dataset },
          }));
        showAt(
          { x: e.clientX, y: e.clientY, button: 'right', dataset },
          processedItems,
          MacContextMenuConfigs[menuKey],
        );
      });
    },
    [queryDesktopLnkPaths, showAt],
  );

  // info Launchpad应用拖拽进入处理
  const handleLaunchpadDragEnter = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(LAUNCHPAD_APP_DRAG_MIME)) return;

    setIsLaunchpadDragOver(true);
  }, []);

  // info Launchpad应用拖拽离开处理
  const handleLaunchpadDragLeave = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(LAUNCHPAD_APP_DRAG_MIME)) return;
    if (event.currentTarget.contains(event.relatedTarget as Node | null))
      return;

    setIsLaunchpadDragOver(false);
  }, []);

  // info Launchpad应用拖拽经过处理
  const handleLaunchpadDragOver = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(LAUNCHPAD_APP_DRAG_MIME)) return;

    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  // info Launchpad应用投放处理
  const handleLaunchpadDrop = useCallback(
    (event: React.DragEvent) => {
      if (!event.dataTransfer.types.includes(LAUNCHPAD_APP_DRAG_MIME)) return;

      event.preventDefault();
      event.stopPropagation();

      const rawPayload = event.dataTransfer.getData(LAUNCHPAD_APP_DRAG_MIME);
      const payload = parseLaunchpadDragPayload({ rawPayload });

      if (!payload) {
        setIsLaunchpadDragOver(false);
        return;
      }

      const isKnownDockOption = DockInitMenuOptions.some(
        (dockOption) => dockOption.id === payload.app.id,
      );
      const alreadyPinned = quickDockItems.some(
        (item) => item.app.id === payload.app.id,
      );

      setIsLaunchpadDragOver(false);

      if (alreadyPinned) return;

      if (payload.source === 'desktop') {
        void queryDesktopLnkPaths().then((paths) => {
          if (!paths.has(payload.app.id)) return;
          addQuickDockItem(payload.app);
        });
        return;
      }

      if (!isKnownDockOption) return;
      addQuickDockItem(payload.app);
    },
    [addQuickDockItem, quickDockItems, queryDesktopLnkPaths],
  );

  // info 内置应用列表（乐享壁纸等）
  const yuanDockItems = useMemo(() => {
    return dockItems.filter((item) => item.type === SystemDockType.YuanApp);
  }, [dockItems]);

  // info 当前Dock主轴安全展示尺寸
  const safeDockMainSize = useMemo(() => {
    const baseSize = isVerticalDock
      ? (dockAreaHeight ?? window.innerHeight)
      : (dockAreaWidth ?? window.innerWidth);

    return Math.max(0, baseSize - DOCK_SAFE_HORIZONTAL_PADDING);
  }, [dockAreaHeight, dockAreaWidth, isVerticalDock]);

  // info 完整Dock主轴测量尺寸
  const fullDockMainSize = isVerticalDock ? fullDockHeight : fullDockWidth;

  // info 固定Dock主轴测量尺寸
  const fixedDockMainSize = isVerticalDock ? fixedDockHeight : fixedDockWidth;

  const {
    visibleQuickDockItems,
    collapsedQuickDockItems,
    visibleTemporaryDockItems,
    collapsedTemporaryDockItems,
    hasCollapsedItems,
  } = useDockOverflowSplit({
    quickDockItems,
    temporaryDockItems,
    iconSize,
    dockPosition: effectiveDockPosition,
    safeDockMainSize,
    fullDockMainSize,
    fixedDockMainSize,
  });

  // info dock位置切换动画：检测dockPosition变化，执行收缩→切换→扩展序列
  useEffect(() => {
    if (prevDockPositionRef.current === dockPosition) return;

    const animatePositionTransition = async () => {
      setIsDockPositionTransitioning(true);

      // 阶段1：从外到内收缩至中心点
      await dockTransitionControls.start({
        scale: 0,
        transition: { duration: 0.25, ease: [0.4, 0, 1, 1] },
      });

      // 阶段2：收缩完成，切换到新位置
      setEffectiveDockPosition(dockPosition);
      prevDockPositionRef.current = dockPosition;

      // 阶段3：从中心点向内到外扩展
      await dockTransitionControls.start({
        scale: 1,
        transition: { duration: 0.3, ease: [0, 0, 0.2, 1] },
      });

      setIsDockPositionTransitioning(false);
    };

    void animatePositionTransition();
  }, [dockPosition, dockTransitionControls]);

  // info 是否存在可收纳应用区域
  const hasOverflowArea =
    visibleQuickDockItems.length > 0 ||
    visibleTemporaryDockItems.length > 0 ||
    hasCollapsedItems;

  // info 收纳应用数量
  const collapsedDockItemCount =
    collapsedQuickDockItems.length + collapsedTemporaryDockItems.length;

  // info 切换收纳浮框展开状态
  const handleToggleOverflowExpanded = useCallback(() => {
    setOverflowExpanded((prev) => !prev);
  }, []);

  // info 仅允许可见快捷应用排序，收纳中的快捷应用保持原顺序追加在后
  const handleVisibleQuickReorder = useCallback(
    (newList: DockItem[]) => {
      const newApps = [
        ...newList.map((item) => item.app),
        ...collapsedQuickDockItems.map((item) => item.app),
      ];

      reorderQuickApps(newApps);
    },
    [collapsedQuickDockItems, reorderQuickApps],
  );

  // info WacOS 拖出 Dock 移除快捷方式（dock.rs:3375-3405：落点超出底板
  // 1.2×tile 判定拖出）→ removeQuickDockItem 触发 poof。
  // info forceFallback 模式下 onEnd 的 evt.originalEvent 是 MouseEvent，
  // 直接取落点坐标判定即可；拖出时 Sortable 已把项还原回原位，
  // 删除后 quickDockItems ID 消失由既有 poof 机制接管。
  const handleQuickDockDragEnd = useCallback(
    (evt: { originalEvent?: Event; item: HTMLElement }) => {
      const original = evt.originalEvent as MouseEvent | undefined;

      if (!original || !dockContentRef.current) return;

      const rect = dockContentRef.current.getBoundingClientRect();
      // 容差：底板外 1.2×tile（tile 48 → ≈58px，dock.rs:3375-3405）
      const threshold = 58;
      const draggedOut = isVerticalDock
        ? original.clientX < rect.left - threshold ||
          original.clientX > rect.right + threshold
        : original.clientY < rect.top - threshold ||
          original.clientY > rect.bottom + threshold;

      if (!draggedOut) return;

      // info evt.item 是排序包裹层（无 id），从 data-app-id 取应用标识
      const appId = evt.item?.dataset?.appId;

      if (!appId) return;

      // info poof 定位直接取拖拽元素落定位置：此时元素仍在 DOM；
      // 若等既有 ID 消失检测再定位，元素已卸载会拿不到 rect
      const itemRect = evt.item.getBoundingClientRect();
      setPoofState({
        key: Date.now(),
        appId,
        rect: {
          x: itemRect.x + itemRect.width / 2,
          y: itemRect.y + itemRect.height / 2,
          size: itemRect.width,
        },
      });

      removeQuickDockItem(appId);
    },
    [isVerticalDock, removeQuickDockItem],
  );

  useEffect(() => {
    if (!hasCollapsedItems) {
      setOverflowExpanded(false);
    }
  }, [hasCollapsedItems]);

  useEffect(() => {
    const handleDocumentMouseDown = (event: MouseEvent) => {
      const target = event.target;

      if (!(target instanceof Node)) return;

      if (overflowAreaRef.current?.contains(target)) return;

      setOverflowExpanded(false);
    };

    if (!overflowExpanded) return undefined;

    document.addEventListener('mousedown', handleDocumentMouseDown);

    return () => {
      document.removeEventListener('mousedown', handleDocumentMouseDown);
    };
  }, [overflowExpanded]);

  useEffect(() => {
    setDockMetrics({
      width,
      height,
      bottom: dockBottom,
      dockPosition,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height, dockBottom, dockPosition]);

  // info WacOS poof：快捷方式被移除时在原图标位置播放烟雾消散（dock.rs:2461-2478）
  const prevQuickIdsRef = useRef<string>(
    JSON.stringify(quickDockItems.map((i) => i.app.id)),
  );
  const [poofState, setPoofState] = useState<{
    key: number;
    appId: string;
    rect: { x: number; y: number; size: number };
  } | null>(null);

  useEffect(() => {
    const prevIds: string[] = JSON.parse(prevQuickIdsRef.current);
    const nextIds = quickDockItems.map((i) => i.app.id);
    prevQuickIdsRef.current = JSON.stringify(nextIds);

    const removedId = prevIds.find((id) => !nextIds.includes(id));
    if (!removedId) return;

    const el = document.getElementById(removedId);
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPoofState({
      key: Date.now(),
      appId: removedId,
      rect: { x: r.x + r.width / 2, y: r.y + r.height / 2, size: r.width },
    });
  }, [quickDockItems]);

  useEffect(() => {
    if (!poofState) return undefined;
    const timer = window.setTimeout(() => setPoofState(null), 500);
    return () => window.clearTimeout(timer);
  }, [poofState]);

  // info ─── WacOS Dock 放大（dock.rs:882-1040,3527-3530）──────────────────────
  // 放大上限 = WacOS large 尺寸 128px（m = 128/tile，见 magnifyScaleOf）；
  // reach = 3.5 槽（Tahoe）；曲线 cos²；放大量按 τ=0.05s 指数逼近（≈150ms 到位）。
  // info reduce-motion：放大目标强制 0（dock.rs:3535-3537 reveal snaps 同口径降级）
  const shouldReduceMotionMag = useWacosReducedMotion();
  // info 壁纸挂起时停止 Dock 放大动画循环
  const suspended = useWallpaperSuspended();
  const isVerticalDockForMag = !isHorizontalDockPosition(effectiveDockPosition);
  const [magAmount, setMagAmount] = useState(0);
  const [pressedId, setPressedId] = useState<string | null>(null);
  const magFrameRef = useRef<number>(0);
  const magTargetRef = useRef(0);
  const magAmountRef = useRef(0);
  const lastMagTimeRef = useRef<number>(0);
  const lastMouseRef = useRef<{ x: number; y: number } | null>(null);

  // info 主轴几何：以 DockContent 实测中心定位每个图标
  const dockContentRef = useRef<HTMLDivElement | null>(null);

  // info 目标放大系数：鼠标在底板内时计算 cos² 曲线，否则 0
  const updateMagTarget = useCallback(
    (clientX: number, clientY: number) => {
      // info reduce-motion：放大禁用（目标恒 0）
      if (shouldReduceMotionMag) {
        magTargetRef.current = 0;
        return;
      }
      const content = dockContentRef.current;
      if (!content) {
        magTargetRef.current = 0;
        return;
      }
      const rect = content.getBoundingClientRect();
      // info 触发范围：垂直于 Dock 主轴的方向须邻近底板。两级容差：
      // - 触发（当前未放大）：仅底板外 8px，避免悬停任务栏/菜单栏等
      //   邻近区域就触发放大（用户反馈：底部/顶部同样蔓延）
      // - 保持（放大进行中）：放宽到 1.5×tile，覆盖放大后图标向外
      //   伸展量，悬停放大图标上半部不抖动；magAmount 衰减到阈值以下
      //   自动回落紧容差，远离后稳定归零，不会来回振荡
      // 此前只校验主轴导致另一轴不限，触发蔓延全屏（dock.rs:882-1040
      // 主轴 cos² 曲线不变）
      const tile = DOCK_ICON_CONTAINER_WIDTH[iconSize];
      const perpPad =
        magAmountRef.current > 0.05 ? tile * 1.5 : 8;
      const inside = isVerticalDockForMag
        ? clientX >= rect.left - perpPad && clientX <= rect.right + perpPad
        : clientY >= rect.top - perpPad && clientY <= rect.bottom + perpPad;
      if (!inside) {
        magTargetRef.current = 0;
        return;
      }

      const slot = tile * 1.0625 + 4; // slot + gap
      const reach = 3.5 * slot;
      const mouse = isVerticalDockForMag ? clientY : clientX;

      // 取所有图标中心，找最近距离
      let nearest = Infinity;
      const buttons = content.querySelectorAll<HTMLElement>('[data-icon-path]');
      buttons.forEach((b) => {
        const r = b.getBoundingClientRect();
        const c = isVerticalDockForMag
          ? r.top + r.height / 2
          : r.left + r.width / 2;
        const d = Math.abs(mouse - c);
        if (d < nearest) nearest = d;
      });
      if (nearest === Infinity || nearest >= reach) {
        magTargetRef.current = 0;
        return;
      }
      // cos² 曲线（dock.rs:1436-1445 classic）：k=cos(min(|d|,1)·π/2)，f=k²
      const dSlot = Math.min(nearest / reach, 1);
      const k = Math.cos(dSlot * (Math.PI / 2));
      magTargetRef.current = k * k;
    },
    [iconSize, isVerticalDockForMag, shouldReduceMotionMag],
  );

  // info 全局 mousemove：驱动目标量 + 按需 rAF 指数逼近循环
  useEffect(() => {
    // info 挂起或减少动效时停止放大循环并复位状态
    if (shouldReduceMotionMag || suspended) {
      magTargetRef.current = 0;
      magAmountRef.current = 0;
      setMagAmount(0);
      return undefined;
    }

    const tick = (now: number) => {
      const dt = lastMagTimeRef.current
        ? Math.min((now - lastMagTimeRef.current) / 1000, 0.1)
        : 0.016;
      lastMagTimeRef.current = now;
      // info amt += (t-amt)(1-e^(-dt/τ))，snap < 0.002（dock.rs:3527-3530）
      const tau = 0.05;
      const amt = magAmountRef.current;
      const target = magTargetRef.current;
      const next = amt + (target - amt) * (1 - Math.exp(-dt / tau));
      const snapped = Math.abs(next - target) < 0.002 ? target : next;
      magAmountRef.current = snapped;
      if (snapped !== amt) {
        setMagAmount(snapped);
      }
      // info 收敛到目标值后停止循环，等待下次 mousemove 再启动
      if (snapped === target) {
        magFrameRef.current = 0;
        lastMagTimeRef.current = 0;
        return;
      }
      magFrameRef.current = window.requestAnimationFrame(tick);
    };

    // info 仅在需要变化时启动动画帧循环
    const ensureLoop = () => {
      if (magFrameRef.current) return;
      lastMagTimeRef.current = 0;
      magFrameRef.current = window.requestAnimationFrame(tick);
    };

    const handleMove = (event: MouseEvent) => {
      lastMouseRef.current = { x: event.clientX, y: event.clientY };
      updateMagTarget(event.clientX, event.clientY);
      if (magTargetRef.current !== 0 || magAmountRef.current !== 0) {
        ensureLoop();
      }
    };
    window.addEventListener('mousemove', handleMove, { passive: true });

    // info 依赖变化后按最近鼠标位置重算目标并重启收敛，避免残留旧放大量
    const lastMouse = lastMouseRef.current;
    if (lastMouse) {
      updateMagTarget(lastMouse.x, lastMouse.y);
    } else {
      magTargetRef.current = 0;
    }
    if (magTargetRef.current !== magAmountRef.current) {
      ensureLoop();
    }

    return () => {
      window.removeEventListener('mousemove', handleMove);
      if (magFrameRef.current) {
        window.cancelAnimationFrame(magFrameRef.current);
        magFrameRef.current = 0;
      }
      lastMagTimeRef.current = 0;
    };
  }, [updateMagTarget, shouldReduceMotionMag, suspended]);

  // info 每个图标的放大系数：s = 1 + (m-1)·f·magAmt，f = cos²(|mouse-c|/reach)
  // info 放大上限统一收敛到 WacOS large 图标尺寸 128px（m = 128/tile）：
  // tile 48 → 2.667（与 dock.rs:375 large/tile 一致），medium 64 → 2.0，large 80 → 1.6；
  // 避免 medium/large 基底下放大溢出到 171/213px 遮挡桌面内容
  const magnifyScaleOf = useCallback(
    (element: HTMLElement | null): number => {
      if (magAmount <= 0.002 || !element) return 1;
      const mouse = lastMouseRef.current;
      if (!mouse) return 1;
      const tile = DOCK_ICON_CONTAINER_WIDTH[iconSize];
      const slot = tile * 1.0625 + 4;
      const reach = 3.5 * slot;
      const m = 128 / tile;
      const r = element.getBoundingClientRect();
      const center = isVerticalDockForMag
        ? r.top + r.height / 2
        : r.left + r.width / 2;
      const mousePos = isVerticalDockForMag ? mouse.y : mouse.x;
      const dd = Math.abs(mousePos - center) / reach;
      if (dd >= 1) return 1;
      const k = Math.cos(dd * (Math.PI / 2));
      return 1 + (m - 1) * k * k * magAmount;
    },
    [iconSize, isVerticalDockForMag, magAmount],
  );

  // info 分隔线放大：同 cos² 曲线，倍率上限 40/31（dock.rs:921-927 Tahoe）
  const sepRef = useRef<HTMLDivElement | null>(null);
  const sepScale = useMemo(() => {
    if (magAmount <= 0.002) return 1;
    const el = sepRef.current;
    if (!el) return 1;
    const mouse = lastMouseRef.current;
    if (!mouse) return 1;
    const tile = DOCK_ICON_CONTAINER_WIDTH[iconSize];
    const slot = tile * 1.0625 + 4;
    const reach = 3.5 * slot;
    const r = el.getBoundingClientRect();
    const center = isVerticalDockForMag
      ? r.top + r.height / 2
      : r.left + r.width / 2;
    const mousePos = isVerticalDockForMag ? mouse.y : mouse.x;
    const dd = Math.abs(mousePos - center) / reach;
    if (dd >= 1) return 1;
    const k = Math.cos(dd * (Math.PI / 2));
    return 1 + (40 / 31 - 1) * k * k * magAmount;
  }, [iconSize, isVerticalDockForMag, magAmount]);

  // info 按压黑罩：mousedown 记录、mouseup/pointercancel 清除（dock.rs:2417-2420）
  const handleDockPress = useCallback((event: React.MouseEvent) => {
    const target = (event.target as HTMLElement).closest('[data-icon-path]');
    // info DockButtonWrapper 的 id = item.app.id
    setPressedId(target ? target.id : null);
  }, []);
  useEffect(() => {
    if (!pressedId) return undefined;
    const clear = () => setPressedId(null);
    window.addEventListener('pointerup', clear);
    window.addEventListener('pointercancel', clear);
    window.addEventListener('mouseup', clear);
    return () => {
      window.removeEventListener('pointerup', clear);
      window.removeEventListener('pointercancel', clear);
      window.removeEventListener('mouseup', clear);
    };
  }, [pressedId]);

  return (
    <DockViewport ref={dockAreaRef}>
      {/* info poof 覆盖层：fixed 坐标定位在被移除图标上 */}
      {poofState && (
        <div
          style={{
            position: 'fixed',
            left: poofState.rect.x - poofState.rect.size / 2,
            top: poofState.rect.y - poofState.rect.size / 2,
            width: poofState.rect.size,
            height: poofState.rect.size,
            pointerEvents: 'none',
          }}
        >
          <DockPoof poofKey={poofState.key} tile={poofState.rect.size} />
        </div>
      )}

      <DockHiddenMeasure ref={fullDockMeasureRef} $dockPosition={dockPosition}>
        <DockMeasureContent
          yuanDockCount={yuanDockItems.length}
          quickDockCount={quickDockItems.length}
          temporaryDockCount={temporaryDockItems.length}
          iconSize={iconSize}
          kkOrbEnabled={kkOrbEnabled}
          mode="full"
          dockPosition={dockPosition}
        />
      </DockHiddenMeasure>

      <DockHiddenMeasure ref={fixedDockMeasureRef} $dockPosition={dockPosition}>
        <DockMeasureContent
          yuanDockCount={yuanDockItems.length}
          quickDockCount={0}
          temporaryDockCount={0}
          iconSize={iconSize}
          kkOrbEnabled={kkOrbEnabled}
          mode="fixed-with-trigger"
          dockPosition={dockPosition}
        />
      </DockHiddenMeasure>

      <DockContainer
        initial={{
          x:
            effectiveDockPosition === DockPosition.Left
              ? -100
              : effectiveDockPosition === DockPosition.Right
                ? 100
                : 0,
          y:
            effectiveDockPosition === DockPosition.Bottom
              ? 100
              : effectiveDockPosition === DockPosition.Top
                ? -100
                : 0,
          opacity: 0,
        }}
        animate={{ x: 0, y: 0, opacity: 1 }}
        transition={{ duration: 0.8, ease: 'easeOut' }}
        $bottom={dockBottom}
        $topInset={dockTop}
        $dockPosition={effectiveDockPosition}
        $launchpadDragOver={isLaunchpadDragOver}
        ref={ref}
        onDragEnter={handleLaunchpadDragEnter}
        onDragLeave={handleLaunchpadDragLeave}
        onDragOver={handleLaunchpadDragOver}
        onDrop={handleLaunchpadDrop}
      >
        <DockPositionTransition
          animate={dockTransitionControls}
          $overflow={isDockPositionTransitioning ? 'hidden' : 'visible'}
        >
          <DockBackgroundWrapper>
            {/* info 快捷栏玻璃态背景 */}
            <DockGlassBackground />
            {/* info 反射效果 */}
            <DockReflection />

            {/* info 快捷栏内容区域 */}
            <DockContent
              $dockPosition={effectiveDockPosition}
              ref={dockContentRef}
              onMouseDown={handleDockPress}
            >
              {/* info YuanApp内置应用 */}
              <AnimatePresence mode="popLayout">
                {yuanDockItems.map((item) => (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] as const }}
                    onContextMenu={(e) => handleSystemDockContextMenu(e, item)}
                  >
                    <DockButton
                      item={item}
                      enableFileDrop={item.id === DockInitMenuNames.IdeApp}
                      // info Yuna IDE 支持拖放文件夹/文件直接打开对应项目
                      onDropFiles={
                        item.id === DockInitMenuNames.IdeApp
                          ? onIdeFileDrop
                          : undefined
                      }
                      onOpen={(_filePath, rect) => {
                        // info Edge浏览器/Yuna IDE/Super Agent 使用独立Electron窗口打开
                        if (
                          item.id === DockInitMenuNames.EdgeBrowser ||
                          item.id === DockInitMenuNames.IdeApp ||
                          item.id === DockInitMenuNames.OsaApp
                        ) {
                          launchApp(item.id);
                          return;
                        }

                        // info 已打开的内窗：最小化→还原；已还原→不重复打开（macOS 行为）
                        const state = internalWindowState(item.id);
                        if (state === 'minimized') {
                          restoreInternalApp();
                          return;
                        }
                        if (state === 'normal' || state === 'zoomed') {
                          return;
                        }

                        openInternalApp(item, rect);
                      }}
                      menuKey={MacContextMenuKeys.SystemDock}
                      size={iconSize}
                      runningState={dockRunningState(item.id)}
                      onTrashFiles={handleTrashFiles}
                      magnifyScale={magnifyScaleOf(
                        document.getElementById(item.id),
                      )}
                      pressed={pressedId === item.app.id}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>

              {/* info 分隔符 + 可见快捷应用 + 可见临时应用 + 溢出收纳入口 */}
              {(hasOverflowArea || kkOrbEnabled) && (
                <div ref={sepRef} className="flex items-center self-center">
                  <DockSeparator
                    dockPosition={effectiveDockPosition}
                    magnifyScale={sepScale}
                  />
                </div>
              )}

              {hasOverflowArea && (
                <OverflowArea
                  ref={overflowAreaRef}
                  layout
                  $dockPosition={effectiveDockPosition}
                  transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] as const }}
                >
                  {visibleQuickDockItems.length > 0 && (
                    <Suspense fallback={null}>
                      <ReactSortable
                        list={visibleQuickDockItems}
                        setList={(newState) =>
                          handleVisibleQuickReorder(newState as DockItem[])
                        }
                        animation={300}
                        ghostClass="sortable-ghost"
                        className={
                          isVerticalDock
                            ? 'flex flex-col items-center space-y-2'
                            : 'flex items-end space-x-2'
                        }
                        forceFallback={true}
                        fallbackTolerance={3}
                        onEnd={handleQuickDockDragEnd}
                      >
                        {visibleQuickDockItems.map((item) => (
                          <div
                            key={item.id}
                            data-app-id={item.app.id}
                            onContextMenu={(e) =>
                              handleQuickDockContextMenu(e, item)
                            }
                          >
                            <DockButton
                              item={item}
                              enableFileDrop={true}
                              onOpen={(filePath) =>
                                launchApp(item.app.id, filePath)
                              }
                              menuKey={MacContextMenuKeys.Dock}
                              size={iconSize}
                              runningState={dockRunningState(item.id)}
                              onTrashFiles={handleTrashFiles}
                              magnifyScale={magnifyScaleOf(
                                document.getElementById(item.id),
                              )}
                              pressed={pressedId === item.app.id}
                            />
                          </div>
                        ))}
                      </ReactSortable>
                    </Suspense>
                  )}

                  {/* info 可见临时运行应用 */}
                  <AnimatePresence mode="popLayout">
                    {visibleTemporaryDockItems.map((item) => (
                      <motion.div
                        key={item.id}
                        layout
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.8 }}
                        transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] as const }}
                      >
                        <DockButton
                          item={item}
                          enableFileDrop={true}
                          onOpen={(filePath) =>
                            launchApp(item.app.id, filePath)
                          }
                          menuKey={MacContextMenuKeys.Dock}
                          size={iconSize}
                          runningState={dockRunningState(item.id)}
                          onTrashFiles={handleTrashFiles}
                          magnifyScale={magnifyScaleOf(
                            document.getElementById(item.id),
                          )}
                          pressed={pressedId === item.app.id}
                        />
                      </motion.div>
                    ))}
                  </AnimatePresence>

                  {hasCollapsedItems && (
                    <OverflowTriggerWrap $dockPosition={effectiveDockPosition}>
                      <DockOverflowTrigger
                        iconSize={iconSize}
                        dockPosition={effectiveDockPosition}
                        expanded={overflowExpanded}
                        onClick={handleToggleOverflowExpanded}
                        count={collapsedDockItemCount}
                      />

                      <DockOverflowPanel
                        open={overflowExpanded}
                        dockPosition={effectiveDockPosition}
                      >
                        {collapsedQuickDockItems.map((item) => (
                          <div
                            key={item.id}
                            onContextMenu={(e) =>
                              handleQuickDockContextMenu(e, item)
                            }
                          >
                            <DockButton
                              item={item}
                              enableFileDrop={true}
                              onOpen={(filePath) =>
                                launchApp(item.app.id, filePath)
                              }
                              menuKey={MacContextMenuKeys.Dock}
                              size={iconSize}
                              runningState={dockRunningState(item.id)}
                              onTrashFiles={handleTrashFiles}
                              magnifyScale={magnifyScaleOf(
                                document.getElementById(item.id),
                              )}
                              pressed={pressedId === item.app.id}
                            />
                          </div>
                        ))}

                        {collapsedTemporaryDockItems.map((item) => (
                          <DockButton
                            key={item.id}
                            item={item}
                            enableFileDrop={true}
                            onOpen={(filePath) =>
                              launchApp(item.app.id, filePath)
                            }
                            menuKey={MacContextMenuKeys.Dock}
                            size={iconSize}
                            runningState={dockRunningState(item.id)}
                            onTrashFiles={handleTrashFiles}
                            magnifyScale={magnifyScaleOf(
                              document.getElementById(item.id),
                            )}
                            pressed={pressedId === item.app.id}
                          />
                        ))}
                      </DockOverflowPanel>
                    </OverflowTriggerWrap>
                  )}
                </OverflowArea>
              )}

              {/* info KK流体球（始终在末尾渲染，仅此一处） */}
              <KKOrbSection
                enabled={kkOrbEnabled}
                fixedPosition={macOSKKOrbFixedPositionEnabled}
                position={macOSKKOrbPosition}
                setPosition={setMacOSKKOrbPosition}
                iconSize={iconSize}
                dockPosition={effectiveDockPosition}
              />
            </DockContent>
          </DockBackgroundWrapper>
        </DockPositionTransition>
      </DockContainer>
    </DockViewport>
  );
};


// info 快捷栏容器（绝对定位底部居中）
const DockContainer = styled(motion.div)<{
  $bottom: number;
  $topInset: number;
  $dockPosition: DockPosition;
  $launchpadDragOver: boolean;
}>`
  position: absolute;
  z-index: 50;
  display: flex;
  justify-content: center;
  pointer-events: auto;
  ${(p) => {
    if (p.$dockPosition === DockPosition.Left) {
      return `
        left: 12px;
        top: ${p.$topInset}px;
        bottom: 0;
        align-items: center;
      `;
    }

    if (p.$dockPosition === DockPosition.Right) {
      return `
        right: 12px;
        top: ${p.$topInset}px;
        bottom: 0;
        align-items: center;
      `;
    }

    if (p.$dockPosition === DockPosition.Top) {
      return `
        left: 0;
        right: 0;
        top: ${p.$topInset}px;
      `;
    }

    return `
      left: 0;
      right: 0;
      bottom: ${p.$bottom}px;
    `;
  }}

  & > div {
    outline: ${(p) =>
      p.$launchpadDragOver
        ? '2px solid rgba(255, 255, 255, 0.58)'
        : '0 solid transparent'};
    outline-offset: ${(p) => (p.$launchpadDragOver ? '8px' : '0')};
    border-radius: 30px;
    transition:
      outline-color 0.18s ease,
      outline-offset 0.18s ease;
  }

  @media (prefers-reduced-motion: reduce) {
    & > div {
      transition: none;
    }
  }
`;

// info 快捷栏背景包裹层
const DockBackgroundWrapper = styled.div`
  position: relative;
`;

// info 快捷栏玻璃态背景（Tahoe：blur32/饱和1.65 + 着色 rgba(71,71,74,.39)暗 / (143,143,145,.39)亮，圆角 = tile×0.40）
const DockGlassBackground = styled.div`
  position: absolute;
  inset: 0;
  backdrop-filter: blur(32px) saturate(1.65);
  -webkit-backdrop-filter: blur(32px) saturate(1.65);
  border-radius: var(--wacos-dock-plate-radius, 19px);
  border: 1px solid var(--wacos-rim-outer);
  box-shadow:
    inset 0 0 0 1px var(--wacos-rim-ambient),
    var(--wacos-shadow-popup);
  background-color: var(--wacos-dock-glass);
`;

// info Dock位置切换动画容器（收缩→切换→扩展）
const DockPositionTransition = styled(motion.div)<{
  $overflow: 'hidden' | 'visible';
}>`
  overflow: ${(p) => p.$overflow};
  border-radius: var(--wacos-dock-plate-radius, 19px);
  transform-origin: center center;
`;

// info 快捷栏反射渐变效果（顶部光丝：backdrop.rs:475-485）
const DockReflection = styled.div`
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to top,
    transparent,
    rgba(255, 255, 255, 0.04),
    rgba(255, 255, 255, 0.08)
  );
  border-radius: var(--wacos-dock-plate-radius, 19px);
  pointer-events: none;
`;

// info 快捷栏内容区域（Tahoe pad：pad_x = tile×0.125 = 6、上下 pad_top/bottom ≈ 7，图标间距 = slot 自然留白）
const DockContent = styled.div<{ $dockPosition: DockPosition }>`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 8px;
  gap: 4px;

  ${(p) =>
    !isHorizontalDockPosition(p.$dockPosition)
      ? `
    flex-direction: column;
    padding: 8px 8px;
  `
      : ''}
`;

// info 快捷栏按钮外层
const DockButtonWrapper = styled(motion.div)`
  position: relative;
  cursor: pointer;
`;

// info Dock视口测量容器
const DockViewport = styled.div`
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  top: 0;
  pointer-events: none;
`;

// info Dock隐藏测量容器
const DockHiddenMeasure = styled.div<{ $dockPosition: DockPosition }>`
  position: fixed;
  left: 0;
  bottom: -9999px;
  width: max-content;
  visibility: hidden;
  pointer-events: none;

  ${(p) =>
    !isHorizontalDockPosition(p.$dockPosition)
      ? `
    display: inline-flex;
  `
      : ''}
`;

// info 可收纳应用区域
const OverflowArea = styled(motion.div)<{ $dockPosition: DockPosition }>`
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 8px;
  pointer-events: auto;

  ${(p) =>
    !isHorizontalDockPosition(p.$dockPosition)
      ? `
    flex-direction: column;
    align-items: center;
  `
      : ''}
`;

// info 收纳入口包裹层
const OverflowTriggerWrap = styled.div<{ $dockPosition: DockPosition }>`
  position: relative;
  display: flex;
  align-items: flex-end;

  ${(p) =>
    !isHorizontalDockPosition(p.$dockPosition)
      ? `
    flex-direction: column;
    align-items: center;
  `
      : ''}
`;
