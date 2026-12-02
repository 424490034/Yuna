/**
 * 决定行：决策标记 + 理由 + 命中规则 + 审计（折叠）
 */
import React, { useCallback, useMemo, useState } from 'react';
import type { DecisionRowDto } from '../../../../../../../shared/ide/superagent/dto';

/** 决定类型 → 中文标签 */
const KIND_LABEL: Record<DecisionRowDto['kind'], string> = {
	accept: '接单',
	ignore: '忽略',
	stop: '停止',
	unavailable: '未判定',
};

/** 决定行 Props */
export interface DecisionLineProps {
	/** 决定数据 */
	decision: DecisionRowDto;
	/** 重新评估（仅 unavailable 提供） */
	onRequeue?: (threadKey: string) => void;
	/** 忽略（仅可忽略时提供） */
	onDismiss?: (decisionId: string) => void;
}

/**
 * 决定行组件。
 */
export const DecisionLine: React.FC<DecisionLineProps> = ({ decision, onRequeue, onDismiss }) => {
	/** 审计区是否展开 */
	const [auditOpen, setAuditOpen] = useState(false);

	/** 命中的规则名列表 */
	const matchedRules = useMemo(
		() => decision.rules.filter((rule) => rule.matched).map((rule) => rule.name),
		[decision.rules],
	);

	/** 切换审计区 */
	const toggleAudit = useCallback(() => {
		setAuditOpen((prev) => !prev);
	}, []);

	/** 重新评估 */
	const handleRequeue = useCallback(() => {
		onRequeue?.(decision.threadKey);
	}, [onRequeue, decision.threadKey]);

	/** 忽略 */
	const handleDismiss = useCallback(() => {
		onDismiss?.(decision.id);
	}, [onDismiss, decision.id]);

	/** 是否有审计内容 */
	const hasAudit = Boolean(decision.audit?.direction || decision.audit?.evidence || decision.rules.length > 0);

	return (
		<div className={decision.kind === 'unavailable' ? 'harness-decisionline is-unavailable' : 'harness-decisionline'}>
			<div className="harness-decisionline-main">
				<span className={`harness-decisionkind is-${decision.kind}`}>{KIND_LABEL[decision.kind]}</span>
				<span className="harness-decisionline-reason">{decision.reason}</span>
				<span className="harness-decisionline-time">{decision.at}</span>
			</div>
			{matchedRules.length > 0 ? (
				<div className="harness-decisionline-rules">
					<span className="harness-muted">命中规则</span>
					{matchedRules.map((name) => (
						<span key={name} className="harness-chip">
							{name}
						</span>
					))}
				</div>
			) : null}
			<div className="harness-decisionline-actions">
				{decision.kind === 'unavailable' && onRequeue ? (
					<button type="button" className="harness-textbtn" onClick={handleRequeue}>
						重新评估
					</button>
				) : null}
				{decision.dismissible && onDismiss ? (
					<button type="button" className="harness-textbtn" onClick={handleDismiss}>
						忽略
					</button>
				) : null}
				{hasAudit ? (
					<button type="button" className="harness-textbtn" onClick={toggleAudit}>
						{auditOpen ? '收起审计' : '审计'}
					</button>
				) : null}
			</div>
			{auditOpen && hasAudit ? (
				<div className="harness-decisionline-audit">
					{decision.audit?.direction ? (
						<div>
							<span className="harness-muted">方向</span> {decision.audit.direction}
						</div>
					) : null}
					{decision.audit?.evidence ? (
						<div>
							<span className="harness-muted">证据</span> {decision.audit.evidence}
						</div>
					) : null}
					{decision.rules.length > 0 ? (
						<ul className="harness-rulelist">
							{decision.rules.map((rule) => (
								<li key={rule.id} className={rule.matched ? 'is-matched' : undefined}>
									{rule.name}
									<span className="harness-muted">{rule.matched ? '命中' : '未命中'}</span>
								</li>
							))}
						</ul>
					) : null}
				</div>
			) : null}
		</div>
	);
};

