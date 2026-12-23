/**
 * SettingsBlobExternalizationCard — blob 附件外置设置卡（AB7）。
 * 开关 + TTL 小时输入，写入 AgentCustomization.blob 分区；缺省关闭不改变现状，
 * 主进程 blobRegistryCore.resolveBlobExternalizationConfig 按 agent.blob 域判定。
 */
import { useCallback, useMemo } from 'react';
import { useI18n } from '../../i18n';
import type { AgentBlobSettings, AgentCustomization } from '../../types/agentSettingsTypes';

type Props = {
	/** 当前智能体配置（已合并缺省） */
	value: AgentCustomization;
	/** 配置变更回调 */
	onChange: (next: AgentCustomization) => void;
};

/** 缺省 TTL（小时），与主进程 DEFAULT_BLOB_TTL_HOURS 一致 */
const DEFAULT_TTL_HOURS = 168;

/** TTL 钳制：正整数（小时），非法/非正值回落缺省 */
function clampTtlHours(raw: string): number {
	const n = Number(raw);
	if (!Number.isFinite(n) || n <= 0) {
		return DEFAULT_TTL_HOURS;
	}
	return Math.floor(n);
}

/** blob 附件外置设置卡组件 */
export function SettingsBlobExternalizationCard({ value, onChange }: Props) {
	const { t } = useI18n();

	/** 当前 blob 分区（未设置时回落关闭 + 缺省 TTL，与主进程 parseBlobDomain 同语义） */
	const blob = useMemo<AgentBlobSettings>(
		() => ({
			enabled: value.blob?.enabled === true,
			ttlHours: value.blob?.ttlHours && value.blob.ttlHours > 0 ? value.blob.ttlHours : DEFAULT_TTL_HOURS,
		}),
		[value.blob],
	);

	/** 切换外置开关 */
	const handleToggle = useCallback(() => {
		onChange({ ...value, blob: { ...blob, enabled: blob.enabled !== true } });
	}, [value, blob, onChange]);

	/** TTL 变更（非法值回缺省） */
	const handleTtl = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			onChange({ ...value, blob: { ...blob, ttlHours: clampTtlHours(e.target.value) } });
		},
		[value, blob, onChange],
	);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-blob-card">
			<div className="ref-settings-agent-card-row">
				<div>
					<div className="ref-settings-agent-card-title">{t('agentSettings.blobTitle')}</div>
					<p className="ref-settings-agent-card-desc">{t('agentSettings.blobDesc')}</p>
				</div>
				<button
					type="button"
					className={`ref-settings-toggle ${blob.enabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={blob.enabled}
					aria-label={t('agentSettings.blobToggleLabel')}
					onClick={handleToggle}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</div>
			{blob.enabled ? (
				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('agentSettings.blobTtlLabel')}</span>
					<input
						type="number"
						min={1}
						className="ref-settings-agent-number"
						aria-label={t('agentSettings.blobTtlLabel')}
						value={blob.ttlHours}
						onChange={handleTtl}
					/>
					{/* info 提示语用 field-hint 行内元素（p 不可嵌于 label，且与输入保持 6px 间距） */}
					<span className="ref-settings-field-hint" data-testid="blob-ttl-hint">
						{t('agentSettings.blobTtlDesc')}
					</span>
				</label>
			) : null}
		</div>
	);
}
