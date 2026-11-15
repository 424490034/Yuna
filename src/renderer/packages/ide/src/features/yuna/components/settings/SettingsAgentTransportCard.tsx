/**
 * SettingsAgentTransportCard — 智能体传输设置卡（Responses WebSocket / Anthropic message-threads）。
 *
 * 设置写入 AgentCustomization 对应域，经 agent 域落盘后由主进程传输层读取；
 * 缺省关闭时保持既有 HTTP+SSE 链路与请求体不变。
 */
import { useCallback, useMemo } from 'react';
import { useI18n } from '../../i18n';
import type { AgentCustomization } from '../../types/agentSettingsTypes';
import {
	normalizeAnthropicMessageThreadsSettings,
	normalizeResponsesWebSocketSettings,
} from '../../utils/agentRuntimeSettings';
import { VoidSelect } from '../common/VoidSelect';
import {
	Card,
	Desc,
	FieldCol,
	FieldLabel,
	HeadRow,
	Hint,
	Title,
} from './SettingsAgentRuntimeCards.styles';

type Props = {
	/** 当前智能体设置（已合并缺省值） */
	value: AgentCustomization;
	/** 设置变更回调 */
	onChange: (next: AgentCustomization) => void;
};

/** 空闲超时档位（毫秒） */
const IDLE_TIMEOUT_OPTIONS = [5000, 15000, 30000, 60000, 120000, 300000];

/** 最大重连档位 */
const RECONNECT_OPTIONS = [0, 1, 2, 3, 4, 5];

/** 智能体传输设置卡 */
export function SettingsAgentTransportCard({ value, onChange }: Props) {
	const { t } = useI18n();

	/** 当前 WebSocket 传输设置（非法值回落缺省） */
	const webSocket = useMemo(
		() => normalizeResponsesWebSocketSettings(value.responsesWebSocket),
		[value.responsesWebSocket],
	);
	/** 当前 message-threads 设置（非法值回落缺省） */
	const threads = useMemo(
		() => normalizeAnthropicMessageThreadsSettings(value.anthropicMessageThreads),
		[value.anthropicMessageThreads],
	);

	/** 写回 WebSocket 设置 */
	const patchWebSocket = useCallback(
		(next: Partial<typeof webSocket>) => {
			onChange({
				...value,
				responsesWebSocket: normalizeResponsesWebSocketSettings({ ...webSocket, ...next }),
			});
		},
		[value, webSocket, onChange],
	);

	/** 写回 message-threads 设置 */
	const patchThreads = useCallback(
		(next: Partial<typeof threads>) => {
			onChange({
				...value,
				anthropicMessageThreads: normalizeAnthropicMessageThreadsSettings({ ...threads, ...next }),
			});
		},
		[value, threads, onChange],
	);

	/** 空闲超时选项 */
	const idleOptions = useMemo(
		() =>
			IDLE_TIMEOUT_OPTIONS.map((ms) => ({
				value: String(ms),
				label: ms >= 60000 ? `${ms / 60000} min` : `${ms / 1000} s`,
			})),
		[],
	);

	/** 最大重连选项 */
	const reconnectOptions = useMemo(
		() => RECONNECT_OPTIONS.map((count) => ({ value: String(count), label: String(count) })),
		[],
	);

	return (
		<Card data-testid="settings-agent-transport-card">
			<HeadRow>
				<div>
					<Title>{t('agentSettings.transportTitle')}</Title>
					<Desc>{t('agentSettings.transportDesc')}</Desc>
				</div>
			</HeadRow>

			<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
				<div>
					<div className="ref-settings-agent-card-title">{t('agentSettings.responsesWebSocketTitle')}</div>
					<p className="ref-settings-agent-card-desc">{t('agentSettings.responsesWebSocketDesc')}</p>
				</div>
				<button
					type="button"
					className={`ref-settings-toggle ${webSocket.enabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={webSocket.enabled}
					aria-label={t('agentSettings.responsesWebSocketToggle')}
					onClick={() => patchWebSocket({ enabled: !webSocket.enabled })}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</div>
			{webSocket.enabled ? (
				<>
					<FieldCol>
						<FieldLabel>{t('agentSettings.responsesWebSocketIdleLabel')}</FieldLabel>
						<VoidSelect
							ariaLabel={t('agentSettings.responsesWebSocketIdleLabel')}
							value={String(webSocket.idleTimeoutMs ?? 30000)}
							onChange={(next) => patchWebSocket({ idleTimeoutMs: Number(next) })}
							options={idleOptions}
						/>
						<Hint>{t('agentSettings.responsesWebSocketIdleHint')}</Hint>
					</FieldCol>
					<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
						<div>
							<div className="ref-settings-agent-card-title">{t('agentSettings.responsesWebSocketFallbackTitle')}</div>
							<p className="ref-settings-agent-card-desc">{t('agentSettings.responsesWebSocketFallbackDesc')}</p>
						</div>
						<button
							type="button"
							className={`ref-settings-toggle ${webSocket.fallbackEnabled ? 'is-on' : ''}`}
							role="switch"
							aria-checked={webSocket.fallbackEnabled}
							aria-label={t('agentSettings.responsesWebSocketFallbackToggle')}
							onClick={() => patchWebSocket({ fallbackEnabled: !webSocket.fallbackEnabled })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
					<FieldCol>
						<FieldLabel>{t('agentSettings.responsesWebSocketReconnectLabel')}</FieldLabel>
						<VoidSelect
							ariaLabel={t('agentSettings.responsesWebSocketReconnectLabel')}
							value={String(webSocket.maxReconnect ?? 2)}
							onChange={(next) => patchWebSocket({ maxReconnect: Number(next) })}
							options={reconnectOptions}
						/>
						<Hint>{t('agentSettings.responsesWebSocketReconnectHint')}</Hint>
					</FieldCol>
				</>
			) : null}

			<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
				<div>
					<div className="ref-settings-agent-card-title">{t('agentSettings.anthropicThreadsTitle')}</div>
					<p className="ref-settings-agent-card-desc">{t('agentSettings.anthropicThreadsDesc')}</p>
				</div>
				<button
					type="button"
					className={`ref-settings-toggle ${threads.enabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={threads.enabled}
					aria-label={t('agentSettings.anthropicThreadsToggle')}
					onClick={() => patchThreads({ enabled: !threads.enabled })}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</div>
			{threads.enabled ? (
				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.anthropicThreadsRebuildTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.anthropicThreadsRebuildDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${threads.rebuildOnInvalid ? 'is-on' : ''}`}
						role="switch"
						aria-checked={threads.rebuildOnInvalid}
						aria-label={t('agentSettings.anthropicThreadsRebuildToggle')}
						onClick={() => patchThreads({ rebuildOnInvalid: !threads.rebuildOnInvalid })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			) : null}
		</Card>
	);
}
