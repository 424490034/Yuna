// info 控件树读取：真实调用 UI Automation，生成可读树、按条件查询并维护 ref 生命周期
// info 只读：不执行点击、输入、值写入或焦点变更；ref 失效与跨窗口误用明确报错

import {
  clamp,
  registerNode,
  renderAxTree,
  runAxScript,
  toDesktopNode,
  toHandle,
  type AxRuntime,
  type RawAxNode,
} from './axNode';
import type { AxRefRecord } from './axRefs';
import { DesktopError } from './errors';
import { parsePowerShellJson, type PowerShellRunner } from './powershell';
import {
  AX_MAX_DEPTH,
  AX_MAX_NODES,
  AX_MAX_SCAN,
  AX_PROBE_SCRIPT,
  AX_SCRIPT_TIMEOUT_MS,
  buildAxQueryScript,
  buildAxResolveScript,
  buildAxSnapshotScript,
} from './scripts/ax';
import type {
  DesktopAxNode,
  DesktopAxSnapshot,
  DesktopPermissionStatus,
} from './types';

/** 快照请求 */
export interface AxSnapshotRequest {
  windowId: string;
  maxDepth?: number;
  maxNodes?: number;
}

/** 查询请求 */
export interface AxQueryRequest {
  windowId: string;
  role?: string;
  name?: string;
  value?: string;
  automationId?: string;
  limit?: number;
}

/** 按 ref 读取请求 */
export interface AxRefRequest {
  ref: string;
  windowId?: string;
}

/** 把原始节点列表登记并转换为桌面节点 */
function mapNodes(
  rawNodes: RawAxNode[],
  windowId: string,
  runtime: AxRuntime,
): DesktopAxNode[] {
  return rawNodes.map((node) => registerNode(node, windowId, runtime.refs));
}

/** 探测控件树读取权限 */
export async function probeAxPermission(
  runner: PowerShellRunner,
): Promise<DesktopPermissionStatus> {
  try {
    const result = await runner.run(AX_PROBE_SCRIPT, AX_SCRIPT_TIMEOUT_MS);
    const parsed = parsePowerShellJson<{ ok?: boolean }>(result);
    return parsed.ok === true ? 'granted' : 'denied';
  } catch {
    return 'unavailable';
  }
}

/** 读取窗口控件树快照 */
export async function axSnapshot(
  runtime: AxRuntime,
  request: AxSnapshotRequest,
): Promise<DesktopAxSnapshot> {
  const windowId = request.windowId;
  const hwnd = toHandle(windowId);
  const maxDepth = clamp(request.maxDepth, 4, 1, AX_MAX_DEPTH);
  const maxNodes = clamp(request.maxNodes, AX_MAX_NODES, 1, 2000);
  runtime.refs.beginSnapshot(windowId);
  const parsed = await runAxScript(
    runtime,
    buildAxSnapshotScript({ hwnd, maxDepth, maxNodes }),
    AX_SCRIPT_TIMEOUT_MS,
  );
  const nodes = mapNodes(parsed.nodes ?? [], windowId, runtime);
  const rendered = renderAxTree(nodes);
  return {
    windowId,
    windowTitle: parsed.window?.name ?? '',
    nodes,
    text: rendered.text,
    truncated: nodes.length >= maxNodes || rendered.truncated,
  };
}

/** 按条件查询控件节点 */
export async function axQuery(
  runtime: AxRuntime,
  request: AxQueryRequest,
): Promise<DesktopAxSnapshot> {
  const windowId = request.windowId;
  const hwnd = toHandle(windowId);
  const limit = clamp(request.limit, 20, 1, 200);
  runtime.refs.beginSnapshot(windowId);
  const parsed = await runAxScript(
    runtime,
    buildAxQueryScript({
      hwnd,
      role: request.role ?? null,
      name: request.name ?? null,
      value: request.value ?? null,
      automationId: request.automationId ?? null,
      limit,
      maxScan: AX_MAX_SCAN,
    }),
    AX_SCRIPT_TIMEOUT_MS,
  );
  const nodes = mapNodes(parsed.nodes ?? [], windowId, runtime);
  const rendered = renderAxTree(nodes);
  return {
    windowId,
    windowTitle: parsed.window?.name ?? '',
    nodes,
    text: rendered.text,
    truncated: nodes.length >= limit || rendered.truncated,
  };
}

/** 解析 ref 记录并执行远端解析脚本 */
async function resolveRemote(
  runtime: AxRuntime,
  request: AxRefRequest,
  mode: 'node' | 'children' | 'attributes',
): Promise<{ record: AxRefRecord; parsed: Awaited<ReturnType<typeof runAxScript>> }> {
  const record = runtime.refs.resolve(request.ref, request.windowId);
  try {
    const parsed = await runAxScript(
      runtime,
      buildAxResolveScript({
        hwnd: toHandle(record.windowId),
        path: record.path,
        runtimeId: record.runtimeId,
        mode,
      }),
      AX_SCRIPT_TIMEOUT_MS,
    );
    return { record, parsed };
  } catch (error) {
    if (error instanceof DesktopError && error.code === 'AX_REF_EXPIRED') {
      runtime.refs.remove(request.ref);
    }
    throw error;
  }
}

/** 按 ref 读取单个节点 */
export async function axResolveNode(
  runtime: AxRuntime,
  request: AxRefRequest,
): Promise<DesktopAxNode> {
  const { record, parsed } = await resolveRemote(runtime, request, 'node');
  if (!parsed.node) {
    runtime.refs.remove(request.ref);
    throw new DesktopError(
      'AX_REF_EXPIRED',
      '元素引用已失效：远端未返回节点',
      '请重新执行 ax_snapshot 或 ax_query 获取新的 ref。',
    );
  }
  return toDesktopNode(parsed.node, record.windowId, request.ref);
}

/** 按 ref 读取子节点 */
export async function axChildren(
  runtime: AxRuntime,
  request: AxRefRequest,
): Promise<DesktopAxNode[]> {
  const { record, parsed } = await resolveRemote(runtime, request, 'children');
  return mapNodes(parsed.nodes ?? [], record.windowId, runtime);
}

/** 按 ref 读取属性列表 */
export async function axAttributes(
  runtime: AxRuntime,
  request: AxRefRequest,
): Promise<Array<[string, string]>> {
  const { parsed } = await resolveRemote(runtime, request, 'attributes');
  const attributes = parsed.attributes ?? [];
  return attributes
    .filter((pair) => Array.isArray(pair) && pair.length >= 2)
    .map((pair) => [String(pair[0]), String(pair[1])] as [string, string]);
}

export type { AxRuntime } from './axNode';
