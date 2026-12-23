/**
 * MCP 模型自主安装设置卡片
 * 读取/编辑全自主安装开关与包名/URL/命令白名单，保存时归一白名单并回显服务端最终值
 */

import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { formatWhitelistText, parseWhitelistText } from '../../utils/mcpAutonomyUtils';
import type { McpAdminBuiltinSettings } from '../../types/mcpTypes';

/** 卡片 Props */
export interface SettingsMcpAutonomyCardProps {
	/** 渲染进程 shell；缺失时只读禁用 */
	shell: NonNullable<Window['yunaShell']> | null;
}

/** 宿主设置回包形状（字段宽松，按需归一） */
interface SettingsInvokeResult {
	ok?: boolean;
	error?: string;
	settings?: unknown;
}

/** 默认设置：关闭 + 空白名单 */
const EMPTY_SETTINGS: McpAdminBuiltinSettings = {
	enabled: false,
	whitelist: { packages: [], urls: [], commands: [] },
};

/** 归一宿主返回的设置（缺失字段回落关闭与空白名单） */
function normalizeSettings(raw: unknown): McpAdminBuiltinSettings {
	const source = (raw ?? {}) as Partial<McpAdminBuiltinSettings>;
	const whitelist = source.whitelist;
	return {
		enabled: source.enabled === true,
		whitelist: {
			packages: Array.isArray(whitelist?.packages) ? whitelist.packages.map(String) : [],
			urls: Array.isArray(whitelist?.urls) ? whitelist.urls.map(String) : [],
			commands: Array.isArray(whitelist?.commands) ? whitelist.commands.map(String) : [],
		},
	};
}

