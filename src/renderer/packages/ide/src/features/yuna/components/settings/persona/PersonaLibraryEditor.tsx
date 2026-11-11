/**
 * 库人设通用编辑器：名称、注入方式与核心人格正文。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
	PersonaConfigShape,
	PersonaFileSet,
	PersonaSummary,
} from '../../../../../../../../../shared/ide/personaSettings';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';

interface Props {
	/** yunaShell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 人设标识 */
	personaId: string;
	/** 是否只读 */
	readOnly: boolean;
	/** 保存完成 */
	onSaved: () => void;
}

/** 人设读取响应 */
type GetResponse = {
	ok?: boolean;
	summary?: PersonaSummary;
	config?: PersonaConfigShape;
	files?: PersonaFileSet;
};

/**
 * 库人设通用编辑器
 */
export function PersonaLibraryEditor({ shell, personaId, readOnly, onSaved }: Props) {
	const { t } = useI18n();
	const [name, setName] = useState('');
	const [soul, setSoul] = useState('');
	const [injectionMode, setInjectionMode] = useState<'append' | 'replace'>('append');
	const [loading, setLoading] = useState(false);
	const [saving, setSaving] = useState(false);

	/** 注入方式选项 */
	const injectionOptions = useMemo(
		() => [
			{ value: 'append', label: t('persona.injectionMode.append') },
			{ value: 'replace', label: t('persona.injectionMode.replace') },
		],
		[t],
	);

	/** 读取人设 */
	const load = useCallback(async () => {
		if (!shell || !personaId) {
			return;
		}
		setLoading(true);
		try {
			const result = (await shell.invoke('settings:agentPersonaGet', {
				id: personaId,
			})) as GetResponse | undefined;
			if (result?.ok) {
				setName(result.summary?.name ?? '');
				setSoul(result.files?.SOUL ?? '');
				setInjectionMode(result.config?.injectionMode === 'replace' ? 'replace' : 'append');
			}
		} catch {
			/* 读取失败保留空态 */
		} finally {
			setLoading(false);
		}
	}, [shell, personaId]);

	useEffect(() => {
		void load();
	}, [load]);

	/** 保存 */
	const handleSave = useCallback(async () => {
		if (!shell || saving || readOnly) {
			return;
		}
		setSaving(true);
		try {
			await shell.invoke('settings:agentPersonaUpdate', {
				id: personaId,
				name,
				config: { injectionMode },
			});
			await shell.invoke('settings:agentPersonaWriteFile', {
				id: personaId,
				file: 'SOUL',
				content: soul,
			});
			onSaved();
		} finally {
			setSaving(false);
		}
	}, [shell, saving, readOnly, personaId, name, injectionMode, soul, onSaved]);

	if (loading) {
		return (
			<div className="ref-settings-agent-card">
				<p className="ref-settings-agent-card-desc">{t('persona.loading')}</p>
			</div>
		);
	}
	return (
		<div className="ref-settings-agent-card">
			<div className="ref-settings-agent-card-title">{t('persona.libraryEditorTitle')}</div>
			<label className="ref-settings-field ref-settings-field--compact ref-settings-a-field-lead">
				<span>{t('persona.nameLabel')}</span>
				<input
					type="text"
					value={name}
					disabled={readOnly}
					onChange={(event) => setName(event.target.value)}
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('persona.injectionMode')}</span>
				<VoidSelect
					value={injectionMode}
					disabled={readOnly}
					ariaLabel={t('persona.injectionMode')}
					onChange={(next) => setInjectionMode(next === 'replace' ? 'replace' : 'append')}
					options={injectionOptions}
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('persona.librarySoul')}</span>
				<textarea
					rows={10}
					value={soul}
					disabled={readOnly}
					onChange={(event) => setSoul(event.target.value)}
					placeholder={t('persona.librarySoulPlaceholder')}
				/>
			</label>
			{readOnly ? null : (
				<div className="ref-persona-toolbar">
					<button
						type="button"
						className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
						disabled={saving}
						onClick={() => void handleSave()}
					>
						{saving ? t('persona.loading') : t('persona.save')}
					</button>
				</div>
			)}
		</div>
	);
}
