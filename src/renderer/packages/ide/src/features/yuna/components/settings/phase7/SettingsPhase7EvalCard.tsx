/**
 * SettingsPhase7EvalCard — 七期沙箱执行卡片。
 *
 * 通过七期运行时 RPC 驱动 Eval 会话：执行代码、重置会话、读取审批与审计。
 */

import { useCallback, useMemo, useState } from 'react';
import type { Phase7CapabilitySettings } from '../../../../../../../../../shared/ide/capabilityPhase7Settings';
import { usePhase7Runtime } from '../../../../../../../../src/hooks/usePhase7Runtime';

/** Eval 运行时响应载荷 */
interface EvalResponse {
	/** 域标识 */
	domain?: string;
	/** 执行结果 */
	result?: unknown;
	/** 运行时状态 */
	runtime?: unknown;
	/** 待审批列表 */
	pending?: unknown[];
	/** 审计列表 */
	audit?: unknown[];
	/** 会话是否已重置 */
	reset?: boolean;
	/** 未重置原因 */
	reason?: string;
}

/** 卡片属性 */
interface SettingsPhase7EvalCardProps {
	/** 七期能力设置 */
	settings: Phase7CapabilitySettings;
}

/** 七期沙箱执行卡片 */
export function SettingsPhase7EvalCard({ settings }: SettingsPhase7EvalCardProps) {
	/** 代码输入 */
	const [code, setCode] = useState('');
	/** 七期 Eval 运行时状态 */
	const { data, error, loading, run } = usePhase7Runtime<EvalResponse>({ domain: 'eval' });

	/** Eval 是否启用 */
	const enabled = settings.eval.enabled;
	/** 语言展示名 */
	const languageLabel = useMemo(
		() => (settings.eval.language === 'python' ? 'Python' : 'JavaScript'),
		[settings.eval.language],
	);

	/** 代码是否为空 */
	const codeEmpty = code.trim().length === 0;
	/** 运行按钮是否禁用 */
	const runDisabled = !enabled || loading || codeEmpty;
	/** 重置按钮是否禁用 */
	const resetDisabled = !enabled || loading;
	/** 刷新审批按钮是否禁用 */
	const approvalsDisabled = !enabled || loading;

	/** 执行代码 */
	const handleRun = useCallback(() => {
		if (runDisabled) {
			return;
		}
		void run('run', { settings: settings.eval, code });
	}, [run, runDisabled, settings, code]);

	/** 重置会话 */
	const handleReset = useCallback(() => {
		if (resetDisabled) {
			return;
		}
		void run('reset', { settings: settings.eval });
	}, [run, resetDisabled, settings]);

	/** 刷新审批 */
	const handleApprovals = useCallback(() => {
		if (approvalsDisabled) {
			return;
		}
		void run('approvals', { settings: settings.eval });
	}, [run, approvalsDisabled, settings]);

	/** 待审批数量 */
	const pendingCount = data?.pending?.length ?? 0;
	/** 审计数量 */
	const auditCount = data?.audit?.length ?? 0;
	/** 结果 JSON 文本 */
	const resultJson = useMemo(() => (data ? JSON.stringify(data, null, 2) : ''), [data]);

	/** 状态文案 */
	const statusText = useMemo(() => {
		if (loading) {
			return '执行中...';
		}
		if (error) {
			return '运行失败';
		}
		if (data) {
			return '运行成功';
		}
		return '';
	}, [data, error, loading]);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-phase7-eval-card">
			<div className="ref-settings-agent-card-title">沙箱执行</div>
			<p className="ref-settings-agent-card-desc">
				在受控 QuickJS/Python 会话中执行代码，结果通过七期运行时 RPC 返回。
			</p>

			{!enabled ? (
				<p className="ref-settings-field-hint">未启用 Eval，请先在设置中开启。</p>
			) : null}

			<div className="ref-settings-field-row">
				<span className="ref-settings-git-label">语言</span>
				<span className="ref-settings-field-hint">{languageLabel}</span>
			</div>

			<div className="ref-settings-field-row">
				<label className="ref-settings-git-label" htmlFor="phase7-eval-code">
					代码
				</label>
			</div>
			<textarea
				id="phase7-eval-code"
				className="ref-settings-search-textarea"
				aria-label="代码"
				value={code}
				onChange={(event) => setCode(event.target.value)}
			/>

			<div className="ref-settings-field-row">
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={runDisabled}
					onClick={handleRun}
				>
					{loading ? '执行中...' : '运行'}
				</button>
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={resetDisabled}
					onClick={handleReset}
				>
					重置会话
				</button>
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={approvalsDisabled}
					onClick={handleApprovals}
				>
					刷新审批
				</button>
			</div>

			{statusText ? (
				<p className="ref-settings-field-hint" role="status">
					{statusText}
				</p>
			) : null}

			<div className="ref-settings-field-row">
				<span className="ref-settings-git-label">待审批</span>
				<span className="ref-settings-field-hint">{pendingCount}</span>
			</div>
			<div className="ref-settings-field-row">
				<span className="ref-settings-git-label">审计</span>
				<span className="ref-settings-field-hint">{auditCount}</span>
			</div>

			{error ? (
				<div className="ref-settings-plugins-inline-error" role="alert">
					运行失败：{error.error}
				</div>
			) : null}

			{resultJson ? <pre className="ref-agent-structured-value">{resultJson}</pre> : null}
		</div>
	);
}
