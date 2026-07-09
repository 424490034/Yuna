// info FolderTree — 目录树渲染组件
// info 处理 ```folder 代码块，将 JSON 格式的目录树渲染为可展开的树形组件
import React, { useState, useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

// info FolderTree Props
interface FolderTreeProps {
  /** JSON 格式的目录树内容 */
  content: string;
  /** 流式状态 — loading 时显示骨架屏 */
  streamStatus: 'loading' | 'done';
}

// info 目录树节点类型
interface TreeNode {
  /** 文件/目录名 */
  name: string;
  /** 类型：directory | file */
  type: string;
  /** 子节点（仅目录） */
  children?: TreeNode[];
  /** 文件大小（可选） */
  size?: string;
}

// info 校验并清洗节点结构，确保 name/type 字段存在，缺失时自动补充默认值
function sanitizeNode(raw: Record<string, unknown>): TreeNode {
  return {
    name: typeof raw.name === 'string' ? raw.name : 'unknown',
    type: typeof raw.type === 'string' ? raw.type : 'file',
    children: Array.isArray(raw.children)
      ? raw.children
          .filter((c): c is Record<string, unknown> => c !== null && typeof c === 'object')
          .map((c) => sanitizeNode(c))
      : undefined,
    size: typeof raw.size === 'string' ? raw.size : undefined,
  };
}

// info 解析 JSON 树（兼容单根节点和数组），校验并清洗结构
function parseTree(content: string): TreeNode | TreeNode[] | null {
  try {
    const parsed = JSON.parse(content);

    if (Array.isArray(parsed)) {
      return parsed
        .filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object')
        .map((item) => sanitizeNode(item));
    }

    if (parsed !== null && typeof parsed === 'object') {
      return sanitizeNode(parsed as Record<string, unknown>);
    }

    return null;
  } catch {
    return null;
  }
}

// info 树容器
const TreeContainer = styled.div`
  margin: 8px 0;
  padding: 8px 0;
  background: ${Color.BackgroundSecondary};
  border: 1px solid ${Color.BorderColor};
  border-radius: 8px;
  font-size: ${FontSize.Small};
  font-family: 'Cascadia Code', 'Fira Code', 'Courier New', monospace;
  overflow-x: auto;
`;

// info 树节点行
const TreeNodeRow = styled.div<{ depth: number }>`
  display: flex;
  align-items: center;
  padding: 2px 12px;
  padding-left: ${({ depth }) => 12 + depth * 20}px;
  cursor: default;
  user-select: none;
  white-space: nowrap;
  color: ${Color.TextPrimary};
  min-height: 24px;

  &:hover {
    background: ${Color.PrimaryLight};
  }
`;

// info 展开/收起图标
const ExpandIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  margin-right: 4px;
  font-size: 10px;
  color: ${Color.TextSecondary};
  cursor: pointer;
  flex-shrink: 0;
`;

// info 文件/文件夹图标
const TypeIcon = styled.span`
  margin-right: 6px;
  flex-shrink: 0;
`;

// info 文件名
const FileName = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info 文件大小
const FileSize = styled.span`
  margin-left: auto;
  padding-left: 12px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
  flex-shrink: 0;
`;

// info 加载中占位
const LoadingPlaceholder = styled.div`
  margin: 8px 0;
  padding: 20px;
  background: ${Color.BackgroundSecondary};
  border: 1px solid ${Color.BorderColor};
  border-radius: 8px;
  text-align: center;
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
`;

// info 解析错误提示
const ErrorMessage = styled.div`
  margin: 8px 0;
  padding: 8px 12px;
  background: ${Color.BackgroundSecondary};
  border: 1px solid ${Color.Error};
  border-radius: 8px;
  font-size: ${FontSize.Small};
  color: ${Color.Error};
  white-space: pre-wrap;
`;

// info 目录树节点组件（递归）
function TreeItem({ node, depth }: { node: TreeNode; depth: number }): JSX.Element {
  const [expanded, setExpanded] = useState(true);

  const isDirectory = node.type === 'directory';
  const hasChildren = isDirectory && node.children && node.children.length > 0;

  const handleToggle = useCallback(() => {
    if (isDirectory) {
      setExpanded((prev) => !prev);
    }
  }, [isDirectory]);

  const expandIcon = isDirectory ? (expanded ? '▼' : '▶') : '　';
  const typeIcon = isDirectory ? (expanded ? '📂' : '📁') : '📄';

  return (
    <>
      <TreeNodeRow depth={depth} onClick={handleToggle} title={node.name}>
        <ExpandIcon>{expandIcon}</ExpandIcon>
        <TypeIcon>{typeIcon}</TypeIcon>
        <FileName>{node.name}</FileName>
        {node.size && <FileSize>{node.size}</FileSize>}
      </TreeNodeRow>
      {/* 递归渲染子节点 */}
      {isDirectory && expanded && hasChildren &&
        node.children!.map((child, idx) => (
          <TreeItem key={`${child.name}-${idx}`} node={child} depth={depth + 1} />
        ))}
    </>
  );
}

// info FolderTree 组件 — 目录树渲染
export function FolderTree(props: FolderTreeProps): JSX.Element {
  const { content, streamStatus } = props;

  // info 解析 JSON
  const treeData = useMemo(() => parseTree(content), [content]);

  // info 流式未完成 → 显示加载中
  if (streamStatus === 'loading') {
    return <LoadingPlaceholder>正在生成目录结构…</LoadingPlaceholder>;
  }

  // info 解析失败 → 错误提示 + 源码降级
  if (!treeData) {
    return (
      <div>
        <ErrorMessage>目录树格式解析失败，请检查 JSON 格式</ErrorMessage>
        <pre style={{ margin: 0, padding: '8px 12px', fontSize: FontSize.Small, whiteSpace: 'pre-wrap' }}>
          {content}
        </pre>
      </div>
    );
  }

  // info 渲染树
  const nodes = Array.isArray(treeData) ? treeData : [treeData];

  return (
    <TreeContainer>
      {nodes.map((node, idx) => (
        <TreeItem key={`${node.name}-${idx}`} node={node} depth={0} />
      ))}
    </TreeContainer>
  );
}