// info Span presenter barrel — 统一对外导出入口
import type { TraceNode } from '../../types/traceNode';
import { translate } from './types';
import type { SpanPresenter } from './types';
import { httpPresenter } from './httpPresenter';
import { mcpPresenter } from './mcpPresenter';
import { turnPresenter } from './turnPresenter';
import { modelPresenter } from './modelPresenter';
import { genericPresenter } from './genericPresenter';

// info presenter 注册顺序：先特化（HTTP/MCP/Turn/Model），最后兜底 generic
const PRESENTERS: SpanPresenter[] = [
  httpPresenter,
  mcpPresenter,
  turnPresenter,
  modelPresenter,
  genericPresenter,
];

/** 入口 — 按 presenter 顺序匹配，构建 span 视图 */
export function buildSpanView(node: TraceNode, t = translate) {
  const presenter = PRESENTERS.find((p) => p.match(node)) ?? genericPresenter;
  return presenter.build(node, t);
}

// info 类型 re-export — 供 SpanDetail.tsx 等外部消费者使用
export type {
  Translate,
  SpanDetailRow,
  SpanTab,
  SpanView,
  SpanPresenter,
} from './types';
