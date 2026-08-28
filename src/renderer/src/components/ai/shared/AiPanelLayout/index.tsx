import { useState, useCallback, useRef, useEffect, type JSX } from 'react';
import {
  LayoutWrapper,
  MainContent,
  DragOverlay,
  AIPanel,
  PanelHeader,
  PanelTitle,
  CloseButton,
  PanelContent,
  ResizeHandle,
} from './styles';

// info AiPanelLayout Props
interface AiPanelLayoutProps {
  // info 主内容区
  children: React.ReactNode;
  // info AI 侧栏内容
  aiPanel: React.ReactNode;
  // info 面板是否展开
  isPanelOpen: boolean;
  // info 面板默认宽度比例（0~1）
  defaultPanelSize?: number;
  // info 面板最小宽度比例
  minPanelSize?: number;
  // info 面板最大宽度比例
  maxPanelSize?: number;
  // info 面板标题
  panelTitle?: string;
  // info 关闭面板回调
  onPanelClose: () => void;
  // info 是否隐藏外层标题栏（内部面板已自带标题时使用）
  hideHeader?: boolean;
}

// info 默认比例
const DEFAULT_SIZE = 0.4;
const MIN_SIZE = 0.25;
const MAX_SIZE = 0.6;

// info ResizablePanel 分栏布局骨架
// info 提供主内容区 + AI 侧栏的分栏布局，支持展开/收起动画和拖拽调整宽度
export function AiPanelLayout(props: AiPanelLayoutProps): JSX.Element {
  const {
    children,
    aiPanel,
    isPanelOpen,
    defaultPanelSize = DEFAULT_SIZE,
    minPanelSize = MIN_SIZE,
    maxPanelSize = MAX_SIZE,
    panelTitle = 'AI 助手',
    onPanelClose,
    hideHeader = false,
  } = props;

  const containerRef = useRef<HTMLDivElement>(null);
  const [panelWidth, setPanelWidth] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartXRef = useRef(0);
  const dragStartWidthRef = useRef(0);

  // info 根据容器宽度计算初始面板宽度
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const containerWidth = container.getBoundingClientRect().width;
    setPanelWidth(Math.floor(containerWidth * defaultPanelSize));
  }, [defaultPanelSize]);

  // info 拖拽开始
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setIsDragging(true);
      dragStartXRef.current = e.clientX;
      dragStartWidthRef.current = panelWidth;
    },
    [panelWidth],
  );

  // info 拖拽中
  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const container = containerRef.current;
      if (!container) return;

      const containerWidth = container.getBoundingClientRect().width;
      const delta = dragStartXRef.current - e.clientX;
      const newWidth = dragStartWidthRef.current + delta;
      const clampedWidth = Math.max(
        Math.floor(containerWidth * minPanelSize),
        Math.min(Math.floor(containerWidth * maxPanelSize), newWidth),
      );

      setPanelWidth(clampedWidth);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, minPanelSize, maxPanelSize]);

  // info 用户选择文本时禁止拖拽
  const userSelect = isDragging ? 'none' : undefined;

  return (
    <LayoutWrapper ref={containerRef} style={{ userSelect } as React.CSSProperties}>
      <MainContent>
        {children}
        {/* info 拖拽期间渲染遮罩 — 阻止 webview 捕获鼠标事件 */}
        <DragOverlay $isDragging={isDragging} />
      </MainContent>
      {/* info E2E 测试钩子：打开态信号（关闭态 width:0 内部元素仍可能被误判可见） */}
      <AIPanel
        data-e2e={isPanelOpen ? 'ai-panel-open' : 'ai-panel-closed'}
        $isOpen={isPanelOpen}
        $panelWidth={panelWidth}
        $isDragging={isDragging}
      >
        {/* info 拖拽分隔条 — 位于面板左边缘（分隔主内容区与 AI 面板） */}
        <ResizeHandle
          $isOpen={isPanelOpen}
          $isDragging={isDragging}
          onMouseDown={handleMouseDown}
          title="拖动调整 AI 面板宽度"
        >
          <span className="resize-grip" />
        </ResizeHandle>
        {/* info 外层标题栏（hideHeader 时隐藏，由内部面板自行管理标题） */}
        {!hideHeader && (
          <PanelHeader>
            <PanelTitle>{panelTitle}</PanelTitle>
            <CloseButton onClick={onPanelClose} type="button" aria-label="关闭面板">
              {'×'}
            </CloseButton>
          </PanelHeader>
        )}
        <PanelContent>{aiPanel}</PanelContent>
      </AIPanel>
    </LayoutWrapper>
  );
}
