/**
 * SettingsPhase7WebkitInstallCard — 七期 WebKit 安装、更新与回滚卡片。
 *
 * 通过七期运行时 RPC 从本地来源目录执行安装/更新/回滚，并展示结果与错误。
 */

import { useCallback, useMemo, useState } from 'react';
import type { Phase7CapabilitySettings } from '../../../../../../../../../shared/ide/capabilityPhase7Settings';
import { usePhase7Runtime } from '../../../../../../../../src/hooks/usePhase7Runtime';
import {
	WebkitInstallField,
	WebkitInstallToggle,
} from './SettingsPhase7WebkitInstallFields';

/** 卡片属性 */
interface SettingsPhase7WebkitInstallCardProps {
	/** 七期能力设置 */
	settings: Phase7CapabilitySettings;
}

/** 渲染 WebKit 安装与更新卡片 */
export function SettingsPhase7WebkitInstallCard({ settings }: SettingsPhase7WebkitInstallCardProps) {
	/** 安装目录输入 */
	const [installDir, setInstallDir] = useState('');
	/** 来源目录输入 */
	const [sourceDir, setSourceDir] = useState('');
	/** 期望版本输入 */
	const [expectedVersion, setExpectedVersion] = useState('');
	/** 是否强制安装 */
	const [force, setForce] = useState(false);
	/** 是否允许降级（初始值取自设置） */
	const [allowDowngrade, setAllowDowngrade] = useState(settings.webkit.allowDowngrade);
	/** 是否刚刚完成一次操作 */
	const [succeeded, setSucceeded] = useState(false);
	/** 最近一次成功操作返回的数据 */
	const [lastResult, setLastResult] = useState<Record<string, unknown> | null>(null);
	/** 七期 WebKit 运行时状态 */
	const { data, error, loading, run } = usePhase7Runtime<Record<string, unknown>>({
		domain: 'webkit',
		action: 'status',
		auto: true,
	});

	/** 去除首尾空白后的安装目录 */
	const trimmedInstallDir = useMemo(() => installDir.trim(), [installDir]);
	/** 去除首尾空白后的来源目录 */
	const trimmedSourceDir = useMemo(() => sourceDir.trim(), [sourceDir]);
	/** 去除首尾空白后的期望版本 */
	const trimmedExpectedVersion = useMemo(() => expectedVersion.trim(), [expectedVersion]);
	/** 安装按钮是否禁用 */
	const installDisabled =
		loading || trimmedInstallDir.length === 0 || trimmedSourceDir.length === 0;
	/** 更新按钮是否禁用 */
	const updateDisabled =
		loading || trimmedInstallDir.length === 0 || trimmedSourceDir.length === 0;
	/** 回滚按钮是否禁用 */
	const rollbackDisabled =
		loading || trimmedInstallDir.length === 0 || trimmedSourceDir.length === 0;
	/** 刷新按钮是否禁用 */
	const refreshDisabled = loading;

	/** 执行一次操作并记录结果 */
	const runAction = useCallback(
		async (action: 'install' | 'update' | 'rollback' | 'status', payload: Record<string, unknown>) => {
			setSucceeded(false);
			setLastResult(null);
			/** 归一化操作结果 */
			const result = await run(action, payload);
			if (!result.ok) {
				return;
			}
			setLastResult(result.data);
			setSucceeded(true);
		},
		[run],
	);

	/** 安装 WebKit */
	const handleInstall = useCallback(() => {
		if (installDisabled) {
			return;
		}
		void runAction('install', {
			installDir: trimmedInstallDir,
			sourceDir: trimmedSourceDir,
			...(trimmedExpectedVersion ? { expectedVersion: trimmedExpectedVersion } : {}),
			force,
		});
	}, [installDisabled, runAction, trimmedInstallDir, trimmedSourceDir, trimmedExpectedVersion, force]);

	/** 更新 WebKit */
	const handleUpdate = useCallback(() => {
		if (updateDisabled) {
			return;
		}
		void runAction('update', {
			installDir: trimmedInstallDir,
			sourceDir: trimmedSourceDir,
			...(trimmedExpectedVersion ? { expectedVersion: trimmedExpectedVersion } : {}),
			force,
			allowDowngrade,
		});
	}, [
		updateDisabled,
		runAction,
		trimmedInstallDir,
		trimmedSourceDir,
		trimmedExpectedVersion,
		force,
		allowDowngrade,
	]);

	/** 回滚 WebKit */
	const handleRollback = useCallback(() => {
		if (rollbackDisabled) {
			return;
		}
		void runAction('rollback', {
			installDir: trimmedInstallDir,
			sourceDir: trimmedSourceDir,
		});
	}, [rollbackDisabled, runAction, trimmedInstallDir, trimmedSourceDir]);

	/** 刷新 WebKit 状态 */
	const handleRefresh = useCallback(() => {
		if (refreshDisabled) {
			return;
		}
		void runAction('status', trimmedInstallDir ? { installDir: trimmedInstallDir } : {});
	}, [refreshDisabled, runAction, trimmedInstallDir]);

	/** 结果 JSON 文本 */
	const resultJson = useMemo(() => {
		/** 优先展示最近一次操作结果，其次展示自动状态结果 */
		const source = lastResult ?? data;
		return source ? JSON.stringify(source, null, 2) : '';
	}, [data, lastResult]);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-phase7-webkit-install-card">
			<div className="ref-settings-agent-card-title">WebKit 安装与更新</div>
			<p className="ref-settings-agent-card-desc">
				从本地来源目录安装、更新或回滚 WebKit/ABKit；所有路径必须是绝对路径。
			</p>

			<WebkitInstallField
				id="phase7-webkit-install-dir"
				label="安装目录"
				value={installDir}
				onChange={setInstallDir}
			/>
			<WebkitInstallField
				id="phase7-webkit-source-dir"
				label="来源目录"
				value={sourceDir}
				onChange={setSourceDir}
			/>
			<WebkitInstallField
				id="phase7-webkit-expected-version"
				label="期望版本（可选）"
				value={expectedVersion}
				onChange={setExpectedVersion}
			/>

			<WebkitInstallToggle label="强制安装" checked={force} onChange={setForce} />
			<WebkitInstallToggle
				label="允许降级"
				checked={allowDowngrade}
				onChange={setAllowDowngrade}
			/>

			{settings.webkit.installPolicy === 'manual' ? (
				<p className="ref-settings-field-hint">
					当前安装策略为手动，点击操作即表示显式确认。
				</p>
			) : null}

			<div className="ref-settings-field-row">
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={installDisabled}
					onClick={handleInstall}
				>
					安装
				</button>
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={updateDisabled}
					onClick={handleUpdate}
				>
					更新
				</button>
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={rollbackDisabled}
					onClick={handleRollback}
				>
					回滚
				</button>
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={refreshDisabled}
					onClick={handleRefresh}
				>
					刷新状态
				</button>
			</div>

			{loading ? (
				<p className="ref-settings-field-hint" role="status">
					执行中...
				</p>
			) : null}
			{succeeded && !loading ? (
				<div className="ref-settings-plugins-inline-notice" role="status">
					操作完成
				</div>
			) : null}
			{error ? (
				<div className="ref-settings-plugins-inline-error" role="alert">
					{`操作失败：${error.error}`}
				</div>
			) : null}

			{resultJson ? <pre className="ref-agent-structured-value">{resultJson}</pre> : null}
		</div>
	);
}
