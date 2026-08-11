/**
 * Artifact 右侧分栏面板
 * 展示 AI 生成文件的预览、源码、变更对比以及 Workspace 浏览器和变更记录
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CloseOutlined,
  FileOutlined,
  CodeOutlined,
  EyeOutlined,
  SwapOutlined,
  FolderOutlined,
  EditOutlined,
  ExpandAltOutlined,
  CompressOutlined,
  ExportOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Drawer } from '../../../../components/Drawer';
import { useArtifactPanelStore } from '../../stores/artifact-panel';
import type { ArtifactTab } from '../../stores/artifact-panel';
import { FilePreviewBody } from './FilePreviewBody';
import { WorkspaceBrowserBody } from './WorkspaceBrowserBody';
import { WORKSPACE_BROWSER_ENABLED } from './workspace-browser-config';
import { AcpSessionChangesView } from './AcpSessionChangesView';
import type { AcpSessionFileGroup } from '../../lib/acp/openclaw-file-activities';
import type { AgentSummary } from '../../types/agent';
import { hostApi } from '../../lib/host-api';
import { isHtmlPreviewExt } from '../../lib/generated-files';
import { htmlPreviewFileUrl } from '../../lib/local-html-browser';
import { useMessage } from '../../../../hooks/useMessage';

/* 面板内容容器 */
const PanelInner = styled.div`
  width: 100%;
  height: 100%;
  background: hsl(var(--background));
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;

/* 顶部标题栏 */
const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 0.75rem;
  border-bottom: 1px solid hsl(var(--border) / 0.3);
  flex-shrink: 0;
`;

/* 文件名标题 */
const HeaderTitle = styled.span`
  flex: 1;
  font-size: 0.8125rem;
  font-weight: 500;
  color: hsl(var(--foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 标签页容器 */
const TabBar = styled.div`
  display: flex;
  gap: 0;
  border-bottom: 1px solid hsl(var(--border) / 0.3);
  flex-shrink: 0;
`;

/* 单个标签页按钮 */
const TabButton = styled.button<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.5rem 0.75rem;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: ${({ $active }) =>
    $active ? 'hsl(var(--foreground))' : 'hsl(var(--muted-foreground))'};
  font-size: 0.75rem;
  font-weight: ${({ $active }) => ($active ? 500 : 400)};
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out);
  border-bottom-color: ${({ $active }) =>
    $active ? 'hsl(var(--primary))' : 'transparent'};

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: -2px;
  }

  &:hover {
    color: hsl(var(--foreground));
    background: hsl(var(--muted) / 0.2);
  }
`;

/* 关闭按钮 */
const CloseButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border: none;
  border-radius: 0.25rem;
  background: transparent;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out);

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover {
    background: hsl(var(--muted) / 0.4);
    color: hsl(var(--foreground));
  }
`;

/* 头部操作按钮（全屏切换、HTML 外部打开） */
const HeaderActionButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border: none;
  border-radius: 0.25rem;
  background: transparent;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out);

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover {
    background: hsl(var(--muted) / 0.4);
    color: hsl(var(--foreground));
  }
`;

/* 全屏预览层 */
const FullscreenLayer = styled.div`
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: hsl(var(--background));
`;

/* 内容区域 */
const ContentArea = styled.div`
  flex: 1;
  overflow: auto;
  padding: 0.75rem;
`;

/* 空状态提示 */
const EmptyState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 0.5rem;
  padding: 0 1.5rem;
  text-align: center;
`;

const EmptyTitle = styled.p`
  font-size: 0.8125rem;
  font-weight: 500;
  color: hsl(var(--foreground));
  margin: 0;
`;

const EmptyHint = styled.p`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  margin: 0;
  max-width: 20rem;
