// info MCP 工具调用 span presenter — 展示服务身份 + 工具参数
// info 对齐 cherry-studio spanPresenters.tsx 中的 mcpPresenter
import type { SpanPresenter, SpanDetailRow } from './types';
import { attrsOf, str, parseMcpCall, getSpanInputs, getSpanOutputs, rawData } from './spanHelpers';

/** MCP 工具调用 — 展示服务身份 + 工具参数 */
export const mcpPresenter: SpanPresenter = {
  match: (node) => attrsOf(node).tags === 'MCP',
  build: (node, t) => {
    const a = attrsOf(node);
    const call = parseMcpCall(a.inputs);
    const rows: SpanDetailRow[] = [
      { label: t('trace.serverName'), value: str(call?.server?.name) },
      { label: t('trace.serverType'), value: str(call?.server?.type) },
      { label: t('trace.serverDescription'), value: str(call?.server?.description) },
    ].filter((row) => row.value);
    return {
      rows,
      tabs: [
        { value: 'inputs', label: t('trace.inputs'), data: call ? call.args : getSpanInputs(node) },
        { value: 'outputs', label: t('trace.outputs'), data: getSpanOutputs(node) },
        { value: 'raw', label: t('message.tools.raw'), data: rawData(node) },
      ],
    };
  },
};
