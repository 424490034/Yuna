/** 会话总览环境分区：只读展示工作区、线程标识与当前模型。 */
import type { TFunction } from '../../../i18n';

/** 环境分区入参 */
export interface SessionOverviewEnvironmentSectionProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 当前线程 id */
	readonly threadId: string | null;
	/** 工作区根目录 */
	readonly workspaceRoot: string | null;
	/** 当前模型展示名 */
	readonly modelLabel: string | null;
	/** 紧凑侧栏或完整抽屉变体 */
	readonly variant?: 'compact' | 'full';
}

/** 环境分区：仅渲染真实存在的字段，全部缺失时显示空态。 */
export function SessionOverviewEnvironmentSection({
	t,
	threadId,
	workspaceRoot,
	modelLabel,
	variant = 'compact',
}: SessionOverviewEnvironmentSectionProps) {
	/** 可用字段行（label 文案 key + 原始值） */
	const rows: { readonly key: string; readonly label: string; readonly value: string }[] = [];
	if (workspaceRoot) {
		rows.push({ key: 'workspace', label: t('agent.sessionOverview.environment.workspace'), value: workspaceRoot });
	}
	if (threadId) {
		rows.push({ key: 'thread', label: t('agent.sessionOverview.environment.thread'), value: threadId });
	}
	if (modelLabel) {
		rows.push({ key: 'model', label: t('agent.sessionOverview.environment.model'), value: modelLabel });
	}
	if (rows.length === 0) {
		return <div className="ref-session-overview-empty">{t('agent.sessionOverview.environment.empty')}</div>;
	}
	return (
		<div className={`ref-session-overview-environment is-${variant}`}>
			{rows.map((row) => (
				<div key={row.key} className="ref-session-overview-field">
					<span className="ref-session-overview-label">{row.label}</span>
					<span className="ref-session-overview-value" title={row.value}>
						{row.value}
					</span>
				</div>
			))}
		</div>
	);
}
