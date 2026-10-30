import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { AgentCustomization, AgentToolPermissionRule, RetryFallbackOn, ShellPermissionMode, ToolPermissionBehavior } from '../../types/agentSettingsTypes';
import { defaultAgentCustomization } from '../../types/agentSettingsTypes';
import { VoidSelect } from '../common/VoidSelect';
import type { UserModelEntry, UserLlmProvider } from '../../utils/modelCatalog';
import { providerDisplayLabel } from '../../utils/modelCatalog';
import { getShellPermissionMode, shellPermissionModeToAgentPatch } from '../../types/shellPermissionMode';
import {
	buildMaxToolRoundsOptions,
	parseMaxToolRoundsOptionValue,
	resolveMaxToolRoundsOptionValue,
	withCurrentNumericOption,
} from '../../utils/maxToolRoundsSetting';
import { SettingsGitAutofetchCard } from './SettingsGitAutofetchCard';
import { SettingsCostGateCard } from './SettingsCostGateCard';
import { SettingsBlobExternalizationCard } from './SettingsBlobExternalizationCard';
import { SettingsStableKnowledgeCard } from './SettingsStableKnowledgeCard';
import { SettingsRestrictedFoldersCard } from './SettingsRestrictedFoldersCard';
import { SettingsCompactionThresholdsCard } from './SettingsCompactionThresholdsCard';

/** 行为档位（persona 人设卡 / delegationBias 委派策略 / 自定义身份与人设 / 名字体系 / 性格微调）读取形状（主进程 agentBehaviorCore 同构） */
type AgentBehaviorState = {
	personality: string;
	delegationBias: string;
	/** 身份介绍一句话（非空前置注入） */
	customIdentity: string;
	/** 自定义人设（非空且 ≥10 字符时整体覆盖预设卡） */
	customPersona: string;
	/** 助手名字（非空时注入身份段） */
	agentName: string;
	/** 用户称呼（非空时注入身份段） */
	userNickname: string;
	/** 性格微调补充（非空时与预设卡/自定义人设拼接注入） */
	personalityNote: string;
};

/** 自定义人设生效下限（与主进程 CUSTOM_PERSONA_MIN_CHARS 一致） */
const CUSTOM_PERSONA_MIN_CHARS = 10;

/** 单轮硬超时未设置时的展示缺省（1 小时，与主进程 DEFAULT_ROUND_HARD_TIMEOUT_MS 同源语义） */
const DEFAULT_ROUND_HARD_TIMEOUT_OPTION = 3_600_000;

