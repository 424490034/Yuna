/**
 * PluginBuildApprovalCard — 安装期构建脚本确认卡。
 *
 * 仅在安装任务进入 `awaiting-build-approval` 阶段时展示：
 *   1. 列出将要执行的生命周期脚本（名称 + 命令原文）
 *   2. 提供「允许执行 / 拒绝并继续」两个明确出口
 *   3. 可选记住选择，避免同一插件每次安装重复确认
 *
 * 样式：复用 yuna 主题共享类与 --void-* 令牌，无内联样式。
 */
import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import type { PluginBuildApprovalAsk } from './usePluginInstallJob';

/** 组件入参 */
export interface PluginBuildApprovalCardProps {
	/** 待确认的放行请求 */
	ask: PluginBuildApprovalAsk;
	/** 回应回调 */
	onAnswer: (decision: 'allow' | 'deny', remember: boolean) => Promise<void>;
}

/** 构建脚本确认卡 */
export function PluginBuildApprovalCard(props: PluginBuildApprovalCardProps) {
	const { ask, onAnswer } = props;
	const { t } = useI18n();
	const [remember, setRemember] = useState(false);
	const [pending, setPending] = useState<'allow' | 'deny' | null>(null);

	/** 脚本行（名称为空时以序号占位，保证 key 稳定） */
	const rows = useMemo(
		() => ask.scripts.map((script, index) => ({ ...script, key: `${script.name}-${index}` })),
		[ask.scripts],
	);

	/** 提交选择（请求期间按钮进入 pending，防止重复点击） */
	const answer = useCallback(
		async (decision: 'allow' | 'deny') => {
			if (pending) {
				return;
			}
			setPending(decision);
			try {
				await onAnswer(decision, remember);
			} finally {
				setPending(null);
			}
		},
		[onAnswer, pending, remember],
	);

	return (
		<div className="ref-settings-agent-card ref-settings-plugins-progress-card">
			<div className="ref-settings-plugins-progress-copy">
				<strong className="ref-settings-plugins-progress-title">
					{t('settings.plugins.buildApprovalTitle')}
				</strong>
				<p className="ref-settings-agent-card-desc">{t('settings.plugins.buildApprovalDesc')}</p>
			</div>

			<div className="ref-settings-plugins-build-scripts">
				<span className="ref-settings-plugins-build-scripts-label">
					{t('settings.plugins.buildApprovalScripts')}
				</span>
				<ul className="ref-settings-plugins-build-script-list">
					{rows.map((row) => (
						<li key={row.key} className="ref-settings-plugins-build-script-row">
							<span className="ref-settings-plugins-build-script-name">{row.name}</span>
							<code className="ref-settings-plugins-build-script-command">{row.command}</code>
						</li>
					))}
				</ul>
			</div>

			<label className="ref-settings-plugins-build-remember">
				<input
					type="checkbox"
					checked={remember}
					onChange={(event) => setRemember(event.target.checked)}
					disabled={pending !== null}
				/>
				<span>{t('settings.plugins.buildApprovalRemember')}</span>
			</label>

			<div className="ref-settings-plugins-progress-actions">
				<button
					type="button"
					className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
					onClick={() => void answer('allow')}
					disabled={pending !== null}
				>
					<span>{t('settings.plugins.buildApprovalAllow')}</span>
				</button>
				<button
					type="button"
					className="ref-settings-plugins-marketplace-action-btn"
					onClick={() => void answer('deny')}
					disabled={pending !== null}
				>
					<span>{t('settings.plugins.buildApprovalDeny')}</span>
				</button>
			</div>
		</div>
	);
}
