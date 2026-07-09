// info Trace 节点类型 — SpanEntity 扩展，加入子节点列表和进度条计算字段
import type { SpanEntity } from '../../../../../../../main/utils/aiRuntime/observability';

// info Trace 树节点 — 在 SpanEntity 基础上扩展 children / start / percent
export interface TraceNode extends SpanEntity {
  // info 子节点列表
  children: TraceNode[];
  // info 进度条起点（百分比，相对根 span 起始时间）
  start: number;
  // info 进度条长度（百分比，相对根 span 总时长）
  percent: number;
}
