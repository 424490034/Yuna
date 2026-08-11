/**
 * 工作区浏览器主体
 * 左侧文件树与右侧文件预览的双栏布局
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileOutlined, FolderOutlined, FolderOpenOutlined, LoadingOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { listTree, readTextFile, type TreeNode } from '../../lib/api-client';
import { PanelResizeDivider } from './PanelResizeDivider';
import { MonacoViewer } from './MonacoViewer';
import { MarkdownPreview } from './MarkdownPreview';
import { ImageViewer } from './ImageViewer';
import { PdfViewer } from './PdfViewer';
import { SheetViewer } from './SheetViewer';
import { classifyFileExt } from '../../lib/generated-files';
import { formatFileSize } from './format';

/* 整体布局容器 */
const BrowserContainer = styled.div`
  display: flex;
  width: 100%;
  height: 100%;
  overflow: hidden;
`;

/* 左侧文件树面板 */
const TreePanel = styled.div<{ $widthPct: number }>`
  width: ${({ $widthPct }) => `${$widthPct}%`};
  min-width: 180px;
  height: 100%;
  overflow: auto;
  border-right: 1px solid ${Color.BorderPrimary};
  background: ${Color.BackgroundSecondary};
  flex-shrink: 0;
`;

/* 右侧预览面板 */
const PreviewPanel = styled.div`
  flex: 1;
  min-width: 0;
  height: 100%;
  overflow: auto;
  background: ${Color.BackgroundPrimary};
`;

/* 树节点行 */
const TreeNodeRow = styled.div<{ $depth: number; $selected: boolean; $isDir: boolean }>`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  padding-left: ${({ $depth }) => `${12 + $depth * 16}px`};
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  color: ${({ $selected }) =>
    $selected ? Color.TextPrimary : Color.TextSecondary};
  background: ${({ $selected }) =>
    $selected ? Color.PrimaryLight : Color.Transparent};
  user-select: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: ${({ $isDir }) => ($isDir ? FontWeight.Medium : FontWeight.Regular)};

  &:hover {
    background: ${({ $selected }) =>
      $selected ? Color.PrimaryLight : Color.BackgroundSecondary};
    color: ${Color.TextPrimary};
  }
`;

/* 文件名文本 */
const TreeNodeName = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
`;

/* 标题栏 */
const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  border-bottom: 1px solid ${Color.BorderPrimary};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  flex-shrink: 0;
`;

/* 预览内容区 */
const PreviewContent = styled.div`
  padding: 16px;
  height: 100%;
  overflow: auto;
`;

/* 状态提示 */
const StateHint = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 200px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Medium};
  text-align: center;
`;

/* HTML 预览 iframe 容器 */
const HtmlPreviewShell = styled.div`
  width: 100%;
  min-height: 24rem;
  border-radius: 0.5rem;
  overflow: hidden;
  border: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--background));
`;

/* HTML 预览 iframe */
const HtmlPreviewFrame = styled.iframe`
  display: block;
  width: 100%;
  min-height: 24rem;
  border: none;
  background: white;
