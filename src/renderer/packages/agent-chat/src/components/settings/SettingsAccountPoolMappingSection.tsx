/**
 * SettingsAccountPoolMappingSection — 子代理 → 账户池映射区（含 inherit）。
 * 列表行仅展示摘要，新增/编辑统一在抽屉内完成，保存后写回本地映射行态。
 */
import { useCallback, useState } from 'react';
import { useI18n } from '../../i18n';
import type { MappingRow } from './SettingsAccountPoolCard.model';
import {
	AddButton,
	EntryItem,
	EntryList,
	FieldCol,
	FieldLabel,
	Hint,
	NativeSelect,
	SaveButton,
	SaveRow,
	SectionTitle,
	TextInput,
} from './SettingsAgentRuntimeCards.styles';
import { SettingsOverlayDrawer, settingsOverlayConfirm } from './SettingsOverlayShells';

type Props = {
	/** 映射行 */
	rows: readonly MappingRow[];
	/** 可选池 id */
	poolIds: readonly string[];
	/** 行变更 */
	onChange: (key: string, patch: Partial<MappingRow>) => void;
	/** 删除行 */
	onRemove: (key: string) => void;
	/** 新增行 */
	onAdd: (row: { name: string; poolId: string }) => void;
};

/** 映射编辑草稿 */
interface MappingEditorState {
	/** 新增/编辑 */
	mode: 'create' | 'edit';
	/** 编辑行 key（新增为空） */
	key: string;
	/** 子代理名 */
	name: string;
	/** 池 id 或 inherit */
	poolId: string;
}

/** 子代理映射区 */
export function SettingsAccountPoolMappingSection({ rows, poolIds, onChange, onRemove, onAdd }: Props) {
	const { t } = useI18n();
	/** 映射编辑抽屉状态 */
	const [editor, setEditor] = useState<MappingEditorState | null>(null);

	/** 打开新增映射抽屉 */
	const openCreate = useCallback(() => {
		setEditor({ mode: 'create', key: '', name: '', poolId: 'inherit' });
	}, []);

	/** 打开编辑映射抽屉 */
	const openEdit = useCallback((row: MappingRow) => {
		setEditor({ mode: 'edit', key: row.key, name: row.name, poolId: row.poolId });
	}, []);

	/** 关闭抽屉（草稿丢弃） */
	const closeEditor = useCallback(() => {
		setEditor(null);
	}, []);

	/** 保存映射：新增追加，编辑写回 */
	const saveEditor = useCallback(() => {
		if (!editor) {
			return;
		}
		if (editor.mode === 'create') {
			onAdd({ name: editor.name, poolId: editor.poolId });
		} else {
			onChange(editor.key, { name: editor.name, poolId: editor.poolId });
		}
		setEditor(null);
	}, [editor, onAdd, onChange]);

	/** 删除前确认（避免误删映射） */
	const requestRemove = useCallback(
		(row: MappingRow) => {
			settingsOverlayConfirm({
				title: t('agentSettings.accountPoolMappingRemove'),
				content: row.name,
				danger: true,
				okText: t('common.delete'),
				cancelText: t('common.cancel'),
				onOk: () => onRemove(row.key),
			});
		},
		[onRemove, t],
	);

	return (
		<div className="ref-settings-field" data-testid="account-pool-mapping-section">
			<SectionTitle>{t('agentSettings.accountPoolMappingTitle')}</SectionTitle>
			<Hint>{t('agentSettings.accountPoolMappingHint')}</Hint>
			{rows.length === 0 ? <Hint>{t('agentSettings.accountPoolMappingEmpty')}</Hint> : null}
			<EntryList>
				{rows.map((row) => (
					<EntryItem key={row.key}>
						<div className="ref-settings-agent-item-head">
							<input
								className="ref-settings-agent-item-name"
								value={row.name}
								aria-label={t('agentSettings.accountPoolMappingAgentLabel')}
								readOnly
							/>
							<span className="ref-settings-agent-origin-badge ref-settings-agent-origin-badge--user">
								{row.poolId === 'inherit' ? t('agentSettings.accountPoolMappingInherit') : row.poolId}
							</span>
							<button
								type="button"
								className="ref-settings-agent-new-btn"
								onClick={() => openEdit(row)}
							>
								{t('common.edit')}
							</button>
							<button
								type="button"
								className="ref-settings-tool-perm-rule-delete"
								aria-label={t('agentSettings.accountPoolMappingRemove')}
								onClick={() => requestRemove(row)}
							>
								{t('agentSettings.accountPoolMappingRemove')}
							</button>
						</div>
					</EntryItem>
				))}
			</EntryList>
			<AddButton type="button" onClick={openCreate}>
				{t('agentSettings.accountPoolMappingAdd')}
			</AddButton>

			<SettingsOverlayDrawer
				open={editor !== null}
				title={`${t('agentSettings.accountPoolMappingTitle')} · ${
					editor?.mode === 'create' ? t('agentSettings.new') : t('common.edit')
				}`}
				width={480}
				onClose={closeEditor}
			>
				{editor ? (
					<>
						<FieldCol className="ref-settings-field">
							<FieldLabel>{t('agentSettings.accountPoolMappingAgentLabel')}</FieldLabel>
							<TextInput
								type="text"
								aria-label={t('agentSettings.accountPoolMappingAgentLabel')}
								value={editor.name}
								onChange={(event) => setEditor({ ...editor, name: event.target.value })}
							/>
						</FieldCol>
						<FieldCol className="ref-settings-field">
							<FieldLabel>{t('agentSettings.accountPoolMappingPoolLabel')}</FieldLabel>
							<NativeSelect
								aria-label={t('agentSettings.accountPoolMappingPoolLabel')}
								value={editor.poolId}
								onChange={(event) => setEditor({ ...editor, poolId: event.target.value })}
							>
								<option value="inherit">{t('agentSettings.accountPoolMappingInherit')}</option>
								{poolIds.map((poolId) => (
									<option key={poolId} value={poolId}>
										{poolId}
									</option>
								))}
							</NativeSelect>
						</FieldCol>
						<SaveRow>
							<AddButton type="button" onClick={closeEditor}>
								{t('common.cancel')}
							</AddButton>
							<SaveButton type="button" onClick={saveEditor}>
								{t('common.save')}
							</SaveButton>
						</SaveRow>
					</>
				) : null}
			</SettingsOverlayDrawer>
		</div>
	);
}
