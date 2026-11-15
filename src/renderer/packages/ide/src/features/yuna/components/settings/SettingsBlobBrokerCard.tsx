/**
 * SettingsBlobBrokerCard — 图像外链托管设置卡（开关、上传器优先级与分区）。
 *
 * 设置写入 AgentCustomization.blobBroker（agent.blobBroker 设置域）；
 * 具体字段拆到 Provider / SelfHosted / Cache / Stats 四个子组件，
 * 全部复用 yuna 共享设置类，统计 RPC 不返回任何令牌。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import type {
	AgentBlobBrokerSettings,
	AgentBlobBrokerUploaderId,
	AgentCustomization,
} from '../../types/agentSettingsTypes';
import { SettingsBlobBrokerProviderSection } from './SettingsBlobBrokerProviderSection';
import { SettingsBlobBrokerSelfHostedSection } from './SettingsBlobBrokerSelfHostedSection';
import { SettingsBlobBrokerCacheSection } from './SettingsBlobBrokerCacheSection';
import { SettingsBlobBrokerStatsSection } from './SettingsBlobBrokerStatsSection';

type Props = {
	/** 当前智能体设置（已合并缺省值） */
	value: AgentCustomization;
	/** 设置变更回调 */
	onChange: (next: AgentCustomization) => void;
};

/** 上传器缺省优先级（匿名公共图床需显式加入，默认不启用） */
const DEFAULT_PRIORITY: AgentBlobBrokerUploaderId[] = ['provider-files', 'self-hosted'];

/** 缓存容量缺省值（256MB） */
const DEFAULT_CAPACITY_BYTES = 256 * 1024 * 1024;

/** 缓存 TTL 缺省值（小时） */
const DEFAULT_TTL_HOURS = 168;

/** 允许的上传器标识（anonymous 可显式配置，但不在缺省优先级内） */
const ALLOWED_UPLOADERS = new Set<AgentBlobBrokerUploaderId>([
	'provider-files',
	'self-hosted',
	'anonymous',
]);

/** 优先级文本归一（逗号分隔；非法项剔除；空值回落缺省） */
function parsePriority(raw: string): AgentBlobBrokerUploaderId[] {
	const parsed = raw
		.split(',')
		.map((item) => item.trim())
		.filter((item): item is AgentBlobBrokerUploaderId =>
			ALLOWED_UPLOADERS.has(item as AgentBlobBrokerUploaderId),
		);
	const unique = [...new Set(parsed)];
	return unique.length > 0 ? unique : [...DEFAULT_PRIORITY];
}

/** 宽松解析输入中的优先级：存在非法 token 时返回 null（保持输入过程不被打断） */
function tryParsePriority(raw: string): AgentBlobBrokerUploaderId[] | null {
	const tokens = raw
		.split(',')
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
	if (tokens.length === 0) {
		return null;
	}
	if (tokens.some((item) => !ALLOWED_UPLOADERS.has(item as AgentBlobBrokerUploaderId))) {
		return null;
	}
	return [...new Set(tokens)] as AgentBlobBrokerUploaderId[];
}

/** 图像外链托管设置卡 */
export function SettingsBlobBrokerCard({ value, onChange }: Props) {
	const { t } = useI18n();

	/** 当前设置（非法形状回落关闭 + 缺省值） */
	const broker = useMemo<AgentBlobBrokerSettings>(
		() => ({
			enabled: value.blobBroker?.enabled === true,
			priority:
				Array.isArray(value.blobBroker?.priority) && value.blobBroker.priority.length > 0
					? parsePriority(value.blobBroker.priority.join(','))
					: [...DEFAULT_PRIORITY],
			providerFiles: {
				openai: value.blobBroker?.providerFiles?.openai !== false,
				anthropic: value.blobBroker?.providerFiles?.anthropic !== false,
			},
			selfHosted: {
				endpoint: value.blobBroker?.selfHosted?.endpoint ?? '',
				token: value.blobBroker?.selfHosted?.token ?? '',
				fieldName: value.blobBroker?.selfHosted?.fieldName || 'file',
			},
			cacheCapacityBytes:
				typeof value.blobBroker?.cacheCapacityBytes === 'number'
					? value.blobBroker.cacheCapacityBytes
					: DEFAULT_CAPACITY_BYTES,
			ttlHours:
				typeof value.blobBroker?.ttlHours === 'number'
					? value.blobBroker.ttlHours
					: DEFAULT_TTL_HOURS,
		}),
		[value.blobBroker],
	);

	/** 优先级展示文本（保留用户输入过程，提交时才归一） */
	const priorityValue = (broker.priority ?? DEFAULT_PRIORITY).join(',');
	const [priorityText, setPriorityText] = useState(priorityValue);

	// 设置值被外部/校验归一后同步展示文本
	useEffect(() => {
		setPriorityText(priorityValue);
	}, [priorityValue]);

	/** 局部写回 */
	const patch = useCallback(
		(next: Partial<AgentBlobBrokerSettings>) => {
			onChange({ ...value, blobBroker: { ...broker, ...next } });
		},
		[value, broker, onChange],
	);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-blob-broker-card">
			<div className="ref-settings-agent-card-row">
				<div>
					<div className="ref-settings-agent-card-title">{t('agentSettings.blobBrokerTitle')}</div>
					<p className="ref-settings-agent-card-desc">{t('agentSettings.blobBrokerDesc')}</p>
				</div>
				<button
					type="button"
					className={`ref-settings-toggle ${broker.enabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={broker.enabled}
					aria-label={t('agentSettings.blobBrokerToggleLabel')}
					onClick={() => patch({ enabled: broker.enabled !== true })}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</div>

			{broker.enabled ? (
				<>
					<label className="ref-settings-field">
						<span>{t('agentSettings.blobBrokerPriorityLabel')}</span>
						<input
							type="text"
							spellCheck={false}
							value={priorityText}
							aria-label={t('agentSettings.blobBrokerPriorityLabel')}
							onChange={(event) => {
								const raw = event.target.value;
								setPriorityText(raw);
								const parsed = tryParsePriority(raw);
								if (parsed) {
									patch({ priority: parsed });
								}
							}}
							onBlur={() => setPriorityText(parsePriority(priorityText).join(','))}
						/>
						<span className="ref-settings-field-hint">{t('agentSettings.blobBrokerPriorityHint')}</span>
					</label>
					<SettingsBlobBrokerProviderSection broker={broker} onChange={patch} />
					<SettingsBlobBrokerSelfHostedSection broker={broker} onChange={patch} />
					<SettingsBlobBrokerCacheSection broker={broker} onChange={patch} />
					<SettingsBlobBrokerStatsSection />
				</>
			) : null}
		</div>
	);
}
