/**
 * 开源库 Tab：库内人设卡片网格、库内操作与显式应用。
 */
import { Modal } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PersonaLibraryId } from '../../../../../../../../../shared/ide/personaSettings';
import { useI18n } from '../../../i18n';
import { useAgentPersonas } from '../../../hooks/useAgentPersonas';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { PersonaLibraryEditorDrawer } from './PersonaLibraryEditorDrawer';
import { PersonaTargetsCard } from './PersonaTargetsCard';
import { PersonaThreadOverridePanel } from './PersonaThreadOverridePanel';

interface Props {
	/** yunaShell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 库标识 */
	libraryId: PersonaLibraryId;
	/** 库名称 */
	libraryName: string;
	/** 库说明 */
	description: string;
	/** 外部刷新令牌 */
	refreshToken?: number;
	/** 变更后通知全局切换器 */
	onChanged?: () => void;
}

/**
 * 开源库面板
 */
export function PersonaLibraryTab({
	shell,
	libraryId,
	libraryName,
	description,
	refreshToken,
	onChanged,
}: Props) {
	const { t } = useI18n();
	const personas = useAgentPersonas(shell);
	const [selectedId, setSelectedId] = useState('');
	const [editing, setEditing] = useState(false);
	const [busy, setBusy] = useState('');
	const [notice, setNotice] = useState('');

	const list = useMemo(
		() => (personas.registry?.personas ?? []).filter((item) => item.libraryId === libraryId),
		[personas.registry, libraryId],
	);
	const selected = useMemo(
		() => list.find((item) => item.id === selectedId) ?? null,
		[list, selectedId],
	);

	const refresh = personas.refresh;

	useEffect(() => {
		if (refreshToken && refreshToken > 0) {
			void refresh();
		}
	}, [refreshToken, refresh]);

	useEffect(() => {
		if (!selectedId && list[0]) {
			setSelectedId(list[0].id);
		}
	}, [selectedId, list]);

	/** 变更后刷新并通知 */
	const handleChanged = useCallback(async () => {
		setEditing(false);
		await refresh();
		onChanged?.();
	}, [refresh, onChanged]);

	/** 新建库人设 */
	const handleCreate = useCallback(async () => {
		if (busy) {
			return;
		}
		setBusy('create');
		try {
			const created = await personas.createPersona({
				name: `${libraryName}人设`,
				libraryId,
				config: { injectionMode: 'append' },
			});
			if (created) {
				setSelectedId(created.id);
				setEditing(true);
			}
		} finally {
			setBusy('');
		}
	}, [busy, personas, libraryName, libraryId]);

	/** 应用人设 */
	const handleUse = useCallback(
		async (id: string) => {
			if (busy) {
				return;
			}
			setBusy(`use:${id}`);
			try {
				const target = list.find((item) => item.id === id);
				if (target && !target.enabled) {
					await personas.setEnabled(id, true);
				}
				await personas.setActive(id);
				setNotice(t('persona.libraryApplied'));
				onChanged?.();
			} finally {
				setBusy('');
			}
		},
		[busy, list, personas, onChanged, t],
	);

	/** 复制到主库 */
	const handleCopy = useCallback(
		async (id: string) => {
			if (busy) {
				return;
			}
			setBusy(`copy:${id}`);
			try {
				const copied = await personas.copyToOriginal(id);
				if (copied) {
					setNotice(t('persona.libraryCopied', { name: copied.name }));
					onChanged?.();
				}
			} finally {
				setBusy('');
			}
		},
		[busy, personas, onChanged, t],
	);

	/** 删除库人设（确认弹窗挂当前窗口容器，避免阻塞渲染进程） */
	const handleDelete = useCallback(
		async (id: string) => {
			if (busy) {
				return;
			}
			setBusy(`delete:${id}`);
			try {
				await personas.deletePersona(id);
				setSelectedId('');
				onChanged?.();
			} finally {
				setBusy('');
			}
		},
		[busy, personas, onChanged],
	);

	/** 删除前确认 */
	const confirmDelete = useCallback(
		(id: string): void => {
			if (busy) {
				return;
			}
			Modal.confirm({
				title: t('persona.deleteConfirm'),
				okText: t('persona.delete'),
				cancelText: t('common.cancel'),
				okButtonProps: { danger: true },
				getContainer: getYunaRootPopupContainer,
				onOk: () => handleDelete(id),
			});
		},
		[busy, handleDelete, t],
	);

	return (
		<div className="ref-settings-panel ref-settings-panel--agent">
			<div className="ref-persona-library-head">
				<div>
					<div className="ref-settings-agent-card-title">{libraryName}</div>
					<p className="ref-settings-agent-card-desc ref-settings-a-desc-block">
						{description}
					</p>
				</div>
				<button
					type="button"
					className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
					disabled={busy !== ''}
					onClick={() => void handleCreate()}
				>
					{busy === 'create' ? t('persona.loading') : t('persona.libraryCreate')}
				</button>
			</div>
			{notice ? <p className="ref-persona-notice">{notice}</p> : null}
			{list.length === 0 ? (
				<p className="ref-settings-agent-card-desc">{t('persona.libraryEmpty')}</p>
			) : (
				<div className="ref-persona-library-grid">
					{list.map((item) => {
						const active = personas.effectivePersonaId === item.id;
						return (
							<button
								type="button"
								key={item.id}
								className={`ref-persona-library-card${active ? ' ref-persona-library-card--active' : ''}`}
								onClick={() => {
									setSelectedId(item.id);
									setEditing(false);
								}}
							>
								<span className="ref-persona-library-card-name">{item.name}</span>
								<span className="ref-persona-library-card-meta">
									{item.readOnly ? t('persona.libraryBuiltin') : t('persona.libraryCustom')}
								</span>
								<span className="ref-persona-row-meta">
									{active ? (
										<span className="ref-persona-badge ref-persona-badge--active">
											{t('persona.active')}
										</span>
									) : null}
									{item.enabled ? null : (
										<span className="ref-persona-badge ref-persona-badge--disabled">
											{t('persona.disabled')}
										</span>
									)}
								</span>
							</button>
						);
					})}
				</div>
			)}
			{selected ? (
				<div className="ref-persona-library-detail">
					<div className="ref-persona-library-head">
						<div>
							<div className="ref-settings-agent-card-title">{selected.name}</div>
							<div className="ref-persona-row-meta">
								{selected.readOnly ? (
									<span className="ref-persona-badge">{t('persona.libraryBuiltin')}</span>
								) : null}
								{selected.libraryPresetId ? (
									<span className="ref-persona-badge">{selected.libraryPresetId}</span>
								) : null}
							</div>
						</div>
						<div className="ref-persona-toolbar">
							<button
								type="button"
								className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
								disabled={busy !== ''}
								onClick={() => void handleUse(selected.id)}
							>
								{busy === `use:${selected.id}` ? t('persona.loading') : t('persona.libraryUse')}
							</button>
							<button
								type="button"
								className="ref-settings-agent-new-btn"
								disabled={busy !== ''}
								onClick={() => void handleCopy(selected.id)}
							>
								{busy === `copy:${selected.id}` ? t('persona.loading') : t('persona.libraryCopy')}
							</button>
							{selected.readOnly ? null : (
								<>
									<button
										type="button"
										className="ref-settings-agent-new-btn"
										disabled={busy !== ''}
										onClick={() => setEditing(true)}
									>
										{t('persona.edit')}
									</button>
									<button
										type="button"
										className="ref-settings-agent-new-btn"
										disabled={busy !== ''}
										onClick={() => confirmDelete(selected.id)}
									>
										{busy === `delete:${selected.id}` ? t('persona.loading') : t('persona.delete')}
									</button>
								</>
							)}
						</div>
					</div>
					{libraryId === 'persona-manager' ? (
						<PersonaThreadOverridePanel
							shell={shell}
							registry={personas.registry}
							personaId={selected.id}
							onChanged={() => void handleChanged()}
						/>
					) : null}
				</div>
			) : null}
			<PersonaLibraryEditorDrawer
				open={editing && selected !== null && selected.readOnly !== true}
				onClose={() => setEditing(false)}
				shell={shell}
				personaId={selected?.id ?? ''}
				readOnly={false}
				onSaved={() => void handleChanged()}
				extraContent={
					libraryId === 'agent-persona' && selected && selected.readOnly !== true ? (
						<PersonaTargetsCard shell={shell} personaId={selected.id} />
					) : null
				}
			/>
		</div>
	);
}
