/**
 * SettingsBlobBrokerCard — 图像外链托管设置卡（开关、上传器优先级与分区）。
 *
 * 设置写入 AgentCustomization.blobBroker（agent.blobBroker 设置域）；
 * 具体字段拆到 Provider / SelfHosted / Cache / Stats 四个子组件，
 * 全部复用 yuna 共享设置类，统计 RPC 不返回任何令牌。
 */
import { useCallback, useMemo, useState } from 'react';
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
import { SettingsOverlayDrawer } from './SettingsOverlayShells';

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

	/** 优先级抽屉开关 */
	const [priorityOpen, setPriorityOpen] = useState(false);
	/** 当前优先级（已归一，缺省回落内置顺序） */
	const priority = broker.priority ?? DEFAULT_PRIORITY;

	/** 局部写回 */
	const patch = useCallback(
		(next: Partial<AgentBlobBrokerSettings>) => {
			onChange({ ...value, blobBroker: { ...broker, ...next } });
		},
		[value, broker, onChange],
	);

	/** 上移/下移优先级项（即时落盘） */
	const movePriority = useCallback(
		(from: number, to: number) => {
			if (to < 0 || to >= priority.length) {
				return;
			}
			const list = [...priority];
			const [item] = list.splice(from, 1);
			if (!item) {
				return;
			}
			list.splice(to, 0, item);
			patch({ priority: list });
		},
		[priority, patch],
	);

	/** 移除优先级项（至少保留一项） */
	const removePriority = useCallback(
		(id: AgentBlobBrokerUploaderId) => {
			const list = priority.filter((item) => item !== id);
			if (list.length === 0) {
				return;
			}
			patch({ priority: list });
		},
		[priority, patch],
	);

	/** 追加未启用的上传器到优先级末尾 */
	const addPriority = useCallback(
		(id: AgentBlobBrokerUploaderId) => {
			if (priority.includes(id)) {
				return;
			}
			patch({ priority: [...priority, id] });
		},
		[priority, patch],
	);

	/** 尚未加入优先级的上传器 */
	const remainingUploaders = useMemo(
		() => [...ALLOWED_UPLOADERS].filter((id) => !priority.includes(id)),
		[priority],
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
					onClick={() => {
						const nextEnabled = broker.enabled !== true;
						if (!nextEnabled) {
							setPriorityOpen(false);
						}
						patch({ enabled: nextEnabled });
					}}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</div>

			{broker.enabled ? (
				<>
					<div className="ref-settings-field">
						<span>{t('agentSettings.blobBrokerPriorityLabel')}</span>
						<div className="ref-settings-agent-card-row">
							<input
								type="text"
								spellCheck={false}
								value={priority.join(',')}
								aria-label={t('agentSettings.blobBrokerPriorityLabel')}
								readOnly
							/>
							<button
								type="button"
								className="ref-settings-agent-new-btn"
								onClick={() => setPriorityOpen(true)}
							>
								{t('common.edit')}
							</button>
						</div>
						<span className="ref-settings-field-hint">{t('agentSettings.blobBrokerPriorityHint')}</span>
					</div>
					<SettingsOverlayDrawer
						open={priorityOpen}
						title={`${t('agentSettings.blobBrokerPriorityLabel')} · ${t('common.edit')}`}
						width={480}
						onClose={() => setPriorityOpen(false)}
					>
						<ul className="ref-settings-agent-list">
							{priority.map((uploaderId, index) => (
								<li key={uploaderId} className="ref-settings-agent-item">
									<div className="ref-settings-agent-item-head">
										<span className="ref-settings-agent-item-name">{uploaderId}</span>
										<button
											type="button"
											className="ref-settings-agent-new-btn"
											disabled={index === 0}
											onClick={() => movePriority(index, index - 1)}
										>
											↑
										</button>
										<button
											type="button"
											className="ref-settings-agent-new-btn"
											disabled={index === priority.length - 1}
											onClick={() => movePriority(index, index + 1)}
										>
											↓
										</button>
										<button
											type="button"
											className="ref-settings-tool-perm-rule-delete"
											disabled={priority.length <= 1}
											onClick={() => removePriority(uploaderId)}
										>
											{t('common.remove')}
										</button>
									</div>
								</li>
							))}
						</ul>
						{remainingUploaders.length > 0 ? (
							<div className="ref-settings-field">
								<span>{t('common.add')}</span>
								<div className="ref-settings-agent-card-row">
									{remainingUploaders.map((uploaderId) => (
										<button
											key={uploaderId}
											type="button"
											className="ref-settings-agent-new-btn"
											onClick={() => addPriority(uploaderId)}
										>
											+ {uploaderId}
										</button>
									))}
								</div>
							</div>
						) : null}
						<div className="ref-settings-agent-head-actions">
							<button
								type="button"
								className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
								onClick={() => setPriorityOpen(false)}
							>
								{t('common.close')}
							</button>
						</div>
					</SettingsOverlayDrawer>
					<SettingsBlobBrokerProviderSection broker={broker} onChange={patch} />
					<SettingsBlobBrokerSelfHostedSection broker={broker} onChange={patch} />
					<SettingsBlobBrokerCacheSection broker={broker} onChange={patch} />
					<SettingsBlobBrokerStatsSection />
				</>
			) : null}
		</div>
	);
}
