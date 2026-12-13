/** AsyncJobWidgetList — 后台任务小组件渲染（terminal/text/stat/meter，缺失降级文本）。 */

import { lazy, Suspense, useMemo } from 'react';
import type { AsyncJobWidgetInput } from '../../types/asyncJobTypes';
import { resolveAsyncJobWidgetViews } from '../../utils/asyncJobWidgetViews';

/** 只读终端按需加载：避免非终端场景引入 xterm */
const AsyncJobOutputTerminal = lazy(() =>
  import('./AsyncJobOutputTerminal').then((m) => ({ default: m.AsyncJobOutputTerminal })),
);

/** 组件参数 */
interface Props {
  /** 主进程快照派生的小组件输入 */
  inputs: readonly AsyncJobWidgetInput[];
  /** 只读终端是否实时跟随（追加输出时自动滚到底部） */
  follow?: boolean;
}

/** 后台任务小组件列表 */
export function AsyncJobWidgetList({ inputs, follow = true }: Props) {
  /** 解析后的组件视图 */
  const views = useMemo(() => resolveAsyncJobWidgetViews(inputs), [inputs]);
  if (views.length === 0) {
    return null;
  }
  return (
    <div className="ref-async-job-widgets">
      {views.map((view) => (
        <div key={view.key} className="ref-async-job-widget" data-kind={view.kind}>
          {view.label ? <span className="ref-async-job-widget-label">{view.label}</span> : null}
          {view.kind === 'terminal' ? (
            <Suspense fallback={<div className="ref-async-job-widget-terminal" aria-hidden />}>
              <AsyncJobOutputTerminal
                text={view.text}
                ariaLabel={view.label || undefined}
                follow={follow}
              />
            </Suspense>
          ) : null}
          {view.kind === 'text' ? (
            <pre className="ref-async-job-widget-text">{view.text}</pre>
          ) : null}
          {view.kind === 'stat' ? (
            <span className="ref-async-job-widget-value">
              {view.value}
              {view.unit ? ` ${view.unit}` : ''}
            </span>
          ) : null}
          {view.kind === 'meter' ? (
            <progress
              className="ref-async-job-widget-meter"
              value={view.value ?? 0}
              max={view.max ?? 1}
            />
          ) : null}
          {view.kind === 'fallback' ? (
            <span className="ref-async-job-widget-fallback">{view.text}</span>
          ) : null}
        </div>
      ))}
    </div>
  );
}
