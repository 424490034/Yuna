// info 真实模型调用 span presenter — 展示模型 + token 用量
import { Color } from '../../../../../../styles/Color';
import type { SpanPresenter, SpanDetailRow } from './types';
import {
  hasModelAttribute,
  modelRow,
  defaultTabs,
  getTokenDetail,
} from './spanHelpers';

/** 真实模型调用 — 展示模型 + token 用量 */
export const modelPresenter: SpanPresenter = {
  match: (node) => hasModelAttribute(node),
  build: (node, t) => {
    // info 每个 span 只展示自身的 token 用量（per-request debug）
    const usage = node.usage;
    const rows: SpanDetailRow[] = [];
    const model = modelRow(node, t);
    if (model) rows.push(model);
    if (usage) {
      const cachedTokens = getTokenDetail(
        usage,
        'prompt_tokens_details',
        'cached_tokens',
      );
      const reasoningTokens = getTokenDetail(
        usage,
        'completion_tokens_details',
        'reasoning_tokens',
      );
      rows.push({
        label: t('trace.tokenUsage'),
        content: (
          <div>
            {/* info ↑ prompt_tokens — 红色（输入消耗） */}
            <span
              style={{ color: Color.CloseIcon }}
            >{`↑${usage.prompt_tokens}`}</span>
            {/* info 分隔符 — 次要文字色 */}
            <span style={{ margin: '0 4px', color: Color.TextSecondary }}>
              /
            </span>
            {/* info ↓ completion_tokens — 绿色（成功输出） */}
            <span
              style={{ color: Color.Success }}
            >{`↓${usage.completion_tokens}`}</span>
            {cachedTokens ? (
              <span style={{ marginLeft: 8, color: Color.TextSecondary }}>
                {`${t('trace.cachedTokens')} ${cachedTokens}`}
              </span>
            ) : null}
            {reasoningTokens ? (
              <span style={{ marginLeft: 8, color: Color.TextSecondary }}>
                {`${t('trace.reasoningTokens')} ${reasoningTokens}`}
              </span>
            ) : null}
            {/* info Σ total_tokens — 总量汇总 */}
            <span
              style={{ marginLeft: 8, color: Color.TextSecondary }}
            >{`Σ ${usage.total_tokens}`}</span>
          </div>
        ),
      });
    }
    return { rows, tabs: defaultTabs(node, t) };
  },
};
