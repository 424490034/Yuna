// info UIA 脚本入口：可用性探测与快照/查询/解析脚本构造
// info 所有操作均为只读，不触发点击、输入、值写入或焦点变更

import { POWERSHELL_PRELUDE } from './common';
import { buildAxScript } from './axHelpers';

/** UIA 读取超时（毫秒） */
export const AX_SCRIPT_TIMEOUT_MS = 20_000;

/** 控件树读取默认深度 */
export const AX_MAX_DEPTH = 6;

/** 控件节点默认上限 */
export const AX_MAX_NODES = 400;

/** 查询扫描默认上限 */
export const AX_MAX_SCAN = 4000;

/** UIA 可用性探测脚本 */
export const AX_PROBE_SCRIPT = `# yuna-ax-probe
${POWERSHELL_PRELUDE}try {
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $children = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
  [ordered]@{ ok = $true; rootName = [string]$root.Current.Name; childCount = $children.Count } | ConvertTo-Json -Compress
} catch {
  [ordered]@{ ok = $false; code = 'AX_UNAVAILABLE'; message = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;

/** 快照脚本参数 */
export interface AxSnapshotScriptSpec {
  hwnd: number;
  maxDepth: number;
  maxNodes: number;
}

/** 查询脚本参数 */
export interface AxQueryScriptSpec {
  hwnd: number;
  role: string | null;
  name: string | null;
  value: string | null;
  automationId: string | null;
  limit: number;
  maxScan: number;
}

/** 解析脚本参数 */
export interface AxResolveScriptSpec {
  hwnd: number;
  path: number[];
  runtimeId: number[];
  mode: 'node' | 'children' | 'attributes';
}

/** 构造控件树快照脚本 */
export function buildAxSnapshotScript(spec: AxSnapshotScriptSpec): string {
  return buildAxScript('yuna-ax-snapshot', { ...spec, mode: 'snapshot' });
}

/** 构造条件查询脚本 */
export function buildAxQueryScript(spec: AxQueryScriptSpec): string {
  return buildAxScript('yuna-ax-query', { ...spec, mode: 'query' });
}

/** 构造元素解析脚本 */
export function buildAxResolveScript(spec: AxResolveScriptSpec): string {
  return buildAxScript('yuna-ax-resolve', spec);
}
