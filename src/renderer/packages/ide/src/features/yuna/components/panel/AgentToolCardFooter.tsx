import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import { buildToolCardFooter, type ToolFooterInput } from '../../utils/toolCardFooter';

/** 工具卡执行结果 footer：仅在存在退出码/耗时/超时字段时渲染 */
export function AgentToolCardFooter({ exitCode, durationMs, timedOut }: ToolFooterInput) {
	const { t } = useI18n();
	// info footer 展示计划：字段缺失即不产出对应条目，无任何字段时整体不渲染
	const plan = useMemo(
		() => buildToolCardFooter({ exitCode, durationMs, timedOut }, t),
		[exitCode, durationMs, timedOut, t],
	);
	if (!plan) {
		return null;
	}
	return (
		<div className={`ref-tool-card-footer ref-tool-card-footer--${plan.tone}`}>
			{plan.statusLabel ? (
				<span className="ref-tool-card-footer-status">{plan.statusLabel}</span>
			) : null}
			{plan.durationLabel ? (
				<span className="ref-tool-card-footer-item">{plan.durationLabel}</span>
			) : null}
			{plan.exitCodeLabel ? (
				<span className="ref-tool-card-footer-item">{plan.exitCodeLabel}</span>
			) : null}
			{plan.timedOutLabel ? (
				<span className="ref-tool-card-footer-status ref-tool-card-footer-status--timeout">
					{plan.timedOutLabel}
				</span>
			) : null}
		</div>
	);
}
