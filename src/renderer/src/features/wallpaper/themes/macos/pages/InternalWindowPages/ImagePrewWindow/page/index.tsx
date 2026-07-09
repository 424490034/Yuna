import React, { useCallback, useMemo, useState } from 'react';
import { InternalAppParams } from '../../../../providers/DesktopContext';
import { useShortcutManager } from './hooks/useShortcutManager';
import { useCanvasBoard } from './hooks/useCanvasBoard';
import { CanvasToolbar } from './components/CanvasToolbar';
import { CanvasStatusBar } from './components/CanvasStatusBar';
import { CanvasInlineToolbar } from './components/CanvasInlineToolbar';
import { CanvasShortcutModal } from './components/CanvasShortcutModal';
import { CanvasUIToggle } from './components/CanvasUIToggle';
import './styles/canvasBoard.css';

type ImagePrewWindowPageProps = {
  params?: InternalAppParams<{ urls: string[] }>;
};

export const ImagePrewWindowPage: React.FC<ImagePrewWindowPageProps> = ({
  params,
}) => {
  /** urls 的 JSON 序列化值，作为 useMemo 的稳定依赖，避免 params?.urls 引用不稳定导致频繁重算 */
  const urlsJson = JSON.stringify(params?.urls);
  /** 解析 urls 参数，兼容数组、字符串和嵌套对象格式 */
  const urls = useMemo(() => {
    const value = params?.urls;
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') return [value];
    if (value && typeof value === 'object' && 'urls' in value) {
      const inner = value.urls;
      return Array.isArray(inner) ? inner : [];
    }
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 使用序列化值 urlsJson 作为稳定依赖，避免 params?.urls 引用不稳定导致重复计算
  }, [urlsJson]);
  const [shortcutOpen, setShortcutOpen] = useState(false);
  const {
    shortcuts,
    shortcutText,
    capturingTool,
    beginCapture,
    clearShortcut,
    resetShortcuts,
    saveShortcuts,
  } = useShortcutManager();

  const {
    boardRef,
    boardContentRef,
    fileInputRef,
    statusText,
    countText,
    zoomText,
    uiVisible,
    setUiVisible,
    launchDate,
    inlineToolbar,
    onImport,
    onFileChange,
    onClearBoard,
    onResetZoom,
    onInlineFontSizeChange,
    onInlineColorChange,
  } = useCanvasBoard({
    urls,
    shortcuts,
    isCapturingShortcut: !!capturingTool,
  });

  /** 切换 UI 可见性 */
  const handleToggleUi = useCallback(() => {
    setUiVisible((prev) => !prev);
  }, [setUiVisible]);

  const handleOpenShortcut = useCallback(() => {
    setShortcutOpen(true);
  }, []);

  const handleCloseShortcut = useCallback(() => {
    setShortcutOpen(false);
  }, []);

  const handleSaveShortcuts = useCallback(() => {
    saveShortcuts();
  }, [saveShortcuts]);

  const handleResetShortcuts = useCallback(() => {
    resetShortcuts();
    saveShortcuts();
  }, [resetShortcuts, saveShortcuts]);

  const handleBlockContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
    },
    [],
  );

  return (
    <div className="canvas-board-page" onContextMenu={handleBlockContextMenu}>
      <div className="canvas-board" ref={boardRef} tabIndex={0}>
        <div className="canvas-board-content" ref={boardContentRef} />
      </div>
      <CanvasToolbar
        uiVisible={uiVisible}
        launchDate={launchDate}
        fileInputRef={fileInputRef}
        onImport={onImport}
        onClear={onClearBoard}
        onFileChange={onFileChange}
      />
      <CanvasInlineToolbar
        inlineToolbar={inlineToolbar}
        onFontSizeChange={onInlineFontSizeChange}
        onColorChange={onInlineColorChange}
      />
      <CanvasStatusBar
        statusText={statusText}
        countText={countText}
        zoomText={zoomText}
        uiVisible={uiVisible}
        onResetZoom={onResetZoom}
        onShortcutHelp={handleOpenShortcut}
      />
      <CanvasUIToggle uiVisible={uiVisible} onToggle={handleToggleUi} />
      <CanvasShortcutModal
        open={shortcutOpen}
        shortcutText={shortcutText}
        capturingTool={capturingTool}
        onClose={handleCloseShortcut}
        onBeginCapture={beginCapture}
        onClear={clearShortcut}
        onReset={handleResetShortcuts}
        onSave={handleSaveShortcuts}
      />
    </div>
  );
};
