/** 人设页「预设」Tab：行为档位卡（语气 / 自定义人设 / 身份 / 名字体系 / 委派策略） */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';

/** 行为档位读取形状（主进程 agentBehaviorCore 同构） */
type AgentBehaviorState = {
	personality: string;
	delegationBias: string;
	/** 身份介绍一句话（非空前置注入） */
	customIdentity: string;
	/** 自定义人设（非空且 >=10 字符时整体覆盖预设卡） */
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

type Props = {
	/** yunaShell（行为档位 RPC 读写；mock/缺失时不渲染卡片） */
	shell: NonNullable<Window['yunaShell']> | null;
};

/** 行为档位卡：主进程磁盘快照为唯一数据源，字段失焦即保存 */
export function PersonaPresetCard({ shell }: Props) {
	const { t } = useI18n();
	const [behavior, setBehavior] = useState<AgentBehaviorState | null>(null);
	const [behaviorSaving, setBehaviorSaving] = useState(false);

	/** 行为档位归一化读取（缺失字段回落安全默认值） */
	const readBehaviorState = useCallback(
		(raw: AgentBehaviorState): AgentBehaviorState => ({
			personality: String(raw.personality ?? 'default'),
			delegationBias: String(raw.delegationBias ?? 'gated'),
			customIdentity: String(raw.customIdentity ?? ''),
			customPersona: String(raw.customPersona ?? ''),
			agentName: String(raw.agentName ?? ''),
			userNickname: String(raw.userNickname ?? ''),
			personalityNote: String(raw.personalityNote ?? ''),
		}),
		[],
	);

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
			/* 读取失败保持 null，卡片隐藏 */
		}
	}, [shell, readBehaviorState]);

	// info 首拉守卫：render 期间触发一次，避免挂载 effect 时序吞掉首次读取
	const startedRef = useRef(false);
	if (!startedRef.current) {
		startedRef.current = true;
		void loadBehavior();
	}

	useEffect(() => {
		void loadBehavior();
	}, [loadBehavior]);

	// info 兜底重试：冷启动请求门控可能吞掉首次拉取，延迟二次读取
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
		[shell, behavior, behaviorSaving, readBehaviorState],
	);

	/** 语气档位选项（default=零注入；非默认档位注入结构化人设卡） */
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

	/** 委派档位选项（gated=默认行为零注入） */
	const delegationOptions = useMemo(
		() => [
			{ value: 'gated', label: t('agentBehavior.delegationGated') },
			{ value: 'eager', label: t('agentBehavior.delegationEager') },
			{ value: 'restrained', label: t('agentBehavior.delegationRestrained') },
		],
		[t],
	);

	if (!behavior) {
		return null;
	}

	return (
		<div className="ref-settings-agent-card ref-settings-agent-card--behavior">
			<div className="ref-settings-agent-card-title">{t('agentBehavior.personaDelegationTitle')}</div>
			<p className="ref-settings-agent-card-desc ref-settings-a-desc-block">
				{t('agentBehavior.personaDelegationDesc')}
			</p>
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-first">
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
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-tight">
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
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-tight">
				<span>{t('agentBehavior.customIdentityLabel')}</span>
				<input
					type="text"
					value={behavior.customIdentity}
					maxLength={200}
					placeholder={t('agentBehavior.customIdentityPlaceholder')}
					disabled={behaviorSaving}
					onChange={(e) => setBehavior({ ...behavior, customIdentity: e.target.value })}
					onBlur={() => void patchBehavior({ customIdentity: behavior.customIdentity.trim() })}
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-tight">
				<span>{t('agentBehavior.personaLabel')}</span>
				<VoidSelect
					ariaLabel={t('agentBehavior.personaLabel')}
					value={behavior.personality}
					disabled={behaviorSaving}
					onChange={(next) => void patchBehavior({ personality: next })}
					options={personaOptions}
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-tight">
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
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-tight">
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
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-tight">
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
	);
}