function newToolPermRuleId(): string {
	return globalThis.crypto?.randomUUID?.() ?? `tpr-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function IconTrash({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M3 6h18M8 6V4h8v2M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M10 11v6M14 11v6" strokeLinecap="round" />
		</svg>
	);
}

function removeToolPermissionRuleAt(list: AgentToolPermissionRule[], index: number): AgentToolPermissionRule[] {
	const target = list[index];
	if (!target) return list;
	if (target.id) {
		return list.filter((r) => r.id !== target.id);
	}
	return list.filter((_, i) => i !== index);
}

type Props = {
	value: AgentCustomization;
	onChange: (next: AgentCustomization) => void;
	/** yunaShell（行为档位 RPC 读写；mock/缺失时行为档位卡不渲染） */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 是否已打开工作区（自动抓取卡据此置灰） */
	workspaceOpen: boolean;
	/** 模型条目（模型回退选择数据源） */
	modelEntries?: UserModelEntry[];
	/** 模型提供商（回退模型选项展示） */
	modelProviders?: UserLlmProvider[];
};

export function SettingsAgentBehaviorPanel({ value, onChange, shell, workspaceOpen, modelEntries = [], modelProviders = [] }: Props) {
	const { t } = useI18n();
	const v = { ...defaultAgentCustomization(), ...value };

	const patch = (p: Partial<AgentCustomization>) => {
		onChange({ ...v, ...p });
	};

	// info 行为档位状态（persona/delegationBias；主进程磁盘快照为唯一数据源）
	const [behavior, setBehavior] = useState<AgentBehaviorState | null>(null);
	const [behaviorSaving, setBehaviorSaving] = useState(false);

	/** 行为档位归一化读取（缺失字段回落安全默认） */
	const readBehaviorState = (raw: AgentBehaviorState): AgentBehaviorState => ({
		personality: String(raw.personality ?? 'default'),
		delegationBias: String(raw.delegationBias ?? 'gated'),
		customIdentity: String(raw.customIdentity ?? ''),
		customPersona: String(raw.customPersona ?? ''),
		agentName: String(raw.agentName ?? ''),
		userNickname: String(raw.userNickname ?? ''),
		personalityNote: String(raw.personalityNote ?? ''),
	});

	/** 拉取行为档位（RPC settings:agentBehaviorGet） */
	const loadBehavior = useCallback(async () => {
		if (!shell) {
			return;
		}
		try {
			const result = (await shell.invoke('settings:agentBehaviorGet', {})) as
				| { ok?: boolean; behavior?: AgentBehaviorState }
				| undefined;
			if (result?.ok && result.behavior) {
				setBehavior(readBehaviorState(result.behavior));
			}
		} catch {
			/* 读取失败保持 null，卡片区隐藏 */
		}
	}, [shell]);

	// info 首拉守卫：render 期间直接触发（部分调试时序下挂载 effects 不 flush；
	// info startedRef 保证仅发起一次）
	const startedRef = useRef(false);
	if (!startedRef.current) {
		startedRef.current = true;
		void loadBehavior();
	}

	useEffect(() => {
		void loadBehavior();
	}, [loadBehavior]);

	// info 兜底重试：冷启动请求门控可能吞掉首次拉取，延迟二次读取（仍为空时幂等触发）
	useEffect(() => {
		const timer = setTimeout(() => {
			if (behavior === null && shell) {
				void loadBehavior();
			}
		}, 1500);
		return () => clearTimeout(timer);
	}, [loadBehavior, behavior, shell]);

	/** 写入行为档位（单字段补丁；loading 期间禁止重复提交） */
	const patchBehavior = useCallback(
		async (patchPart: Partial<AgentBehaviorState>) => {
			if (!shell || !behavior || behaviorSaving) {
				return;
			}
			const next = { ...behavior, ...patchPart };
			setBehaviorSaving(true);
			try {
				const result = (await shell.invoke('settings:agentBehaviorSet', { behavior: next })) as
					| { ok?: boolean; behavior?: AgentBehaviorState }
					| undefined;
				if (result?.ok && result.behavior) {
					setBehavior(readBehaviorState(result.behavior));
				}
			} catch {
				/* 失败保留本地态，下次操作覆盖 */
			} finally {
				setBehaviorSaving(false);
			}
		},
		[shell, behavior, behaviorSaving],
	);

	/** persona 人设卡档位选项（default=零注入；非默认档为 openclaw 式结构化人设卡） */
	const personaOptions = useMemo(
		() => [
			{ value: 'default', label: t('agentBehavior.personaDefault') },
			{ value: 'friendly', label: t('agentBehavior.personaFriendly') },
			{ value: 'pragmatic', label: t('agentBehavior.personaPragmatic') },
			{ value: 'sweet', label: t('agentBehavior.personaSweet') },
			{ value: 'professional', label: t('agentBehavior.personaProfessional') },
			{ value: 'funny', label: t('agentBehavior.personaFunny') },
			{ value: 'cool', label: t('agentBehavior.personaCool') },
		],
		[t],
	);

	/** delegationBias 委派档位选项（gated=默认行为零注入） */
	const delegationOptions = useMemo(
		() => [
			{ value: 'gated', label: t('agentBehavior.delegationGated') },
			{ value: 'eager', label: t('agentBehavior.delegationEager') },
			{ value: 'restrained', label: t('agentBehavior.delegationRestrained') },
		],
		[t],
	);

	const toolRuleBehaviorOptions = useMemo(
		() => [
			{ value: 'allow', label: t('agentBehavior.toolRuleAllow') },
			{ value: 'deny', label: t('agentBehavior.toolRuleDeny') },
			{ value: 'ask', label: t('agentBehavior.toolRuleAsk') },
		],
		[t]
	);

	/** 单轮硬超时档位（0=不限制；缺省 1h 轮级墙钟末级兜底，超出即中止本轮） */
	const roundHardTimeoutOptions = useMemo(() => {
		const base = [
			{ value: '0', label: t('agentSettings.roundHardTimeoutUnlimited') },
			{ value: '1800000', label: t('agentSettings.roundHardTimeout30m') },
			{ value: '3600000', label: t('agentSettings.roundHardTimeout1h') },
			{ value: '7200000', label: t('agentSettings.roundHardTimeout2h') },
		];
		// info 外部配置写入的非档位值补进选项，保证显示可回选
		return withCurrentNumericOption(base, String(v.roundHardTimeoutMs ?? DEFAULT_ROUND_HARD_TIMEOUT_OPTION));
	}, [t, v.roundHardTimeoutMs]);

	/** 单轮最大工具步数档位（0=不限制；未设置=默认 50，与主进程 resolveAgentMaxStepsFromRaw 语义一致） */
	const maxToolRoundsOptions = useMemo(
		() =>
			buildMaxToolRoundsOptions({
				defaultLabel: t('agentSettings.maxToolRoundsDefault'),
				unlimitedLabel: t('agentSettings.maxToolRoundsUnlimited'),
				current: v.maxToolRounds,
			}),
		[t, v.maxToolRounds]
	);

	/** maxToolRounds 当前值映射选择器 value（0=不限制；未设置/负数/非法值回落 default） */
	const maxToolRoundsValue = useMemo(
		() => resolveMaxToolRoundsOptionValue(v.maxToolRounds),
		[v.maxToolRounds]
	);

	/** 模型回退候选选项（模型名 + 提供商展示；沿用角色模型面板范式） */
	const retryFallbackOptions = useMemo(
		() =>
			modelEntries.map((entry) => {
				const providerName = providerDisplayLabel(entry.providerId, modelProviders);
				const modelName = (entry.displayName ?? '').trim() || entry.requestName || entry.id;
				return {
					value: entry.id,
					label: providerName ? `${modelName} (${providerName})` : modelName,
				};
			}),
		[modelEntries, modelProviders]
	);

	/** 模型回退触发策略选项 */
	const retryFallbackOnOptions = useMemo(
		() => [
			{ value: 'any', label: t('agentSettings.retryFallbackOnAny') },
			{ value: 'usage-limit', label: t('agentSettings.retryFallbackOnUsageLimit') },
			{ value: 'except-usage-limit', label: t('agentSettings.retryFallbackOnExceptUsageLimit') },
		],
		[t]
	);

	return (
		<div className="ref-settings-panel ref-settings-panel--agent">
			{behavior ? (
				<div className="ref-settings-agent-card ref-settings-agent-card--behavior">
					<div className="ref-settings-agent-card-title">
						{t('agentBehavior.personaDelegationTitle')}
					</div>
					<p className="ref-settings-agent-card-desc" style={{ margin: '8px 0 12px' }}>
						{t('agentBehavior.personaDelegationDesc')}
					</p>
					{/* info 助手名字（非空时注入"你是 {agentName}"；blur 提交） */}
					<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 4, marginBottom: 4 }}>
						<span>{t('agentBehavior.agentNameLabel')}</span>
						<input
							type="text"
							value={behavior.agentName}
							maxLength={30}
							placeholder={t('agentBehavior.agentNamePlaceholder')}
							disabled={behaviorSaving}
							onChange={(e) => setBehavior({ ...behavior, agentName: e.target.value })}
							onBlur={() => void patchBehavior({ agentName: behavior.agentName.trim() })}
						/>
					</label>
					{/* info 用户称呼（非空时注入"称呼用户为 {userNickname}"；blur 提交） */}
					<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 8, marginBottom: 4 }}>
						<span>{t('agentBehavior.userNicknameLabel')}</span>
						<input
							type="text"
							value={behavior.userNickname}
							maxLength={30}
							placeholder={t('agentBehavior.userNicknamePlaceholder')}
							disabled={behaviorSaving}
							onChange={(e) => setBehavior({ ...behavior, userNickname: e.target.value })}
							onBlur={() => void patchBehavior({ userNickname: behavior.userNickname.trim() })}
						/>
					</label>
					{/* info 身份介绍（openclaw IDENTITY theme 式一句话；blur 提交） */}
					<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 8, marginBottom: 4 }}>
						<span>{t('agentBehavior.customIdentityLabel')}</span>
						<input
							type="text"
							value={behavior.customIdentity}
							maxLength={200}
							placeholder={t('agentBehavior.customIdentityPlaceholder')}
							disabled={behaviorSaving}
							onChange={(e) => setBehavior({ ...behavior, customIdentity: e.target.value })}
							onBlur={() => {
								if (behavior.customIdentity.trim() !== behavior.customIdentity) {
									setBehavior({ ...behavior, customIdentity: behavior.customIdentity.trim() });
								}
								void patchBehavior({ customIdentity: behavior.customIdentity.trim() });
							}}
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 8, marginBottom: 4 }}>
						<span>{t('agentBehavior.personaLabel')}</span>
						<VoidSelect
							ariaLabel={t('agentBehavior.personaLabel')}
							value={behavior.personality}
							disabled={behaviorSaving}
							onChange={(next) => void patchBehavior({ personality: next })}
							options={personaOptions}
						/>
					</label>
					{/* info 自定义人设（openclaw SOUL 卡式自由文本；非空且达标时整体覆盖预设卡；blur 提交） */}
					<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 8, marginBottom: 4 }}>
						<span>{t('agentBehavior.customPersonaLabel')}</span>
						<textarea
							value={behavior.customPersona}
							rows={6}
							placeholder={t('agentBehavior.customPersonaPlaceholder')}
							disabled={behaviorSaving}
							onChange={(e) => setBehavior({ ...behavior, customPersona: e.target.value })}
							onBlur={() => void patchBehavior({ customPersona: behavior.customPersona.trim() })}
						/>
						{behavior.customPersona.trim().length > 0 ? (
							<p className="ref-settings-proxy-hint ref-settings-field-footnote">
								{behavior.customPersona.trim().length >= CUSTOM_PERSONA_MIN_CHARS
									? t('agentBehavior.customPersonaHintActive')
									: t('agentBehavior.customPersonaHintTooShort')}
							</p>
						) : null}
					</label>
					{/* info 性格补充（预设卡基础上追加性格微调；blur 提交） */}
					<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 8, marginBottom: 4 }}>
						<span>{t('agentBehavior.personalityNoteLabel')}</span>
						<textarea
							value={behavior.personalityNote}
							rows={3}
							maxLength={500}
							placeholder={t('agentBehavior.personalityNotePlaceholder')}
							disabled={behaviorSaving}
							onChange={(e) => setBehavior({ ...behavior, personalityNote: e.target.value })}
							onBlur={() => void patchBehavior({ personalityNote: behavior.personalityNote.trim() })}
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 8, marginBottom: 4 }}>
						<span>{t('agentBehavior.delegationLabel')}</span>
						<VoidSelect
							ariaLabel={t('agentBehavior.delegationLabel')}
							value={behavior.delegationBias}
							disabled={behaviorSaving}
							onChange={(next) => void patchBehavior({ delegationBias: next })}
							options={delegationOptions}
						/>
					</label>
				</div>
			) : null}
			<div className="ref-settings-agent-card ref-settings-agent-card--behavior">
				<div className="ref-settings-agent-card-title">
					{t('agentBehavior.executionTitle')}
				</div>
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 12, marginBottom: 4 }}>
					<span>{t('agentBehavior.shellPermissionMode')}</span>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentBehavior.shellPermissionModeDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentBehavior.shellPermissionMode')}
						value={getShellPermissionMode(v)}
						onChange={(next) => patch(shellPermissionModeToAgentPatch(next as ShellPermissionMode))}
						options={[
							{ value: 'always', label: t('agent.commandPermission.always') },
							{ value: 'rules', label: t('agent.commandPermission.rules') },
							{ value: 'ask_every_time', label: t('agent.commandPermission.askEvery') },
						]}
					/>
				</label>
				{getShellPermissionMode(v) === 'rules' ? (
					<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
						<div>
							<div className="ref-settings-agent-card-title">{t('agent.settings.skipSafeShell')}</div>
							<p className="ref-settings-agent-card-desc">{t('agentSettings.safetySkipDesc')}</p>
						</div>
						<button
							type="button"
							className={`ref-settings-toggle ${v.skipSafeShellCommandsConfirm !== false ? 'is-on' : ''}`}
							role="switch"
							aria-checked={v.skipSafeShellCommandsConfirm !== false}
							onClick={() =>
								patch({
									skipSafeShellCommandsConfirm: v.skipSafeShellCommandsConfirm === false ? true : false,
								})
							}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				) : null}
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agent.settings.confirmWrites')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.safetyWritesDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.confirmWritesBeforeExecute === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.confirmWritesBeforeExecute === true}
						onClick={() => patch({ confirmWritesBeforeExecute: v.confirmWritesBeforeExecute !== true })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.referencesEditableTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.referencesEditableDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.referencesEditable === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.referencesEditable === true}
						onClick={() => patch({ referencesEditable: v.referencesEditable !== true })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.backgroundForkTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.backgroundForkDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.backgroundForkAgent === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.backgroundForkAgent === true}
						onClick={() => patch({ backgroundForkAgent: v.backgroundForkAgent !== true })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.ptyChannelTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.ptyChannelDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.ptyChannelEnabled !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.ptyChannelEnabled !== false}
						onClick={() => patch({ ptyChannelEnabled: v.ptyChannelEnabled === false })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.backgroundCommandTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.backgroundCommandDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.backgroundCommandEnabled !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.backgroundCommandEnabled !== false}
						onClick={() => patch({ backgroundCommandEnabled: v.backgroundCommandEnabled === false })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.serviceChannelTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.serviceChannelDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.serviceChannelEnabled === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.serviceChannelEnabled === true}
						onClick={() => patch({ serviceChannelEnabled: v.serviceChannelEnabled !== true })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 12, marginBottom: 4 }}>
					<span>{t('agentSettings.serviceRegistryLimitLabel')}</span>
					<input
						type="number"
						min={1}
						max={64}
						value={v.serviceRegistryLimit ?? 16}
						onChange={(event) => patch({ serviceRegistryLimit: Number(event.target.value) || 16 })}
					/>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentSettings.serviceRegistryLimitDesc')}
					</p>
				</label>
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.xdevToolsTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.xdevToolsDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.xdevTools !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.xdevTools !== false}
						onClick={() => patch({ xdevTools: v.xdevTools === false })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 12, marginBottom: 4 }}>
					<span>{t('agentSettings.xdevDocsLabel')}</span>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentSettings.xdevDocsDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.xdevDocsLabel')}
						value={v.xdevDocs ?? 'catalog'}
						onChange={(next) => patch({ xdevDocs: next as 'inline' | 'builtins' | 'catalog' })}
						options={[
							{ value: 'catalog', label: t('agentSettings.xdevDocsCatalog') },
							{ value: 'builtins', label: t('agentSettings.xdevDocsBuiltins') },
							{ value: 'inline', label: t('agentSettings.xdevDocsInline') },
						]}
					/>
				</label>
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 8, marginBottom: 4 }}>
					<span>{t('agentSettings.xdevInlineLabel')}</span>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentSettings.xdevInlineDesc')}
					</p>
					<input
						type="text"
						className="ref-settings-agent-number"
						style={{ width: '100%' }}
						placeholder={t('agentSettings.xdevInlinePlaceholder')}
						value={(v.xdevInlineDevices ?? []).join(', ')}
						onChange={(e) =>
							patch({
								xdevInlineDevices: e.target.value
									.split(',')
									.map((part) => part.trim())
									.filter((part) => part !== ''),
							})
						}
					/>
				</label>
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.mistakeLimitTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.mistakeLimitDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.mistakeLimitEnabled !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.mistakeLimitEnabled !== false}
						onClick={() => patch({ mistakeLimitEnabled: v.mistakeLimitEnabled === false })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12, alignItems: 'center' }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.maxMistakesLabel')}</div>
					</div>
					<input
						type="number"
						min={2}
						max={30}
						className="ref-settings-agent-number"
						value={v.maxConsecutiveMistakes ?? 5}
						onChange={(e) => {
							const n = parseInt(e.target.value, 10);
							if (!Number.isFinite(n)) return;
							patch({ maxConsecutiveMistakes: Math.min(30, Math.max(2, n)) });
						}}
					/>
				</div>
				{/* info 单轮硬超时：整轮墙钟末级兜底（缺省 1h，0=不限制）；长任务被中途掐断时可放宽或关闭 */}
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 12, marginBottom: 4 }}>
					<span>{t('agentSettings.roundHardTimeoutLabel')}</span>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentSettings.roundHardTimeoutDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.roundHardTimeoutLabel')}
						value={String(v.roundHardTimeoutMs ?? DEFAULT_ROUND_HARD_TIMEOUT_OPTION)}
						onChange={(next) => patch({ roundHardTimeoutMs: Number(next) })}
						options={roundHardTimeoutOptions}
					/>
				</label>
				{/* info 单轮最大工具步数：0=不限制（Infinity），未设置=默认 50；长任务被步数上限收口时可放宽 */}
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 12, marginBottom: 4 }}>
					<span>{t('agentSettings.maxToolRoundsLabel')}</span>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentSettings.maxToolRoundsDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.maxToolRoundsLabel')}
						value={maxToolRoundsValue}
						onChange={(next) => patch({ maxToolRounds: parseMaxToolRoundsOptionValue(next) })}
						options={maxToolRoundsOptions}
					/>
				</label>
				{/* info workpool 并发上限：keep-alive 子代理池的 worker 并发数（默认 4） */}
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 12, marginBottom: 4 }}>
					<span>{t('agentSettings.workpoolConcurrencyLabel')}</span>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentSettings.workpoolConcurrencyDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.workpoolConcurrencyLabel')}
						value={String(v.workpoolMaxConcurrency ?? 4)}
						onChange={(next) => patch({ workpoolMaxConcurrency: Number(next) })}
						options={[
							{ value: '1', label: '1' },
							{ value: '2', label: '2' },
							{ value: '3', label: '3' },
							{ value: '4', label: '4' },
							{ value: '6', label: '6' },
							{ value: '8', label: '8' },
						]}
					/>
				</label>
				{/* info provider 并发上限：同一 provider 在途请求数（0=不限；环境变量优先） */}
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 12, marginBottom: 4 }}>
					<span>{t('agentSettings.providerConcurrencyLabel')}</span>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentSettings.providerConcurrencyDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.providerConcurrencyLabel')}
						value={String(v.providerMaxConcurrency ?? 4)}
						onChange={(next) => patch({ providerMaxConcurrency: Number(next) })}
						options={[
							{ value: '0', label: t('agentSettings.providerConcurrencyUnlimited') },
							{ value: '1', label: '1' },
							{ value: '2', label: '2' },
							{ value: '3', label: '3' },
							{ value: '4', label: '4' },
							{ value: '6', label: '6' },
							{ value: '8', label: '8' },
						]}
					/>
				</label>
				{/* info 重启后台子代理复活策略：默认丢弃，resume 时按转录冷恢复（隐式模型调用） */}
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 12, marginBottom: 4 }}>
					<span>{t('agentSettings.backgroundTaskReviveLabel')}</span>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentSettings.backgroundTaskReviveDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.backgroundTaskReviveLabel')}
						value={v.backgroundTaskRevive ?? 'discard'}
						onChange={(next) => patch({ backgroundTaskRevive: next === 'resume' ? 'resume' : 'discard' })}
						options={[
							{ value: 'discard', label: t('agentSettings.backgroundTaskReviveDiscard') },
							{ value: 'resume', label: t('agentSettings.backgroundTaskReviveResume') },
						]}
					/>
				</label>
				{/* info 提示词缓存预热模式：off 关闭 / streaming 仅轮内保护 / idle 轮末转空闲续热（默认） */}
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 12, marginBottom: 4 }}>
					<span>{t('agentSettings.cacheWarmingModeLabel')}</span>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentSettings.cacheWarmingModeDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.cacheWarmingModeLabel')}
						value={v.cacheWarmingMode ?? 'idle'}
						onChange={(next) =>
							patch({
								cacheWarmingMode:
									next === 'off' || next === 'streaming' || next === 'idle' ? next : 'idle',
							})
						}
						options={[
							{ value: 'idle', label: t('agentSettings.cacheWarmingModeIdle') },
							{ value: 'streaming', label: t('agentSettings.cacheWarmingModeStreaming') },
							{ value: 'off', label: t('agentSettings.cacheWarmingModeOff') },
						]}
					/>
				</label>
				{/* info 模型回退：主模型不可用（限流/容量/服务端/用量上限）时自动切换（空=关闭） */}
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 12, marginBottom: 4 }}>
					<span>{t('agentSettings.retryFallbackLabel')}</span>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentSettings.retryFallbackDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.retryFallbackLabel')}
						value={(v.retryFallbackModel ?? '').trim()}
						onChange={(next) => patch({ retryFallbackModel: next.trim() || undefined })}
						options={[
							{ value: '', label: t('agentSettings.retryFallbackOff') },
							...retryFallbackOptions,
						]}
					/>
				</label>
				{/* info 回退触发策略：控制哪些错误触发自动切换（默认 any） */}
				<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 12, marginBottom: 4 }}>
					<span>{t('agentSettings.retryFallbackOnLabel')}</span>
					<p className="ref-settings-agent-card-desc" style={{ margin: '4px 0 8px' }}>
						{t('agentSettings.retryFallbackOnDesc')}
					</p>
					<VoidSelect
						ariaLabel={t('agentSettings.retryFallbackOnLabel')}
						value={v.retryFallbackOn ?? 'any'}
						onChange={(next) => patch({ retryFallbackOn: next as RetryFallbackOn })}
						options={retryFallbackOnOptions}
					/>
				</label>
				{/* info 压缩展示开关：分隔线与节省徽标（缺省全开，可各自关闭） */}
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agent.compactionDivider.settingDividerTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agent.compactionDivider.settingDividerDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.compactionDisplay?.showDivider !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.compactionDisplay?.showDivider !== false}
						onClick={() =>
							patch({
								compactionDisplay: {
									...(v.compactionDisplay ?? {}),
									showDivider: v.compactionDisplay?.showDivider === false,
								},
							})
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agent.compactionDivider.settingSavingsTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agent.compactionDivider.settingSavingsDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.compactionDisplay?.showSavings !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.compactionDisplay?.showSavings !== false}
						onClick={() =>
							patch({
								compactionDisplay: {
									...(v.compactionDisplay ?? {}),
									showSavings: v.compactionDisplay?.showSavings === false,
								},
							})
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				{/* info 通用自动续跑：模型提前收尾时自动续跑推进未完成工作（默认开启，3 轮） */}
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.autoContinuationTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.autoContinuationDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.autoContinuation?.enabled !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.autoContinuation?.enabled !== false}
						onClick={() =>
							patch({
								autoContinuation: {
									...v.autoContinuation,
									enabled: v.autoContinuation?.enabled === false,
								},
							})
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
				{/* info 子代理完成度探测：周期侧轮自评 0–100%，子任务面板展示进度（默认开启） */}
				<div className="ref-settings-agent-card-row" style={{ marginTop: 12 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agentSettings.subagentCompletionProbeTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentSettings.subagentCompletionProbeDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.subagentCompletionProbe !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.subagentCompletionProbe !== false}
						onClick={() =>
							patch({
								subagentCompletionProbe: v.subagentCompletionProbe === false,
							})
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card ref-settings-agent-card--behavior">
				<div className="ref-settings-agent-card-title">{t('agentBehavior.toolRulesTitle')}</div>
				<p className="ref-settings-agent-card-desc" style={{ marginTop: 8 }}>
					{t('agentBehavior.toolRulesDesc')}
				</p>
				{(v.toolPermissionRules ?? []).length === 0 ? (
					<p className="ref-settings-agent-empty" style={{ marginTop: 10 }}>
						{t('agentBehavior.toolRulesEmpty')}
					</p>
				) : null}
				<ul className="ref-settings-agent-list ref-settings-tool-perm-rule-list" style={{ marginTop: 12 }}>
					{(v.toolPermissionRules ?? []).map((rule, idx) => (
						<li key={rule.id ?? `tp-${idx}`} className="ref-settings-agent-item ref-settings-tool-perm-rule-item">
							<div className="ref-settings-tool-perm-rule-fields">
								<label className="ref-settings-field ref-settings-field--compact" style={{ minWidth: 160, flex: '0 1 200px' }}>
									<span>{t('agentBehavior.toolRuleBehavior')}</span>
									<VoidSelect
										ariaLabel={t('agentBehavior.toolRuleBehavior')}
										value={rule.behavior}
										onChange={(next) => {
											const list = [...(v.toolPermissionRules ?? [])];
											list[idx] = {
												...rule,
												behavior: next as ToolPermissionBehavior,
											};
											patch({ toolPermissionRules: list });
										}}
										options={toolRuleBehaviorOptions}
									/>
								</label>
								<label className="ref-settings-field ref-settings-field--compact" style={{ flex: 1, minWidth: 140 }}>
									<span>{t('agentBehavior.toolRuleToolName')}</span>
									<input
										type="text"
										value={rule.toolName}
										placeholder="Bash"
										onChange={(e) => {
											const next = [...(v.toolPermissionRules ?? [])];
											next[idx] = { ...rule, toolName: e.target.value };
											patch({ toolPermissionRules: next });
										}}
									/>
								</label>
							</div>
							<label className="ref-settings-field ref-settings-field--compact" style={{ marginTop: 8 }}>
								<span>{t('agentBehavior.toolRuleContent')}</span>
								<input
									type="text"
									value={rule.ruleContent ?? ''}
									placeholder={t('agentBehavior.toolRuleContentPh')}
									onChange={(e) => {
										const next = [...(v.toolPermissionRules ?? [])];
										next[idx] = { ...rule, ruleContent: e.target.value || undefined };
										patch({ toolPermissionRules: next });
									}}
								/>
							</label>
							<div className="ref-settings-tool-perm-rule-footer">
								<button
									type="button"
									className="ref-settings-tool-perm-rule-delete"
									onClick={() => {
										patch({
											toolPermissionRules: removeToolPermissionRuleAt(v.toolPermissionRules ?? [], idx),
										});
									}}
								>
									<IconTrash className="ref-settings-tool-perm-rule-delete-ico" />
									<span>{t('agentBehavior.toolRuleRemove')}</span>
								</button>
							</div>
						</li>
					))}
				</ul>
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					style={{ marginTop: 10 }}
					onClick={() => {
						const row: AgentToolPermissionRule = {
							id: newToolPermRuleId(),
							behavior: 'allow',
							toolName: 'Bash',
							ruleContent: '',
						};
						patch({ toolPermissionRules: [...(v.toolPermissionRules ?? []), row] });
					}}
				>
					{t('agentBehavior.toolRuleAdd')}
				</button>
				<div className="ref-settings-agent-card-row" style={{ marginTop: 16 }}>
					<div>
						<div className="ref-settings-agent-card-title">{t('agentBehavior.avoidPromptsTitle')}</div>
						<p className="ref-settings-agent-card-desc">{t('agentBehavior.avoidPromptsDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.shouldAvoidPermissionPrompts === true ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.shouldAvoidPermissionPrompts === true}
						onClick={() => patch({ shouldAvoidPermissionPrompts: v.shouldAvoidPermissionPrompts !== true })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			{/* 四期第八轮扩展设置：成本闸预算（X5）/ blob 外置（AB7）/ 稳定知识块（AF5）/ 受限目录（AA4） */}
			<SettingsCostGateCard value={v} onChange={patch} />
			<SettingsBlobExternalizationCard value={v} onChange={patch} />
			<SettingsStableKnowledgeCard value={v} onChange={patch} />
			<SettingsRestrictedFoldersCard value={v} onChange={patch} />

			{/* 按模型压缩阈值覆盖（技术债 #9）：匹配键命中即覆盖内置窗口档位表，缺省关闭零漂移 */}
			<SettingsCompactionThresholdsCard value={v} onChange={patch} />

			{/* Git 自动抓取：后台行为类设置，与执行策略同页 */}
			<SettingsGitAutofetchCard workspaceOpen={workspaceOpen} />
		</div>
	);
}
