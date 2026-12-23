/**
 * PluginUpgradePreviewModal — 插件升级 dry-run 预览弹窗
 *
 * 展示预览接口返回的安装域、版本变更与稳定原因；降级/非法版本禁用确认升级。
 */
import { useCallback, useMemo } from 'react';

import type { PluginInstallScope } from '../../types/pluginMarketplaceTypes';
import { useI18n } from '../../i18n';
import { SettingsOverlayModal } from './SettingsOverlayShells';

/** 版本变更类型（与主进程判定同形） */
export type PluginUpgradeChange = 'upgrade' | 'reinstall' | 'downgrade' | null;

/** 升级预览稳定原因（与主进程判定同形） */
export type PluginUpgradeReason =
	| 'upgrade'
	| 'reinstall'
	| 'downgrade'
	| 'invalid-version'
	| 'missing-version'
	| 'untrusted-source';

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
	/** 稳定原因（旧服务端数据缺失时按 change 推断） */
	reason?: PluginUpgradeReason | null;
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

/** 原因徽标色调 */
type ReasonTone = 'default' | 'success' | 'warn';

/** 版本展示（未知回落本地化文案） */
function formatVersion(version: string | null, unknownLabel: string): string {
	return version && version.trim() ? version : unknownLabel;
}

/**
 * 解析预览行稳定原因。
 * @param row 预览行
 * @returns 稳定原因（缺少 reason 的旧数据按 change 兼容推断）
 */
export function resolvePreviewRowReason(row: PluginUpgradePreviewRow): PluginUpgradeReason {
	if (row.reason) {
		return row.reason;
	}
	if (row.change === 'upgrade') {
		return 'upgrade';
	}
	if (row.change === 'reinstall') {
		return 'reinstall';
	}
	if (row.change === 'downgrade') {
		return 'downgrade';
	}
	return 'missing-version';
}

/**
 * 是否为阻断升级执行的原因。
 * @param reason 稳定原因
 * @returns 降级或非法版本返回 true
 */
export function isBlockedPreviewReason(reason: PluginUpgradeReason): boolean {
	return reason === 'downgrade' || reason === 'invalid-version';
}

/**
 * 映射原因对应的徽标色调。
 * @param reason 稳定原因
 * @returns 徽标色调
 */
function reasonTone(reason: PluginUpgradeReason): ReasonTone {
	if (reason === 'upgrade') {
		return 'success';
	}
	if (reason === 'reinstall') {
		return 'default';
	}
	return 'warn';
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
	// info 原因本地化标签
	const reasonLabel = useMemo(
		() => ({
			upgrade: t('settings.plugins.upgradeReason.upgrade'),
			reinstall: t('settings.plugins.upgradeReason.reinstall'),
			downgrade: t('settings.plugins.upgradeReason.downgrade'),
			'invalid-version': t('settings.plugins.upgradeReason.invalid-version'),
			'missing-version': t('settings.plugins.upgradeReason.missing-version'),
			'untrusted-source': t('settings.plugins.upgradeReason.untrusted-source'),
		}),
		[t]
	);
	// info 逐行补齐原因并判定是否存在阻断升级的行
	const resolvedRows = useMemo(
		() => rows.map((row) => ({ row, reason: resolvePreviewRowReason(row) })),
		[rows]
	);
	const blocked = useMemo(
		() => resolvedRows.some((item) => isBlockedPreviewReason(item.reason)),
		[resolvedRows]
	);
	const blockedHint = t('settings.plugins.upgradeBlockedHint');
	// info 无行或存在降级/非法版本时禁用确认升级
	const confirmDisabled = blocked || resolvedRows.length === 0;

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
			okButtonProps={{
				disabled: confirmDisabled,
				...(blocked ? { title: blockedHint } : {}),
			}}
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
				<div className="ref-settings-plugins-update-list">
					{resolvedRows.map(({ row, reason }) => {
						const tone = reasonTone(reason);
						const badgeClass =
							tone === 'default'
								? 'ref-settings-plugins-badge'
								: `ref-settings-plugins-badge ref-settings-plugins-badge--${tone}`;
						return (
							<div
								key={`${row.scope}:${row.from ?? ''}:${row.to ?? ''}:${reason}`}
								className="ref-settings-plugins-update-row"
							>
								<span className="ref-settings-plugins-update-name">
									{t(`settings.plugins.scopeShort.${row.scope}`)}
								</span>
								<span className="ref-settings-plugins-update-version">
									{`${formatVersion(row.from, t('settings.plugins.upgradeVersionUnknown'))} → ${formatVersion(
										row.to,
										t('settings.plugins.upgradeVersionUnknown')
									)}`}
								</span>
								<span className={badgeClass} title={reasonLabel[reason]}>
									{reasonLabel[reason]}
								</span>
							</div>
						);
					})}
				</div>
			)}
		</SettingsOverlayModal>
	);
}
