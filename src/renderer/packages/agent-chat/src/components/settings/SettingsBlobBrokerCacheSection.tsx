/** SettingsBlobBrokerCacheSection — 图像外链托管的缓存容量与 TTL 字段。 */
import { useI18n } from '../../i18n';
import type { AgentBlobBrokerSettings } from '../../types/agentSettingsTypes';

/** 缓存容量缺省值（256MB） */
const DEFAULT_CAPACITY_BYTES = 256 * 1024 * 1024;

/** 缓存 TTL 缺省值（小时） */
const DEFAULT_TTL_HOURS = 168;

type Props = {
	/** 当前外链设置 */
	broker: AgentBlobBrokerSettings;
	/** 局部写回 */
	onChange: (patch: Partial<AgentBlobBrokerSettings>) => void;
};

/** 缓存配置区 */
export function SettingsBlobBrokerCacheSection({ broker, onChange }: Props) {
	const { t } = useI18n();
	const capacityMb = Math.round(
		(broker.cacheCapacityBytes ?? DEFAULT_CAPACITY_BYTES) / (1024 * 1024),
	);
	const ttlHours = broker.ttlHours ?? DEFAULT_TTL_HOURS;

	return (
		<>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('agentSettings.blobBrokerCapacityLabel')}</span>
				<input
					type="number"
					min={0}
					className="ref-settings-agent-number"
					value={capacityMb}
					aria-label={t('agentSettings.blobBrokerCapacityLabel')}
					onChange={(event) => {
						const mb = Number(event.target.value);
						onChange({
							cacheCapacityBytes:
								Number.isFinite(mb) && mb >= 0
									? Math.floor(mb * 1024 * 1024)
									: DEFAULT_CAPACITY_BYTES,
						});
					}}
				/>
				<span className="ref-settings-field-hint">{t('agentSettings.blobBrokerCapacityHint')}</span>
			</label>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('agentSettings.blobBrokerTtlLabel')}</span>
				<input
					type="number"
					min={0}
					className="ref-settings-agent-number"
					value={ttlHours}
					aria-label={t('agentSettings.blobBrokerTtlLabel')}
					onChange={(event) => {
						const hours = Number(event.target.value);
						onChange({
							ttlHours:
								Number.isFinite(hours) && hours >= 0
									? Math.floor(hours)
									: DEFAULT_TTL_HOURS,
						});
					}}
				/>
				<span className="ref-settings-field-hint">{t('agentSettings.blobBrokerTtlHint')}</span>
			</label>
		</>
	);
}
