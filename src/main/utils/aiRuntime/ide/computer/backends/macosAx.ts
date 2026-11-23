// info macOS 控件树编排：快照、查询、ref 子节点与属性的真实读取
// info 引用跨窗口或失效时明确报错，不把旧 ref 当作有效元素

import {
  clamp,
  registerNode,
  renderAxTree,
  toDesktopNode,
  type RawAxNode,
} from '../axNode';
import type { AxRefRecord, AxRefRegistry } from '../axRefs';
import type { CommandRunner } from '../commandRunner';
import { DesktopError } from '../errors';
import { AX_MAX_DEPTH, AX_MAX_NODES } from '../scripts/ax';
import type { DesktopAxNode, DesktopAxSnapshot } from '../types';
import type { AxQueryRequest, AxRefRequest, AxSnapshotRequest } from './types';
import { readMacAx, type MacAxTarget } from './macosAxScript';

export { parseMacAxNodes, readMacAx } from './macosAxScript';
export type { MacAxReadOptions, MacAxTarget } from './macosAxScript';

/** 查询扫描节点上限 */
const MAC_AX_SCAN_MAX = 2000;

/** 查询返回节点上限 */
const MAC_AX_QUERY_MAX = 200;

/** 控件树读取上下文 */
export interface MacAxContext {
  /** 命令执行器 */
  runner: CommandRunner;
  /** 元素引用登记表 */
  refs: AxRefRegistry;
  /** 根据窗口 id 解析真实进程与标题 */
  resolveTarget: (windowId: string) => Promise<MacAxTarget>;
}

/** 读取完整快照并登记 ref */
export async function macAxSnapshot(
  context: MacAxContext,
  request: AxSnapshotRequest,
): Promise<DesktopAxSnapshot> {
  const target = await context.resolveTarget(request.windowId);
  const maxDepth = clamp(request.maxDepth, AX_MAX_DEPTH, 1, AX_MAX_DEPTH);
  const maxNodes = clamp(request.maxNodes, AX_MAX_NODES, 1, MAC_AX_SCAN_MAX);
  context.refs.beginSnapshot(request.windowId);
  const read = await readMacAx(context.runner, { ...target, maxDepth, maxNodes });
  const nodes = read.nodes.map((node) =>
    registerNode(node, request.windowId, context.refs),
  );
  const rendered = renderAxTree(nodes);
  return {
    windowId: request.windowId,
    windowTitle: read.windowTitle,
    nodes,
    text: rendered.text,
    truncated: read.truncated || nodes.length >= maxNodes || rendered.truncated,
  };
}

/** 按条件查询控件节点 */
export async function macAxQuery(
  context: MacAxContext,
  request: AxQueryRequest,
): Promise<DesktopAxSnapshot> {
  const target = await context.resolveTarget(request.windowId);
  const limit = clamp(request.limit, 20, 1, MAC_AX_QUERY_MAX);
  context.refs.beginSnapshot(request.windowId);
  const read = await readMacAx(context.runner, {
    ...target,
    maxDepth: AX_MAX_DEPTH,
    maxNodes: MAC_AX_SCAN_MAX,
  });
  const role = request.role?.toLowerCase();
  const name = request.name?.toLowerCase();
  const value = request.value?.toLowerCase();
  const matched = read.nodes.filter((node) => {
    if (role && node.role.toLowerCase() !== role) {
      return false;
    }
    if (name && !node.name.toLowerCase().includes(name)) {
      return false;
    }
    if (value && !(node.value ?? '').toLowerCase().includes(value)) {
      return false;
    }
    if (request.automationId && node.automationId !== request.automationId) {
      return false;
    }
    return true;
  });
  const nodes = matched
    .slice(0, limit)
    .map((node) => registerNode(node, request.windowId, context.refs));
  const rendered = renderAxTree(nodes);
  return {
    windowId: request.windowId,
    windowTitle: read.windowTitle,
    nodes,
    text: rendered.text,
    truncated: matched.length > limit || rendered.truncated,
  };
}

/** 路径比较 */
function samePath(left: number[], right: number[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

/** 是否为子节点路径 */
function isChildPath(parent: number[], child: number[]): boolean {
  return (
    child.length === parent.length + 1 &&
    parent.every((item, index) => item === child[index])
  );
}

/** 按 ref 读取最新控件树 */
async function readForRef(
  context: MacAxContext,
  request: AxRefRequest,
): Promise<{ record: AxRefRecord; nodes: RawAxNode[] }> {
  const record = context.refs.resolve(request.ref, request.windowId);
  const target = await context.resolveTarget(record.windowId);
  const read = await readMacAx(context.runner, {
    ...target,
    maxDepth: AX_MAX_DEPTH,
    maxNodes: MAC_AX_SCAN_MAX,
  });
  return { record, nodes: read.nodes };
}

/** 引用失效时清理并报错 */
function expireRef(context: MacAxContext, ref: string): never {
  context.refs.remove(ref);
  throw new DesktopError(
    'AX_REF_EXPIRED',
    '元素引用已失效：远端未返回节点',
    '请重新执行 ax_snapshot 或 ax_query 获取新的 ref。',
  );
}

/** 按 ref 读取单个节点 */
export async function macAxNode(
  context: MacAxContext,
  request: AxRefRequest,
): Promise<DesktopAxNode> {
  const { record, nodes } = await readForRef(context, request);
  const raw = nodes.find((node) => samePath(node.path, record.path));
  if (!raw) {
    expireRef(context, request.ref);
  }
  return toDesktopNode(raw, record.windowId, request.ref);
}

/** 按 ref 读取子节点 */
export async function macAxChildren(
  context: MacAxContext,
  request: AxRefRequest,
): Promise<DesktopAxNode[]> {
  const { record, nodes } = await readForRef(context, request);
  const children = nodes.filter((node) => isChildPath(record.path, node.path));
  return children.map((node) => registerNode(node, record.windowId, context.refs));
}

/** 按 ref 读取属性列表 */
export async function macAxAttributes(
  context: MacAxContext,
  request: AxRefRequest,
): Promise<Array<[string, string]>> {
  const { record, nodes } = await readForRef(context, request);
  const raw = nodes.find((node) => samePath(node.path, record.path));
  if (!raw) {
    expireRef(context, request.ref);
  }
  const target = raw as RawAxNode;
  return [
    ['role', target.role],
    ['name', target.name],
    ['value', target.value ?? ''],
    ['position', `${target.bounds.x},${target.bounds.y}`],
    ['size', `${target.bounds.width}x${target.bounds.height}`],
    ['enabled', target.enabled ? 'true' : 'false'],
  ];
}
