/**
 * SettingsAgentSubagentExecutionCard — 子代理执行设置卡（worker 线程 / prewalk 实现即交接）。
 *
 * 设置写入 AgentCustomization.subagentWorker / prewalkImplementation，
 * 经 agent 域落盘后由 worker 宿主与 prewalk 门控即时读取；缺省关闭保持原进程内路径。
 */
import { useCallback, useMemo } from 'react';
import { useI18n } from '../../i18n';
import type { AgentCustomization } from '../../types/agentSettingsTypes';
import {
	normalizePrewalkImplementationSettings,
	normalizeSubagentWorkerSettings,
} from '../../utils/agentRuntimeSettings';
import { VoidSelect } from '../common/VoidSelect';
import { SettingsAgentWorkerStatsSection } from './SettingsAgentWorkerStatsSection';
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

/** 空闲回收档位（毫秒） */
const IDLE_OPTIONS = [5000, 10000, 30000, 60000, 120000, 300000, 600000];

/** 子代理执行设置卡 */
export function SettingsAgentSubagentExecutionCard({ value, onChange }: Props) {
	const { t } = useI18n();

	/** 当前 worker 设置（非法值回落缺省） */
	const worker = useMemo(
		() => normalizeSubagentWorkerSettings(value.subagentWorker),
		[value.subagentWorker],
	);
	/** 当前 prewalk 设置（非法值回落缺省） */
	const prewalk = useMemo(
		() => normalizePrewalkImplementationSettings(value.prewalkImplementation),
		[value.prewalkImplementation],
	);

	/** 写回 worker 设置 */
	const patchWorker = useCallback(
		(next: Partial<typeof worker>) => {
			onChange({
				...value,
				subagentWorker: normalizeSubagentWorkerSettings({ ...worker, ...next }),
			});
		},
		[value, worker, onChange],
	);

	/** 写回 prewalk 设置 */
	const patchPrewalk = useCallback(
		(next: Partial<typeof prewalk>) => {
			onChange({
				...value,
				prewalkImplementation: normalizePrewalkImplementationSettings({ ...prewalk, ...next }),
			});
		},
		[value, prewalk, onChange],
	);

	/** 空闲回收选项 */
	const idleOptions = useMemo(
		() =>
			IDLE_OPTIONS.map((ms) => ({
				value: String(ms),
				label: ms >= 60000 ? `${ms / 60000} min` : `${ms / 1000} s`,
			})),
		[],
	);

	/** 最大 worker 数选项（0=自动；1-4 为显式上限） */
	const workerOptions = useMemo(
		() => [
			{ value: '0', label: t('agentSettings.subagentWorkerMaxAuto') },
			...[1, 2, 3, 4].map((count) => ({ value: String(count), label: String(count) })),
		],
		[t],
	);

	return (
		<Card data-testid="settings-agent-subagent-execution-card">
			<HeadRow>
				<div>
					<Title>{t('agentSettings.subagentExecutionTitle')}</Title>
					<Desc>{t('agentSettings.subagentExecutionDesc')}</Desc>
				</div>
			</HeadRow>

			<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
				<div>
					<div className="ref-settings-agent-card-title">{t('agentSettings.subagentWorkerTitle')}</div>
					<p className="ref-settings-agent-card-desc">{t('agentSettings.subagentWorkerDesc')}</p>
				</div>
				<button
					type="button"
					className={`ref-settings-toggle ${worker.enabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={worker.enabled}
					aria-label={t('agentSettings.subagentWorkerToggle')}
					onClick={() => patchWorker({ enabled: !worker.enabled })}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</div>
			{worker.enabled ? (
				<>
					<FieldCol>
						<FieldLabel>{t('agentSettings.subagentWorkerMaxLabel')}</FieldLabel>
						<VoidSelect
							ariaLabel={t('agentSettings.subagentWorkerMaxLabel')}
							value={String(worker.maxWorkers ?? 0)}
							onChange={(next) => patchWorker({ maxWorkers: Number(next) })}
							options={workerOptions}
						/>
						<Hint>{t('agentSettings.subagentWorkerMaxHint')}</Hint>
					</FieldCol>
					<FieldCol>
						<FieldLabel>{t('agentSettings.subagentWorkerIdleLabel')}</FieldLabel>
						<VoidSelect
							ariaLabel={t('agentSettings.subagentWorkerIdleLabel')}
							value={String(worker.idleTimeoutMs ?? 60000)}
							onChange={(next) => patchWorker({ idleTimeoutMs: Number(next) })}
							options={idleOptions}
						/>
						<Hint>{t('agentSettings.subagentWorkerIdleHint')}</Hint>
					</FieldCol>
				</>
			) : null}

			<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
				<div>
					<div className="ref-settings-agent-card-title">{t('agentSettings.prewalkHandoffTitle')}</div>
					<p className="ref-settings-agent-card-desc">{t('agentSettings.prewalkHandoffDesc')}</p>
				</div>
				<button
					type="button"
					className={`ref-settings-toggle ${prewalk.enabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={prewalk.enabled}
					aria-label={t('agentSettings.prewalkHandoffToggle')}
					onClick={() => patchPrewalk({ enabled: !prewalk.enabled })}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</div>

			<SettingsAgentWorkerStatsSection />
		</Card>
	);
}