`;

/* 判断是否有 diff 内容可展示 */
function hasDiffContent(
  focusedFile: {
    fullContent?: string;
    edits?: Array<{ old: string; new: string }>;
    baseline?: unknown;
  } | null,
): boolean {
  if (!focusedFile) return false;
  if (focusedFile.fullContent != null) return true;
  if (focusedFile.edits?.length) {
    return focusedFile.edits.some((op) => op.old !== '' || op.new !== '');
  }
  return false;
}

/* ArtifactPanel 组件属性 */
export interface ArtifactPanelProps {
  fileGroups?: AcpSessionFileGroup[];
  uniqueFileCount?: number;
  agent?: AgentSummary | null;
  workspacePath?: string | null;
  workspaceLabel?: string;
  runStartedAt?: number | null;
  refreshSignal?: number;
}

/* Artifact 面板组件 */
export function ArtifactPanel({
  fileGroups,
  uniqueFileCount,
  agent: _agent,
  workspacePath,
  workspaceLabel: _workspaceLabel,
  runStartedAt: _runStartedAt,
  refreshSignal: _refreshSignal,
}: ArtifactPanelProps) {
  const open = useArtifactPanelStore((s) => s.open);
  const tab = useArtifactPanelStore((s) => s.tab);
  const focusedFile = useArtifactPanelStore((s) => s.focusedFile);
  const focusedChange = useArtifactPanelStore((s) => s.focusedChange);
  const widthPct = useArtifactPanelStore((s) => s.widthPct);
  const closePanel = useArtifactPanelStore((s) => s.closePanel);
  const setTab = useArtifactPanelStore((s) => s.setTab);

  /* 全屏预览状态 */
  const [isFullscreen, setIsFullscreen] = useState(false);
  const fullscreenToggleButtonRef = useRef<HTMLButtonElement>(null);
  const { success: _success, error: _error } = useMessage();

  /* 标签页切换 */
  const handleTabChange = useCallback(
    (newTab: ArtifactTab) => setTab(newTab),
    [setTab],
  );
  const canShowDiff = useMemo(() => hasDiffContent(focusedFile), [focusedFile]);
  const requestedTab = !WORKSPACE_BROWSER_ENABLED && tab === 'browser' ? 'changes' : tab;
  const visibleTab = requestedTab;

  /* 切换非预览标签时退出全屏 */
  useEffect(() => {
    if (tab !== 'preview') setIsFullscreen(false);
  }, [tab]);

  /* 全屏时聚焦切换按钮，并监听 Escape 退出 */
  useEffect(() => {
    if (!isFullscreen) return;
    fullscreenToggleButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen]);

  /* 当前聚焦文件是否为 HTML，以及对应的外部打开 URL */
  const htmlExternalUrl = useMemo(() => {
    if (!focusedFile || !isHtmlPreviewExt(focusedFile.ext)) return null;
    return htmlPreviewFileUrl({
      filePath: focusedFile.filePath,
      fileName: focusedFile.fileName,
      ext: focusedFile.ext,
    });
  }, [focusedFile]);

  /* 在系统浏览器中打开 HTML 文件 */
  const handleOpenHtmlExternally = useCallback(() => {
    if (!htmlExternalUrl) return;
    hostApi.webBrowser.openExternal(htmlExternalUrl).catch(() => {
      _error('无法在系统浏览器中打开 HTML');
    });
  }, [htmlExternalUrl, _error]);

  /* 切换全屏预览 */
  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((value) => !value);
  }, []);

  /* browser 标签页无需 focusedFile（工作区浏览器独立于文件预览） */
  if (!open || (tab !== 'browser' && !focusedFile)) return null;

  return (
    <Drawer
      open={open}
      placement="right"
      width={`${widthPct}%`}
      onClose={closePanel}
      isClose
      styles={{
        body: {
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          background: 'hsl(var(--background))',
        },
        content: {
          background: 'hsl(var(--background))',
        },
      }}
    >
      <PanelInner>
      <PanelHeader>
        <FileOutlined
          aria-hidden="true"
          style={{ fontSize: 14, color: 'hsl(var(--muted-foreground))' }}
        />
        <HeaderTitle>{focusedFile ? focusedFile.fileName : '工作区'}</HeaderTitle>
        {htmlExternalUrl && (
          <HeaderActionButton
            type="button"
            onClick={handleOpenHtmlExternally}
            title="在系统浏览器中打开 HTML"
            aria-label="在系统浏览器中打开 HTML"
            data-testid="html-preview-open-external"
          >
            <ExportOutlined aria-hidden="true" style={{ fontSize: 12 }} />
          </HeaderActionButton>
        )}
        <HeaderActionButton
          ref={fullscreenToggleButtonRef}
          type="button"
          onClick={toggleFullscreen}
          title={isFullscreen ? '退出全屏' : '进入全屏'}
          aria-label={isFullscreen ? '退出全屏' : '进入全屏'}
          data-testid="file-preview-fullscreen-toggle"
        >
          {isFullscreen
            ? <CompressOutlined aria-hidden="true" style={{ fontSize: 12 }} />
            : <ExpandAltOutlined aria-hidden="true" style={{ fontSize: 12 }} />}
        </HeaderActionButton>
        <CloseButton
          type="button"
          onClick={closePanel}
          title="关闭面板"
          aria-label="关闭文件预览面板"
        >
          <CloseOutlined aria-hidden="true" style={{ fontSize: 12 }} />
        </CloseButton>
      </PanelHeader>
      <TabBar role="tablist" aria-label="文件预览标签页">
        {WORKSPACE_BROWSER_ENABLED && (
          <TabButton
            type="button"
            role="tab"
            id="artifact-tab-browser"
            aria-selected={visibleTab === 'browser'}
            aria-controls="artifact-panel-content"
            $active={visibleTab === 'browser'}
            onClick={() => handleTabChange('browser')}
          >
            <FolderOutlined aria-hidden="true" style={{ fontSize: 12 }} />
            Workspace
          </TabButton>
        )}
        <TabButton
          type="button"
          role="tab"
          id="artifact-tab-preview"
          aria-selected={tab === 'preview'}
          aria-controls="artifact-panel-content"
          $active={tab === 'preview'}
          onClick={() => handleTabChange('preview')}
        >
          <EyeOutlined aria-hidden="true" style={{ fontSize: 12 }} />
          预览
        </TabButton>
        <TabButton
          type="button"
          role="tab"
          id="artifact-tab-source"
          aria-selected={tab === 'source'}
          aria-controls="artifact-panel-content"
          $active={tab === 'source'}
          onClick={() => handleTabChange('source')}
        >
          <CodeOutlined aria-hidden="true" style={{ fontSize: 12 }} />
          源码
        </TabButton>
        {canShowDiff && (
          <TabButton
            type="button"
            role="tab"
            id="artifact-tab-changes"
            aria-selected={tab === 'changes'}
            aria-controls="artifact-panel-content"
            $active={tab === 'changes'}
            onClick={() => handleTabChange('changes')}
          >
            <SwapOutlined aria-hidden="true" style={{ fontSize: 12 }} />
            变更
          </TabButton>
        )}
        <TabButton
          type="button"
          role="tab"
          id="artifact-tab-changes-session"
          aria-selected={tab === 'changes'}
          aria-controls="artifact-panel-content"
          $active={tab === 'changes'}
          onClick={() => handleTabChange('changes')}
        >
          <EditOutlined aria-hidden="true" style={{ fontSize: 12 }} />
          修改记录
        </TabButton>
      </TabBar>
      <ContentArea
        id="artifact-panel-content"
        role="tabpanel"
        aria-labelledby={`artifact-tab-${tab}`}
      >
        {WORKSPACE_BROWSER_ENABLED && workspacePath && (
          visibleTab === 'browser' ? (
            <WorkspaceBrowserBody
              rootPath={workspacePath}
            />
          ) : null
        )}
        {tab === 'preview' && (
          focusedFile ? (
            <FilePreviewBody file={focusedFile} tab="preview" canShowDiff={false} />
          ) : (
            <EmptyState>
              <EmptyTitle>未选择文件</EmptyTitle>
              <EmptyHint>点击对话中的文件卡片以选择文件进行预览</EmptyHint>
            </EmptyState>
          )
        )}
        {tab === 'source' && (
          focusedFile ? (
            <FilePreviewBody file={focusedFile} tab="source" canShowDiff={false} />
          ) : (
            <EmptyState>
              <EmptyTitle>未选择文件</EmptyTitle>
              <EmptyHint>点击对话中的文件卡片以选择文件查看源码</EmptyHint>
            </EmptyState>
          )
        )}
        {tab === 'changes' && (
          canShowDiff && focusedFile ? (
            <FilePreviewBody file={focusedFile} tab="changes" canShowDiff={true} />
          ) : fileGroups && fileGroups.length > 0 ? (
            <AcpSessionChangesView
              fileGroups={fileGroups}
              uniqueFileCount={uniqueFileCount ?? 0}
              focus={focusedChange ?? undefined}
            />
          ) : (
            <EmptyState>
              <EmptyTitle>暂无修改记录</EmptyTitle>
              <EmptyHint>对话中的文件变更会显示在这里</EmptyHint>
            </EmptyState>
          )
        )}
      </ContentArea>
      </PanelInner>
      {isFullscreen && tab === 'preview' && focusedFile && createPortal(
        <FullscreenLayer
          data-testid="file-preview-fullscreen-layer"
          role="dialog"
          aria-modal="true"
          aria-label="全屏文件预览"
        >
          <FilePreviewBody file={focusedFile} tab="preview" canShowDiff={false} />
        </FullscreenLayer>,
        document.body,
      )}
    </Drawer>
  );
}

export default ArtifactPanel;