/** 人设页「预设」Tab：按人设 id 读写行为档位与人设名称 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PersonaConfigShape } from '../../../../../../../../../shared/ide/personaSettings';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';

/** 自定义人设生效下限（与主进程 CUSTOM_PERSONA_MIN_CHARS 一致） */
const CUSTOM_PERSONA_MIN_CHARS = 10;

/** 空白人设配置 */
const EMPTY_CONFIG: PersonaConfigShape = {
	version: 1,
	personality: 'default',
	delegationBias: 'gated',
	customIdentity: '',
	customPersona: '',
	agentName: '',
	userNickname: '',
	personalityNote: '',
};

type Props = {
	/** yunaShell（人设 RPC 读写；mock/缺失时不渲染卡片） */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 人设标识 */
	personaId: string;
	/** 名称保存成功后通知外层刷新列表与切换器 */
	onChanged?: () => void;
	/** 是否只读（只读时全部字段禁用，编辑统一走抽屉） */
	readOnly?: boolean;
};

/**
 * 人设配置卡：主进程磁盘快照为唯一数据源，字段失焦即保存
 */
export function PersonaPresetCard({ shell, personaId, onChanged, readOnly = false }: Props) {
	const { t } = useI18n();
	const [behavior, setBehavior] = useState<PersonaConfigShape | null>(null);
	const [name, setName] = useState('');
	const [saving, setSaving] = useState(false);
	const loadSeq = useRef(0);

	/** 归一配置（缺失字段回落安全默认值） */
	const normalizeConfig = useCallback((raw: unknown): PersonaConfigShape => {
		const record = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
		return {
			version: 1,
			personality: String(record.personality ?? 'default'),
			delegationBias: String(record.delegationBias ?? 'gated'),
			customIdentity: String(record.customIdentity ?? ''),
			customPersona: String(record.customPersona ?? ''),
			agentName: String(record.agentName ?? ''),
			userNickname: String(record.userNickname ?? ''),
			personalityNote: String(record.personalityNote ?? ''),
			injectionMode: record.injectionMode === 'replace' ? 'replace' : 'append',
		};
	}, []);

	/** 拉取人设配置（失败回落旧行为档位，兼容既有数据） */
	const loadPersona = useCallback(async () => {
		if (!shell || !personaId) {
			return;
		}
		const seq = loadSeq.current + 1;
		loadSeq.current = seq;
		try {
			const result = (await shell.invoke('settings:agentPersonaGet', { id: personaId })) as
				| { ok?: boolean; summary?: { name?: string }; config?: unknown }
				| undefined;
			if (seq !== loadSeq.current) {
				return;
			}
			if (result?.ok && result.config) {
				setBehavior(normalizeConfig(result.config));
				setName(typeof result.summary?.name === 'string' ? result.summary.name : '');
				return;
			}
		} catch {
			/* 人设接口不可用时回落旧行为档位 */
		}
		try {
			const fallback = (await shell.invoke('settings:agentBehaviorGet', {})) as
				| { ok?: boolean; behavior?: unknown }
				| undefined;
			if (seq !== loadSeq.current) {
				return;
			}
			if (fallback?.ok && fallback.behavior) {
				setBehavior(normalizeConfig(fallback.behavior));
				setName('');
			}
		} catch {
			/* 读取失败保持 null，卡片隐藏 */
		}
	}, [shell, personaId, normalizeConfig]);

	// info 首拉守卫：personaId 变化时立即触发一次，避免挂载 effect 时序吞掉首次读取
	const startedRef = useRef('');
	if (startedRef.current !== personaId) {
		startedRef.current = personaId;
		void loadPersona();
	}

	useEffect(() => {
		void loadPersona();
	}, [loadPersona]);

	/** 写入人设配置（失败回落旧行为档位） */
	const patchBehavior = useCallback(
		async (patchPart: Partial<PersonaConfigShape>) => {
			if (!shell || !behavior || saving || readOnly) {
				return;
			}
			const next = { ...behavior, ...patchPart };
			setBehavior(next);
			setSaving(true);
			try {
				const result = (await shell.invoke('settings:agentPersonaUpdate', {
					id: personaId,
					config: next,
				})) as { ok?: boolean; config?: unknown } | undefined;
				if (result?.ok && result.config) {
					setBehavior(normalizeConfig(result.config));
				}
			} catch {
				/* 失败保留本地态，下次操作覆盖 */
			} finally {
				setSaving(false);
			}
		},
		[shell, behavior, saving, personaId, normalizeConfig, readOnly],
	);

	/** 保存人设名称 */
	const saveName = useCallback(async () => {
		if (!shell || !personaId || saving || readOnly) {
			return;
		}
		const next = name.trim();
		setSaving(true);
		try {
			await shell.invoke('settings:agentPersonaUpdate', { id: personaId, name: next });
			// info 改名后通知外层刷新列表与全局切换器，避免名称显示滞后
			onChanged?.();
		} catch {
			/* 名称保存失败保留本地输入 */
		} finally {
			setSaving(false);
		}
	}, [shell, personaId, saving, name, onChanged, readOnly]);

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
			{ value: 'balanced', label: t('agentBehavior.delegationBalanced') },
			{ value: 'eager', label: t('agentBehavior.delegationEager') },
			{ value: 'restrained', label: t('agentBehavior.delegationRestrained') },
		],
		[t],
	);

	/** 注入方式选项（append=追加系统段；replace=仅保留本体人格段） */
	const injectionOptions = useMemo(
		() => [
			{ value: 'append', label: t('persona.injectionMode.append') },
			{ value: 'replace', label: t('persona.injectionMode.replace') },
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
				<span>{t('persona.nameLabel')}</span>
				<input
					type="text"
					value={name}
					maxLength={80}
					placeholder={t('persona.namePlaceholder')}
					disabled={saving || readOnly}
					onChange={(e) => setName(e.target.value)}
					onBlur={() => void saveName()}
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-tight">
				<span>{t('agentBehavior.agentNameLabel')}</span>
				<input
					type="text"
					value={behavior.agentName}
					maxLength={30}
					placeholder={t('agentBehavior.agentNamePlaceholder')}
					disabled={saving || readOnly}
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
					disabled={saving || readOnly}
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
					disabled={saving || readOnly}
					onChange={(e) => setBehavior({ ...behavior, customIdentity: e.target.value })}
					onBlur={() => void patchBehavior({ customIdentity: behavior.customIdentity.trim() })}
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-tight">
				<span>{t('agentBehavior.personaLabel')}</span>
				<VoidSelect
					ariaLabel={t('agentBehavior.personaLabel')}
					value={behavior.personality}
					disabled={saving || readOnly}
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
					disabled={saving || readOnly}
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
					disabled={saving || readOnly}
					onChange={(e) => setBehavior({ ...behavior, personalityNote: e.target.value })}
					onBlur={() => void patchBehavior({ personalityNote: behavior.personalityNote.trim() })}
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-tight">
				<span>{t('agentBehavior.delegationLabel')}</span>
				<VoidSelect
					ariaLabel={t('agentBehavior.delegationLabel')}
					value={behavior.delegationBias}
					disabled={saving || readOnly}
					onChange={(next) => void patchBehavior({ delegationBias: next })}
					options={delegationOptions}
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-tight">
				<span>{t('persona.injectionMode')}</span>
				<VoidSelect
					ariaLabel={t('persona.injectionMode')}
					value={behavior.injectionMode ?? 'append'}
					disabled={saving || readOnly}
					onChange={(next) =>
						void patchBehavior({ injectionMode: next === 'replace' ? 'replace' : 'append' })
					}
					options={injectionOptions}
				/>
			</label>
		</div>
	);
}

/** 空白配置导出（供测试与外部复用） */
export { EMPTY_CONFIG };
