/**
 * 人设配置：工作区匹配规则与人格文件编辑。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
	PersonaFileSet,
	WorkspaceMatch,
	WorkspaceTarget,
} from '../../../../../../../../../shared/ide/personaSettings';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';

/** 人设文件键 */
type FileKey = keyof PersonaFileSet;

/** 文件键展示顺序 */
const FILE_KEYS: readonly FileKey[] = ['IDENTITY', 'SOUL', 'AGENTS', 'USER'];

/** 空文件集合 */
const EMPTY_FILES: PersonaFileSet = { IDENTITY: '', SOUL: '', AGENTS: '', USER: '' };

interface Props {
	/** yunaShell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 人设标识 */
	personaId: string;
}

/**
 * 工作区规则与人格文件卡
 */
export function PersonaTargetsCard({ shell, personaId }: Props) {
	const { t } = useI18n();
	const [targets, setTargets] = useState<WorkspaceTarget[]>([]);
	const [files, setFiles] = useState<PersonaFileSet>(EMPTY_FILES);
	const [loading, setLoading] = useState(false);
	const [savingTargets, setSavingTargets] = useState(false);
	const [savingFile, setSavingFile] = useState<FileKey | ''>('');

	/** 匹配方式选项 */
	const matchOptions = useMemo(
		() => [
			{ value: 'exact', label: t('persona.targetMatch.exact') },
			{ value: 'prefix', label: t('persona.targetMatch.prefix') },
			{ value: 'contains', label: t('persona.targetMatch.contains') },
			{ value: 'regex', label: t('persona.targetMatch.regex') },
		],
		[t],
	);

	/** 读取人设规则与文件 */
	const load = useCallback(async () => {
		if (!shell || !personaId) {
			return;
		}
		setLoading(true);
		try {
			const result = (await shell.invoke('settings:agentPersonaGet', { id: personaId })) as
				| {
						ok?: boolean;
						summary?: { targets?: WorkspaceTarget[] };
						files?: PersonaFileSet;
				  }
				| undefined;
			if (result?.ok) {
				setTargets(Array.isArray(result.summary?.targets) ? result.summary.targets : []);
				setFiles(result.files ?? EMPTY_FILES);
			}
		} catch {
			/* 读取失败保持空态 */
		} finally {
			setLoading(false);
		}
	}, [shell, personaId]);

	useEffect(() => {
		void load();
	}, [load]);

	/** 添加一条规则 */
	const addTarget = useCallback(() => {
		setTargets((prev) => [...prev, { match: 'prefix', value: '' }]);
	}, []);

	/** 更新一条规则 */
	const patchTarget = useCallback((index: number, patch: Partial<WorkspaceTarget>) => {
		setTargets((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
	}, []);

	/** 删除一条规则 */
	const removeTarget = useCallback((index: number) => {
		setTargets((prev) => prev.filter((_, i) => i !== index));
	}, []);

	/** 保存规则 */
	const saveTargets = useCallback(async () => {
		if (!shell || savingTargets) {
			return;
		}
		setSavingTargets(true);
		try {
			await shell.invoke('settings:agentPersonaUpdate', { id: personaId, targets });
		} catch {
			/* 保存失败保留本地态 */
		} finally {
			setSavingTargets(false);
		}
	}, [shell, savingTargets, personaId, targets]);

	/** 保存单个 Markdown 文件 */
	const saveFile = useCallback(
		async (file: FileKey) => {
			if (!shell || savingFile) {
				return;
			}
			setSavingFile(file);
			try {
				await shell.invoke('settings:agentPersonaWriteFile', {
					id: personaId,
					file,
					content: files[file],
				});
			} catch {
				/* 保存失败保留本地态 */
			} finally {
				setSavingFile('');
			}
		},
		[shell, savingFile, personaId, files],
	);

	return (
		<div className="ref-settings-agent-card">
			<div className="ref-settings-agent-card-title">{t('persona.targetsTitle')}</div>
			<p className="ref-settings-agent-card-desc ref-settings-a-desc-block">
				{t('persona.targetsDesc')}
			</p>
			{loading ? <p className="ref-settings-agent-card-desc">{t('persona.loading')}</p> : null}
			{targets.map((target, index) => (
				<div className="ref-persona-target-row" key={`${target.match}-${index}`}>
					<VoidSelect
						ariaLabel={t('persona.targetsTitle')}
						value={target.match}
						onChange={(next) => patchTarget(index, { match: next as WorkspaceMatch })}
						options={matchOptions}
					/>
					<label className="ref-settings-field ref-settings-field--compact">
						<input
							type="text"
							value={target.value}
							placeholder={t('persona.targetValuePlaceholder')}
							onChange={(e) => patchTarget(index, { value: e.target.value })}
						/>
					</label>
					<button
						type="button"
						className="ref-settings-agent-new-btn"
						onClick={() => removeTarget(index)}
					>
						{t('persona.targetRemove')}
					</button>
				</div>
			))}
			<div className="ref-persona-toolbar">
				<button type="button" className="ref-settings-agent-new-btn" onClick={addTarget}>
					{t('persona.targetAdd')}
				</button>
				<button
					type="button"
					className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
					disabled={savingTargets}
					onClick={() => void saveTargets()}
				>
					{savingTargets ? t('persona.loading') : t('persona.save')}
				</button>
			</div>

			<div className="ref-settings-agent-card-title">{t('persona.filesTitle')}</div>
			<p className="ref-settings-agent-card-desc ref-settings-a-desc-block">
				{t('persona.filesDesc')}
			</p>
			{FILE_KEYS.map((file) => (
				<div className="ref-settings-field ref-settings-field--compact" key={file}>
					<span>{t(`persona.file.${file}`)}</span>
					<textarea
						rows={4}
						value={files[file]}
						onChange={(e) => setFiles((prev) => ({ ...prev, [file]: e.target.value }))}
					/>
					<div className="ref-persona-file-actions">
						<button
							type="button"
							className="ref-settings-agent-new-btn"
							disabled={savingFile !== ''}
							onClick={() => void saveFile(file)}
						>
							{savingFile === file ? t('persona.loading') : t('persona.save')}
						</button>
					</div>
				</div>
			))}
		</div>
	);
}
