/**
 * Agent 工作区文件树工具。
 * 从后端 listTree 接口获取文件树，并装饰文件节点元数据（扩展名、MIME 类型、内容类型等）。
 */
import { listTree, type TreeNode } from './api-client';
import {
  basenameOf,
  classifyFileExt,
  extnameOf,
  getMimeTypeForExt,
  type FileContentType,
} from './generated-files';

/** 工作区文件树节点（在原始 TreeNode 上附加前端展示元数据） */
export interface WorkspaceTreeNode {
  name: string;
  relPath: string;
  absPath: string;
  isDir: boolean;
  size?: number;
  mtime?: number;
  /** 当文件的 mtime 在指定运行开始时间之后或相同时为 true */
  isFresh?: boolean;
  ext?: string;
  mimeType?: string;
  contentType?: FileContentType;
  children?: WorkspaceTreeNode[];
}

/** loadWorkspaceTree 的返回结果 */
export interface LoadWorkspaceTreeResult {
  root: WorkspaceTreeNode;
  truncated: boolean;
}

/** loadWorkspaceTree 的可选配置 */
export interface LoadWorkspaceTreeOptions {
  runStartedAt?: number | null;
  maxDepth?: number;
  maxNodes?: number;
  includeHidden?: boolean;
}

/**
 * 递归装饰 TreeNode，附加前端所需元数据
 * @param node - 原始 TreeNode
 * @param runStartedAt - 运行开始时间戳，用于判断文件是否为本次运行产物
 * @returns 装饰后的 WorkspaceTreeNode
 */
function decorate(node: TreeNode, runStartedAt: number | null): WorkspaceTreeNode {
  if (node.isDir) {
    const children = (node.children ?? []).map((child) => decorate(child, runStartedAt));
    return {
      name: node.name,
      relPath: node.relPath,
      absPath: node.absPath,
      isDir: true,
      mtime: node.mtime,
      children,
    };
  }
  const ext = extnameOf(node.absPath);
  const isFresh =
    runStartedAt != null && typeof node.mtime === 'number' && node.mtime >= runStartedAt;
  return {
    name: node.name,
    relPath: node.relPath,
    absPath: node.absPath,
    isDir: false,
    size: node.size,
    mtime: node.mtime,
    ext,
    mimeType: getMimeTypeForExt(ext),
    contentType: classifyFileExt(ext),
    isFresh,
  };
}

/**
 * 加载指定工作区的文件树
 * @param workspace - 工作区根路径
 * @param opts - 可选配置（深度、节点数上限、是否包含隐藏文件、运行开始时间）
 * @returns 文件树结果，workspace 为空或请求失败时返回 null
 */
export async function loadWorkspaceTree(
  workspace: string,
  opts: LoadWorkspaceTreeOptions = {},
): Promise<LoadWorkspaceTreeResult | null> {
  if (!workspace) return null;
  const result = await listTree(workspace, {
    maxDepth: opts.maxDepth,
    maxNodes: opts.maxNodes,
    includeHidden: opts.includeHidden,
  });
  if (!result.ok || !result.root) {
    return null;
  }
  const runStartedAt = opts.runStartedAt ?? null;
  const root = decorate(result.root, runStartedAt);
  root.name = basenameOf(workspace) || root.name;
  return { root, truncated: !!result.truncated };
}

/**
 * 在文件树中按相对路径查找节点
 * @param root - 文件树根节点
 * @param relPath - 目标相对路径
 * @returns 匹配的节点，未找到返回 null
 */
export function findNode(root: WorkspaceTreeNode, relPath: string): WorkspaceTreeNode | null {
  if (!root) return null;
  if (root.relPath === relPath) return root;
  if (!root.children) return null;
  for (const child of root.children) {
    const hit = findNode(child, relPath);
    if (hit) return hit;
  }
  return null;
}

/**
 * 收集文件树的初始展开键集合（深度 <= initialDepth 的目录）
 * @param root - 文件树根节点
 * @param initialDepth - 初始展开深度（默认 1）
 * @returns 需要初始展开的 relPath 集合
 */
export function collectInitialExpanded(
  root: WorkspaceTreeNode | null,
  initialDepth = 1,
): Set<string> {
  const out = new Set<string>();
  if (!root) return out;
  const walk = (node: WorkspaceTreeNode, depth: number): void => {
    if (!node.isDir) return;
    if (depth <= initialDepth) {
      out.add(node.relPath);
    }
    for (const child of node.children ?? []) {
      walk(child, depth + 1);
    }
  };
  walk(root, 0);
  return out;
}
