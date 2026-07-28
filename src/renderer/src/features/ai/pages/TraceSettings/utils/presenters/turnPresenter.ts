// info Turn 根 span presenter — 展示 turn 边界 + 模型/操作信息
import type { SpanPresenter, SpanDetailRow } from './types';
import { attrsOf, str, modelRow, rawData } from './spanHelpers';

const SPAN_NAME_TURN = 'ai.turn';

/** Turn 根 span — 展示 turn 边界 + 模型/操作信息 */
export const turnPresenter: SpanPresenter = {
  match: (node) => node.name === SPAN_NAME_TURN,
  build: (node, t) => {
    const a = attrsOf(node);
    const rows: SpanDetailRow[] = [];
    const model = modelRow(node, t);
    if (model) rows.push(model);
    const agent = str(a['gen_ai.agent.name']);
    if (agent) rows.push({ label: t('trace.agent'), value: agent });
    const operation = str(a['gen_ai.operation.name']);
    if (operation) rows.push({ label: t('trace.operation'), value: operation });
    if (a['cs.tool_calls'] != null)
      rows.push({
        label: t('trace.toolCalls'),
        value: String(a['cs.tool_calls']),
      });
    rows.push({ label: t('trace.status'), value: String(node.status ?? '') });
    return {
      rows,
      tabs: [
        { value: 'inputs', label: t('trace.inputs'), data: a.inputs },
        { value: 'outputs', label: t('trace.outputs'), data: a.outputs },
        { value: 'raw', label: t('message.tools.raw'), data: rawData(node) },
      ],
    };
  },
};