`;

/* WorkspaceBrowserBody 属性 */
interface WorkspaceBrowserBodyProps {
  /* 工作区根路径 */
  rootPath: string;
}

/* 树节点递归渲染组件属性 */
interface TreeNodeItemProps {
  node: TreeNode;
  depth: number;
  selectedPath: string;
  expandedPaths: Set<string>;
  onToggleExpand: (path: string) => void;
  onSelectNode: (node: TreeNode) => void;
}

/* 树节点递归渲染组件 */
function TreeNodeItem({ node, depth, selectedPath, expandedPaths, onToggleExpand, onSelectNode }: TreeNodeItemProps) {
  /* 是否有子节点 */
  const hasChildren = node.children && node.children.length > 0;
  /* 是否展开 */
  const isExpanded = expandedPaths.has(node.absPath);
  /* 是否选中 */
  const isSelected = selectedPath === node.absPath;

  /* 点击处理 */
  const handleClick = useCallback(() => {
    if (node.isDir) {
      onToggleExpand(node.absPath);
    } else {
      onSelectNode(node);
    }
  }, [node, onToggleExpand, onSelectNode]);

  return (
    <>
      <TreeNodeRow
        $depth={depth}
        $selected={isSelected}
        $isDir={node.isDir}
        onClick={handleClick}
        title={node.name}
      >
        {node.isDir ? (
          isExpanded ? (
            <FolderOpenOutlined aria-hidden="true" style={{ fontSize: 14 }} />
          ) : (
            <FolderOutlined aria-hidden="true" style={{ fontSize: 14 }} />
          )
        ) : (
          <FileOutlined aria-hidden="true" style={{ fontSize: 14 }} />
        )}
        <TreeNodeName>{node.name}</TreeNodeName>
        {node.size != null && !node.isDir && (
          <span style={{ fontSize: '10px', color: Color.TextSecondary, flexShrink: 0 }}>
            {formatFileSize(node.size)}
          </span>
        )}
      </TreeNodeRow>
      {hasChildren && isExpanded &&
        node.children!.map((child) => (
          <TreeNodeItem
            key={child.absPath}
            node={child}
            depth={depth + 1}
            selectedPath={selectedPath}
            expandedPaths={expandedPaths}
            onToggleExpand={onToggleExpand}
            onSelectNode={onSelectNode}
          />
        ))}
    </>
  );
}

/* 工作区浏览器主体组件 */
export function WorkspaceBrowserBody({ rootPath }: WorkspaceBrowserBodyProps) {
  /* 文件树数据 */
  const [treeRoot, setTreeRoot] = useState<TreeNode | null>(null);
  /* 树加载状态 */
  const [treeLoading, setTreeLoading] = useState(false);
  /* 树加载错误 */
  const [treeError, setTreeError] = useState<string | null>(null);
  /* 展开的目录路径 */
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
  /* 选中的文件路径 */
  const [selectedPath, setSelectedPath] = useState<string>('');
  /* 选中的节点 */
  const [selectedNode, setSelectedNode] = useState<TreeNode | null>(null);
  /* 预览文件内容 */
  const [previewContent, setPreviewContent] = useState<string>('');
  /* 预览加载状态 */
  const [previewLoading, setPreviewLoading] = useState(false);
  /* 左侧面板宽度百分比 */
  const [leftPct, setLeftPct] = useState(40);
  /* 容器引用（用于拖拽分隔条） */
  const containerRef = useRef<HTMLDivElement | null>(null);

  /* 加载文件树 */
  useEffect(() => {
    let cancelled = false;
    setTreeLoading(true);
    setTreeError(null);

    void listTree(rootPath, { maxDepth: 4, maxNodes: 200, includeHidden: false })
      .then((result) => {
        if (cancelled) return;
        if (!result.ok || !result.root) {
          setTreeError('文件树加载失败');
          return;
        }
        setTreeRoot(result.root);
        /* 自动展开根目录 */
        setExpandedPaths(new Set([result.root.absPath]));
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        setTreeError(message);
      })
      .finally(() => {
        if (!cancelled) setTreeLoading(false);
      });

    return () => { cancelled = true; };
  }, [rootPath]);

  /* 切换目录展开/折叠 */
  const handleToggleExpand = useCallback((path: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }, []);

  /* 选中文件节点 */
  const handleSelectNode = useCallback((node: TreeNode) => {
    setSelectedPath(node.absPath);
    setSelectedNode(node);
  }, []);

  /* 加载选中文件的内容 */
  useEffect(() => {
    if (!selectedNode || selectedNode.isDir) {
      setPreviewContent('');
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);

    void readTextFile(selectedNode.absPath)
      .then((result) => {
        if (cancelled) return;
        if (result.ok && result.content != null) {
          setPreviewContent(result.content);
        } else {
          setPreviewContent('');
        }
      })
      .catch(() => {
        if (!cancelled) setPreviewContent('');
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });

    return () => { cancelled = true; };
  }, [selectedNode]);

  /* 文件扩展名 */
  const selectedExt = useMemo(() => {
    if (!selectedNode) return '';
    const dot = selectedNode.name.lastIndexOf('.');
    return dot >= 0 ? selectedNode.name.slice(dot).toLowerCase() : '';
  }, [selectedNode]);

  /* 文件内容类型 */
  const contentType = useMemo(() => {
    return selectedExt ? classifyFileExt(selectedExt) : 'other';
  }, [selectedExt]);

  /* 根目录名称 */
  const rootName = useMemo(() => {
    const parts = rootPath.replace(/\\/g, '/').split('/');
    return parts[parts.length - 1] || '工作区';
  }, [rootPath]);

  /* 渲染预览内容 */
  const renderPreview = useCallback(() => {
    if (!selectedNode) {
      return (
        <StateHint>
          <FileOutlined style={{ fontSize: 32 }} />
          <span>请从左侧文件树选择文件进行预览</span>
        </StateHint>
      );
    }

    if (selectedNode.isDir) {
      return (
        <StateHint>
          <FolderOutlined style={{ fontSize: 32 }} />
          <span>已选中目录: {selectedNode.name}</span>
        </StateHint>
      );
    }

    if (previewLoading) {
      return (
        <StateHint>
          <LoadingOutlined style={{ fontSize: 24 }} />
          <span>正在加载文件...</span>
        </StateHint>
      );
    }

    if (!previewContent) {
      return (
        <StateHint>
          <FileOutlined style={{ fontSize: 24 }} />
          <span>无法预览此文件</span>
        </StateHint>
      );
    }

    /* 根据文件类型渲染对应查看器 */
    if (contentType === 'snapshot') {
      return (
        <ImageViewer
          filePath={selectedNode.absPath}
          fileName={selectedNode.name}
        />
      );
    }

    if (contentType === 'html') {
      return (
        <HtmlPreviewShell>
          <HtmlPreviewFrame
            title={selectedNode.name}
            srcDoc={previewContent}
            sandbox=""
            referrerPolicy="no-referrer"
          />
        </HtmlPreviewShell>
      );
    }

    if (selectedExt === '.md' || selectedExt === '.markdown') {
      return <MarkdownPreview content={previewContent} />;
    }

    if (selectedExt === '.pdf') {
      return (
        <PdfViewer
          filePath={selectedNode.absPath}
          fileName={selectedNode.name}
        />
      );
    }

    if (selectedExt === '.csv' || selectedExt === '.tsv') {
      return <SheetViewer content={previewContent} ext={selectedExt} />;
    }

    if (contentType === 'code') {
      return (
        <MonacoViewer
          content={previewContent}
          filePath={selectedNode.absPath}
        />
      );
    }

    /* 默认为纯文本展示 */
    return (
      <MonacoViewer
        content={previewContent}
        filePath={selectedNode.absPath}
      />
    );
  }, [selectedNode, previewLoading, previewContent, contentType, selectedExt]);

  /* 树加载错 */
  if (treeError) {
    return (
      <StateHint>
        <FileOutlined style={{ fontSize: 32 }} />
        <span>文件树加载失败: {treeError}</span>
      </StateHint>
    );
  }

  /* 树加载中 */
  if (treeLoading) {
    return (
      <StateHint>
        <LoadingOutlined style={{ fontSize: 32 }} />
        <span>正在加载文件树...</span>
      </StateHint>
    );
  }

  return (
    <BrowserContainer ref={containerRef}>
      <TreePanel $widthPct={leftPct}>
        <PanelHeader>
          <FolderOutlined aria-hidden="true" style={{ fontSize: 16 }} />
          <span>{rootName}</span>
        </PanelHeader>
        {treeRoot && (
          <TreeNodeItem
            node={treeRoot}
            depth={0}
            selectedPath={selectedPath}
            expandedPaths={expandedPaths}
            onToggleExpand={handleToggleExpand}
            onSelectNode={handleSelectNode}
          />
        )}
      </TreePanel>
      <PanelResizeDivider
        containerRef={containerRef}
        leftPct={leftPct}
        onResize={setLeftPct}
        minLeftPct={20}
        maxLeftPct={70}
      />
      <PreviewPanel>
        <PanelHeader>
          <FileOutlined aria-hidden="true" style={{ fontSize: 16 }} />
          <span>{selectedNode ? selectedNode.name : '文件预览'}</span>
        </PanelHeader>
        <PreviewContent>{renderPreview()}</PreviewContent>
      </PreviewPanel>
    </BrowserContainer>
  );
}
