// info Span presenter 共享类型定义
// info 对齐 cherry-studio spanPresenters.tsx 中的类型部分
import type { ReactNode } from 'react';
import type { TraceNode } from '../../types/traceNode';

/** Translate 函数类型 — yuan-platform 用中文硬编码，无需 i18n */
export type Translate = (key: string) => string;

/** 简单的中文翻译表 — 替代 react-i18next */
export const ZH_TEXT: Record<string, string> = {
  'trace.name': '名称',
  'trace.tag': '标签',
  'trace.startTime': '开始时间',
  'trace.endTime': '结束时间',
  'trace.spendTime': '耗时',
  'trace.spanDetail': 'Span 详情',
  'trace.backList': '返回列表',
  'trace.requestMethod': '请求方法',
  'trace.requestUrl': '请求 URL',
  'trace.responseStatus': '响应状态',
  'trace.requestHeaders': '请求头',
  'trace.responseHeaders': '响应头',
  'trace.serverName': '服务名',
  'trace.serverType': '服务类型',
  'trace.serverDescription': '服务描述',
  'trace.agent': '智能体',
  'trace.operation': '操作',
  'trace.toolCalls': '工具调用数',
  'trace.status': '状态',
  'trace.model': '模型',
  'trace.tokenUsage': 'Token 用量',
  'trace.cachedTokens': '缓存 Tokens:',
  'trace.reasoningTokens': '推理 Tokens:',
  'trace.inputs': '输入',
  'trace.outputs': '输出',
  'message.tools.raw': '原始数据',
};

/** 默认翻译函数 — 直接从 ZH_TEXT 字典查询，找不到时返回 key 本身 */
export const translate: Translate = (key: string) => ZH_TEXT[key] ?? key;

/** 一行详情：标签 + 值（字符串或富文本） */
export interface SpanDetailRow {
  // info 标签
  label: string;
  // info 简单文本值
  value?: string;
  // info 富文本内容（与 value 二选一）
  content?: ReactNode;
}

/** 一个 tab 的定义 */
export interface SpanTab {
  // info tab 唯一标识
  value: string;
  // info tab 显示文本
  label: string;
  // info tab 数据载荷（SpanDetail 负责格式化）
  data: unknown;
}

/** Span 详情视图 — 行 + tab 集合 */
export interface SpanView {
  // info 顶部信息行
  rows: SpanDetailRow[];
  // info 下方 tab 列表
  tabs: SpanTab[];
}

/** Span presenter 接口 — 负责判断匹配并构建视图 */
export interface SpanPresenter {
  // info 判断该 span 是否匹配此 presenter
  match: (node: TraceNode) => boolean;
  // info 构建视图
  build: (node: TraceNode, t: Translate) => SpanView;
}
