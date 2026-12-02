/**
 * PluginUpgradePreviewModal — 插件升级 dry-run 预览弹窗
 *
 * 展示预览接口返回的安装域与版本变更行；确认识别后才触发真实升级。
 */
import { useCallback, useMemo } from 'react';

import type { PluginInstallScope } from '../../types/pluginMarketplaceTypes';
import { useI18n } from '../../i18n';
import { SettingsOverlayModal } from './SettingsOverlayShells';

/** 版本变更类型（与主进程判定同形） */
export type PluginUpgradeChange = 'upgrade' | 'reinstall' | 'downgrade' | null;

/** 单行升级预览 */
export interface PluginUpgradePreviewRow {
	/** 安装域 */
	scope: PluginInstallScope;
	/** 当前版本（未知为 null） */
	from: string | null;
	/** 目录版本（未知为 null） */
	to: string | null;
	/** 版本变更类型 */
	change: PluginUpgradeChange;
}

/** 预览弹窗属性 */
export interface PluginUpgradePreviewModalProps {
	/** 是否打开 */
	open: boolean;
	/** 插件名（标题回显） */
	pluginName: string;
	/** 预览行 */
	rows: PluginUpgradePreviewRow[];
	/** 升级请求进行中 */
	busy: boolean;
	/** 确认升级 */
	onConfirm: () => void;
	/** 取消 */
	onCancel: () => void;
}

/** 版本展示（未知回落本地化文案） */
function formatVersion(version: string | null, unknownLabel: string): string {
	return version && version.trim() ? version : unknownLabel;
}

/** 升级预览弹窗 */
export function PluginUpgradePreviewModal({
	open,
	pluginName,
	rows,
	busy,
	onConfirm,
	onCancel,
}: PluginUpgradePreviewModalProps) {
	const { t } = useI18n();
	// info 变更类型本地化标签
	const changeLabel = useMemo(
		() => ({
			upgrade: t('settings.plugins.upgradeChange.upgrade'),
			downgrade: t('settings.plugins.upgradeChange.downgrade'),
			reinstall: t('settings.plugins.upgradeChange.reinstall'),
			unknown: t('settings.plugins.upgradeChange.unknown'),
		}),
		[t]
	);

	/** 取消关闭：升级请求进行中禁止 Esc/遮罩中途关闭 */
	const handleCancel = useCallback(() => {
		if (!busy) {
			onCancel();
		}
	}, [busy, onCancel]);

	return (
		<SettingsOverlayModal
			open={open}
			title={`${t('settings.plugins.upgradePreviewTitle')} — ${pluginName}`}
			okText={t('settings.plugins.upgradeConfirm')}
			cancelText={t('common.cancel')}
			confirmLoading={busy}
			keyboard={!busy}
			maskClosable={!busy}
			closable={!busy}
			zIndex={12000}
			onOk={onConfirm}
			onClose={handleCancel}
		>
			<p className="ref-settings-agent-card-desc">{t('settings.plugins.upgradePreviewDesc')}</p>
			{rows.length === 0 ? (
				<p className="ref-settings-proxy-hint">{t('settings.plugins.upgradePreviewEmpty')}</p>
			) : (
				<div className="ref-settings-plugins-badge-row">
					{rows.map((row) => (
						<span key={`${row.scope}:${row.from ?? ''}:${row.to ?? ''}`} className="ref-settings-plugins-badge">
							{`${t(`settings.plugins.scopeShort.${row.scope}`)} · ${formatVersion(
								row.from,
								t('settings.plugins.upgradeVersionUnknown')
							)} → ${formatVersion(row.to, t('settings.plugins.upgradeVersionUnknown'))} · ${
								row.change ? changeLabel[row.change] : changeLabel.unknown
							}`}
						</span>
					))}
				</div>
			)}
		</SettingsOverlayModal>
	);
}
