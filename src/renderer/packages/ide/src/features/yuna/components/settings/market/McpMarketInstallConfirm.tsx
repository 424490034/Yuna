/**
 * McpMarketInstallConfirm —— MCP 市场安装确认弹窗。
 * 展示包名、完整 npm 包、命令预览与安装 scope；用户显式确认后才触发安装，
 * 取消不发起任何请求。后端当前仅支持宿主全局（用户）安装，故 scope 只读展示并附说明。
 */
import { useMemo } from 'react';
import { useI18n } from '../../../i18n';
import { formatMcpCommandPreview } from '../../../utils/mcpFormUtils';
import { SettingsOverlayModal } from '../SettingsOverlayShells';

/** 待安装目标（市场搜索结果的最小展示字段） */
export interface McpMarketInstallTarget {
	/** 包名（展示用） */
	name: string;
	/** 完整 npm 包名（安装用） */
	fullName: string;
	/** 最新版本（可选） */
	version?: string;
}

/** 确认弹窗入参 */
export interface McpMarketInstallConfirmProps {
	/** 待安装目标；null 表示弹窗关闭 */
	target: McpMarketInstallTarget | null;
	/** 安装请求进行中（确认按钮 loading、取消禁用、弹窗不可关闭） */
	installing: boolean;
	/** 显式确认安装 */
	onConfirm: () => void;
	/** 取消安装（不发起请求） */
	onCancel: () => void;
}

/** MCP 市场安装确认弹窗 */
export function McpMarketInstallConfirm({ target, installing, onConfirm, onCancel }: McpMarketInstallConfirmProps) {
	const { t } = useI18n();
	// info 命令预览：与后端实际执行一致（npx -y <fullName>）
	const commandPreview = useMemo(
		() => (target ? formatMcpCommandPreview('npx', ['-y', target.fullName]) : ''),
		[target],
	);

	return (
		<SettingsOverlayModal
			open={target !== null}
			title={t('mcp.market.installConfirm.title')}
			width={520}
			onClose={onCancel}
			onOk={onConfirm}
			okText={installing ? t('mcp.market.installing') : t('mcp.market.installConfirm.confirm')}
			cancelText={t('common.cancel')}
			confirmLoading={installing}
			okButtonProps={{ disabled: installing }}
			cancelButtonProps={{ disabled: installing }}
			closable={!installing}
			maskClosable={!installing}
			keyboard={!installing}
			rootClassName="ref-settings-mcp-install-confirm-modal"
		>
			{target ? (
				<div className="ref-mcp-market-confirm">
					<dl className="ref-mcp-market-confirm-list">
						<div className="ref-mcp-market-confirm-row">
							<dt>{t('mcp.market.installConfirm.package')}</dt>
							<dd>{target.name}</dd>
						</div>
						<div className="ref-mcp-market-confirm-row">
							<dt>{t('mcp.market.installConfirm.fullName')}</dt>
							<dd>
								<code>{target.fullName}</code>
							</dd>
						</div>
						<div className="ref-mcp-market-confirm-row">
							<dt>{t('mcp.market.installConfirm.command')}</dt>
							<dd>
								<code>{commandPreview}</code>
							</dd>
						</div>
						<div className="ref-mcp-market-confirm-row">
							<dt>{t('mcp.market.installConfirm.scope')}</dt>
							<dd>
								<span className="ref-mcp-market-confirm-scope">
									{t('mcp.market.installConfirm.scopeUser')}
								</span>
							</dd>
						</div>
					</dl>
					<p className="ref-mcp-market-confirm-note">{t('mcp.market.installConfirm.scopeNote')}</p>
				</div>
			) : null}
		</SettingsOverlayModal>
	);
}
