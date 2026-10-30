import { YunaScopedPortal } from '../../utils/YunaScopedPortal';
import { useI18n } from '../../i18n/I18nContext';

/** 首包预警决策载荷（与主进程 agent_first_chunk_gate 事件同构） */
export type FirstChunkGatePayload = {
	gateId: string;
	/** 首包预警时限（毫秒；已到点触发本弹窗） */
	warnMs: number;
	/** 首包终止时限（毫秒；继续等待后剩余时间内仍未出包则自动中止） */
	terminateMs: number;
	/** true=恢复态门（重启后无活 waiter，可两段式续跑） */
	interrupted?: boolean;
	/** 存在=降级灰态（快照损坏/上下文缺失，禁用操作按钮并提示原因） */
	interruptedReason?: string;
};

type Props = {
	open: boolean;
	payload: FirstChunkGatePayload | null;
	onContinue: () => void;
	onStop: () => void;
	title: string;
	body: string;
	continueLabel: string;
	stopLabel: string;
};

/**
 * 首包预警决策弹窗：模型服务 warnMs 未返回任何数据时询问用户
 * 「继续等待」（剩余 terminateMs 内到包则正常继续）或「立即终止」（结束本轮）
 */
export function AgentFirstChunkGateDialog({
	open,
	payload,
	onContinue,
	onStop,
	title,
	body,
	continueLabel,
	stopLabel,
}: Props) {
	const { t } = useI18n();
	// info 降级灰态（快照损坏/上下文缺失）：禁用全部操作按钮并展示原因提示
	const degraded = !!payload?.interruptedReason;

	if (!open || !payload) {
		return null;
	}

	// info 时限换算秒展示（文案由调用方拼好模板，这里透出数值便于本地化）
	const warnSeconds = Math.max(1, Math.round(payload.warnMs / 1000));
	const terminateMinutes = Math.max(1, Math.round(payload.terminateMs / 60000));

	return (
		<YunaScopedPortal>
			<div
				className="ref-tool-approval-overlay"
				role="dialog"
				aria-modal="true"
				aria-labelledby="ref-first-chunk-gate-title"
			>
				<div className="ref-tool-approval-backdrop" onClick={onStop} aria-hidden />
				<div className="ref-tool-approval-card ref-mistake-limit-card">
					<h2 id="ref-first-chunk-gate-title" className="ref-tool-approval-title">
						{title}
					</h2>
					<p className="ref-mistake-limit-body">
						{body
							.replace('{warnSeconds}', String(warnSeconds))
							.replace('{terminateMinutes}', String(terminateMinutes))}
					</p>
					{degraded ? (
						<p className="ref-mistake-limit-notice">
							{t('agent.gateInterrupted', { reason: payload.interruptedReason ?? '' })}
						</p>
					) : payload.interrupted ? (
						// info 恢复态来源标注：重启前挂起的门可续跑，标注来源防误认为新门
						<p className="ref-mistake-limit-notice">{t('agent.gateRestored')}</p>
					) : null}
					<div className="ref-tool-approval-actions ref-mistake-limit-actions">
						<button
							type="button"
							className="ref-tool-approval-btn ref-tool-approval-btn--deny"
							disabled={degraded}
							onClick={onStop}
						>
							{stopLabel}
						</button>
						<button
							type="button"
							className="ref-tool-approval-btn ref-tool-approval-btn--allow"
							disabled={degraded}
							onClick={onContinue}
						>
							{continueLabel}
						</button>
					</div>
				</div>
			</div>
		</YunaScopedPortal>
	);
}