export function SettingsMcpAutonomyCard({ shell }: SettingsMcpAutonomyCardProps) {
	const { t } = useI18n();

	/** 全自主安装总开关 */
	const [enabled, setEnabled] = useState(EMPTY_SETTINGS.enabled);
	/** 包名白名单多行草稿 */
	const [packagesText, setPackagesText] = useState('');
	/** URL 白名单多行草稿 */
	const [urlsText, setUrlsText] = useState('');
	/** 命令白名单多行草稿 */
	const [commandsText, setCommandsText] = useState('');
	/** 首次读取进行中 */
	const [loading, setLoading] = useState(false);
	/** 保存请求进行中 */
	const [saving, setSaving] = useState(false);
	/** 错误提示 */
	const [error, setError] = useState<string | null>(null);
	/** 保存成功标记（用于展示确认文案） */
	const [saved, setSaved] = useState(false);

	/** 将设置应用到表单状态 */
	const applySettings = useCallback((next: McpAdminBuiltinSettings) => {
		setEnabled(next.enabled);
		setPackagesText(formatWhitelistText(next.whitelist.packages));
		setUrlsText(formatWhitelistText(next.whitelist.urls));
		setCommandsText(formatWhitelistText(next.whitelist.commands));
	}, []);

	/** 读取宿主当前设置 */
	const loadSettings = useCallback(async () => {
		if (!shell) {
			return;
		}
		setLoading(true);
		setError(null);
		try {
			const result = (await shell.invoke('mcp:getBuiltinSettings')) as SettingsInvokeResult | null;
			if (!result || result.ok === false) {
				setError(t('mcp.autonomy.loadFailed'));
				return;
			}
			applySettings(normalizeSettings(result.settings));
		} catch {
			setError(t('mcp.autonomy.loadFailed'));
		} finally {
			setLoading(false);
		}
	}, [applySettings, shell, t]);

	// info 打开面板即读取真实设置，避免使用静态占位
	useEffect(() => {
		void loadSettings();
	}, [loadSettings]);

	/** 保存设置：归一白名单后写入，成功后回读刷新状态 */
	const handleSave = useCallback(async () => {
		// info 请求进行中直接忽略重复点击
		if (!shell || loading || saving) {
			return;
		}
		setSaving(true);
		setError(null);
		setSaved(false);
		const payload: McpAdminBuiltinSettings = {
			enabled,
			whitelist: {
				packages: parseWhitelistText(packagesText),
				urls: parseWhitelistText(urlsText),
				commands: parseWhitelistText(commandsText),
			},
		};
		try {
			const result = (await shell.invoke('mcp:setBuiltinSettings', payload)) as SettingsInvokeResult | null;
			if (!result || result.ok === false) {
				setError(result?.error || t('mcp.autonomy.saveFailed'));
				return;
			}
			// info 保存成功后回读一次，展示服务端归一后的最终值
			const refreshed = (await shell.invoke('mcp:getBuiltinSettings')) as SettingsInvokeResult | null;
			applySettings(
				refreshed && refreshed.ok !== false
					? normalizeSettings(refreshed.settings)
					: normalizeSettings(result.settings ?? payload),
			);
			setSaved(true);
		} catch {
			setError(t('mcp.autonomy.saveFailed'));
		} finally {
			setSaving(false);
		}
	}, [applySettings, commandsText, enabled, loading, packagesText, saving, shell, t, urlsText]);

	/** 交互忙碌态：读取/保存期间禁用输入与按钮 */
	const busy = loading || saving;

	return (
		<div className="ref-settings-agent-card ref-settings-mcp-autonomy-card">
			<div className="ref-settings-agent-card-head">
				<h3 className="ref-settings-agent-card-title">{t('mcp.autonomy.title')}</h3>
			</div>
			<p className="ref-settings-agent-card-desc">{t('mcp.autonomy.desc')}</p>
			<p className="ref-settings-field-hint ref-settings-mcp-autonomy-risk">
				{t('mcp.autonomy.risk')}
			</p>

			<div className="ref-settings-field ref-settings-field--toggle">
				<span className="ref-settings-field-title">{t('mcp.autonomy.enabled')}</span>
				<input
					type="checkbox"
					aria-label={t('mcp.autonomy.enabled')}
					checked={enabled}
					disabled={busy || !shell}
					onChange={(event) => setEnabled(event.target.checked)}
				/>
				<span className="ref-settings-field-hint">{t('mcp.autonomy.enabledHint')}</span>
			</div>

			<label className="ref-settings-field">
				<span className="ref-settings-field-title">{t('mcp.autonomy.packages')}</span>
				<textarea
					className="ref-settings-mcp-autonomy-textarea"
					aria-label={t('mcp.autonomy.packages')}
					value={packagesText}
					disabled={busy || !shell}
					rows={3}
					placeholder={t('mcp.autonomy.packagesPlaceholder')}
					onChange={(event) => setPackagesText(event.target.value)}
				/>
				<span className="ref-settings-field-hint">{t('mcp.autonomy.packagesHint')}</span>
			</label>

			<label className="ref-settings-field">
				<span className="ref-settings-field-title">{t('mcp.autonomy.urls')}</span>
				<textarea
					className="ref-settings-mcp-autonomy-textarea"
					aria-label={t('mcp.autonomy.urls')}
					value={urlsText}
					disabled={busy || !shell}
					rows={3}
					placeholder={t('mcp.autonomy.urlsPlaceholder')}
					onChange={(event) => setUrlsText(event.target.value)}
				/>
				<span className="ref-settings-field-hint">{t('mcp.autonomy.urlsHint')}</span>
			</label>

			<label className="ref-settings-field">
				<span className="ref-settings-field-title">{t('mcp.autonomy.commands')}</span>
				<textarea
					className="ref-settings-mcp-autonomy-textarea"
					aria-label={t('mcp.autonomy.commands')}
					value={commandsText}
					disabled={busy || !shell}
					rows={2}
					placeholder={t('mcp.autonomy.commandsPlaceholder')}
					onChange={(event) => setCommandsText(event.target.value)}
				/>
				<span className="ref-settings-field-hint">{t('mcp.autonomy.commandsHint')}</span>
			</label>

			{error ? (
				<p className="ref-settings-field-hint ref-settings-field-hint--error" role="alert">
					{error}
				</p>
			) : null}

			<div className="ref-settings-mcp-autonomy-actions">
				<button
					type="button"
					className="ref-settings-mcp-autonomy-save"
					onClick={handleSave}
					disabled={busy || !shell}
					aria-busy={saving}
					title={t('mcp.autonomy.save')}
				>
					{saving ? t('mcp.autonomy.saving') : t('mcp.autonomy.save')}
				</button>
				{!error && saved ? (
					<span className="ref-settings-mcp-autonomy-saved">{t('mcp.autonomy.saved')}</span>
				) : null}
			</div>
		</div>
	);
}
