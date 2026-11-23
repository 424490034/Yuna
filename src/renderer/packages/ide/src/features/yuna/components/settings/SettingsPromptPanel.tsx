import { useCallback, useMemo, useState } from 'react';
import { Button, Input, Popconfirm, Switch, Tooltip } from 'antd';
import { useI18n } from '../../i18n';

/**
 * SettingsPromptPanel — 设置页「提示词」面板
 * 两栏主从：左分类列表（内置提示词条目 + 覆盖状态点），右详情（编辑器/操作行）。
 * 数据源：/ide/settings-actions/rpc 的 promptCatalog:list|setOverride|clearOverride。
 */
export type PromptCatalogItem = {
	key: string;
	title: string;
	category: string;
	version: number;
	description: string;
	readonly: boolean;
	/** 内置默认文本（list 载荷携带，编辑器无覆盖时展示） */
	defaultText: string;
	override: { text: string; baseVersion: number; updatedAt: number; stale: boolean } | null;
};

type Props = {
	items: PromptCatalogItem[];
	loading: boolean;
	error: string | null;
	onReload: () => void;
	onSaveOverride: (key: string, text: string) => Promise<{ ok: boolean; error?: string }>;
	onClearOverride: (key: string) => Promise<{ ok: boolean; error?: string }>;
	/** 同步 IDE 工具提示词（IDE catalog → 动态注册进目录） */
	onSyncToolPrompts: () => Promise<{ ok: boolean; total?: number; error?: string }>;
};

/** 覆盖文本单条上限（与主进程 PROMPT_OVERRIDE_MAX_CHARS 一致） */
const PROMPT_OVERRIDE_MAX_CHARS = 32 * 1024;

/** 分类显示名（i18n key 缺失时回退分类原文） */
const CATEGORY_I18N_KEYS: Record<string, string> = {
	agent: 'settings.prompt.category.agent',
	mode: 'settings.prompt.category.mode',
	subagent: 'settings.prompt.category.subagent',
	memory: 'settings.prompt.category.memory',
	plan: 'settings.prompt.category.plan',
	delivery: 'settings.prompt.category.delivery',
	creator: 'settings.prompt.category.creator',
	runtime: 'settings.prompt.category.runtime',
	team: 'settings.prompt.category.team',
	tool: 'settings.prompt.category.tool',
	persona: 'settings.prompt.category.persona',
	delegation: 'settings.prompt.category.delegation',
	aux: 'settings.prompt.category.aux',
};

/** 面板根容器（两栏主从骨架） */
const PanelRoot = ({ children }: { children: React.ReactNode }) => (
	<div className="ref-settings-panel ref-prompt-panel">{children}</div>
);

/** 列表条目按钮样式（选中/覆盖点状态由 class 区分） */
function itemClass(item: PromptCatalogItem, selectedKey: string | null): string {
	const base = 'ref-prompt-item';
	const selected = selectedKey === item.key ? ' is-selected' : '';
	const overridden = item.override ? ' is-overridden' : '';
	const readonly = item.readonly ? ' is-readonly' : '';
	return `${base}${selected}${overridden}${readonly}`;
}

export function SettingsPromptPanel({ items, loading, error, onReload, onSaveOverride, onClearOverride, onSyncToolPrompts }: Props) {
	const { t } = useI18n();
	const [selectedKey, setSelectedKey] = useState<string | null>(null);
	const [draftText, setDraftText] = useState<string | null>(null);
	const [draftDirty, setDraftDirty] = useState(false);
	const [saving, setSaving] = useState(false);
	// IDE 提示词同步进行中（按钮 loading 强制，防重复点击）
	const [syncingToolPrompts, setSyncingToolPrompts] = useState(false);
	// IDE 同步结果提示（成功条数 / 错误码；null = 无提示）
	const [syncNotice, setSyncNotice] = useState<string | null>(null);

	/** 触发 IDE 工具提示词同步（loading 期间禁用按钮；结果经 notice 呈现） */
	const handleSyncToolPrompts = useCallback(async () => {
		if (syncingToolPrompts) {
			return;
		}
		setSyncingToolPrompts(true);
		setSyncNotice(null);
		try {
			const result = await onSyncToolPrompts();
			setSyncNotice(result.ok ? t('settings.prompt.syncToolPromptsDone', { count: String(result.total ?? 0) }) : t('settings.prompt.syncToolPromptsFailed', { error: result.error ?? '' }));
		} finally {
			setSyncingToolPrompts(false);
		}
	}, [syncingToolPrompts, onSyncToolPrompts, t]);

	/** 当前选中条目（未选择时默认取首项） */
	const selected = useMemo(
		() => items.find((item) => item.key === selectedKey) ?? items[0] ?? null,
		[items, selectedKey],
	);

	/** 生效文本（覆盖优先，否则内置默认） */
	const effectiveText = selected ? selected.override?.text ?? selected.defaultText : '';

	/** 选中条目（切换时重置编辑草稿为当前覆盖文本） */
	const selectItem = useCallback(
		(item: PromptCatalogItem) => {
			setSelectedKey(item.key);
			setDraftText(item.override?.text ?? null);
			setDraftDirty(false);
		},
		[],
	);

	const canSave =
		!!selected &&
		!selected.readonly &&
		draftDirty &&
		!!draftText &&
		draftText.trim().length > 0 &&
		draftText.length <= PROMPT_OVERRIDE_MAX_CHARS;

	/** 保存覆盖（loading 强制；成功后由 onReload 拉取合并视图刷新） */
	const save = useCallback(async () => {
		if (!selected || !draftText || !canSave) {
			return;
		}
		setSaving(true);
		try {
			const result = await onSaveOverride(selected.key, draftText);
			if (result.ok) {
				setDraftDirty(false);
				onReload();
			}
		} finally {
			setSaving(false);
		}
	}, [selected, draftText, canSave, onSaveOverride, onReload]);

	/** 恢复默认（清除覆盖；Popconfirm 二次确认后调用） */
	const clearOverride = useCallback(async () => {
		if (!selected) {
			return;
		}
		const result = await onClearOverride(selected.key);
		if (result.ok) {
			setDraftText(null);
			setDraftDirty(false);
			onReload();
		}
	}, [selected, onClearOverride, onReload]);

	/** 分类分组（保持目录顺序） */
	const groups = useMemo(() => {
		const map = new Map<string, PromptCatalogItem[]>();
		for (const item of items) {
			const list = map.get(item.category) ?? [];
			list.push(item);
			map.set(item.category, list);
		}
		return [...map.entries()];
	}, [items]);

	if (error) {
		return (
			<PanelRoot>
				<p className="ref-settings-lead">{t('settings.prompt.loadFailed')}</p>
				<Button className="ref-prompt-btn" onClick={onReload}>
					{t('settings.prompt.retry')}
				</Button>
			</PanelRoot>
		);
	}

	return (
		<PanelRoot>
			<div className="ref-prompt-lead-row">
				<p className="ref-settings-lead">{t('settings.prompt.lead')}</p>
				<div className="ref-prompt-lead-actions">
					<Button className="ref-prompt-btn" loading={syncingToolPrompts} onClick={() => void handleSyncToolPrompts()}>
						{t('settings.prompt.syncToolPrompts')}
					</Button>
				</div>
			</div>
			{syncNotice ? (
				<p className="ref-prompt-sync-notice" role="status">{syncNotice}</p>
			) : null}
			{loading && items.length === 0 ? (
				<p className="ref-settings-lead">{t('settings.prompt.loading')}</p>
			) : items.length === 0 && !error ? (
				<div>
					<p className="ref-settings-lead">{t('settings.prompt.empty')}</p>
					<Button className="ref-prompt-btn" onClick={onReload}>
						{t('settings.prompt.retry')}
					</Button>
				</div>
			) : (
				<div className="ref-prompt-layout">
					<div className="ref-prompt-list" role="listbox" aria-label={t('settings.prompt.listAria')}>
						{groups.map(([category, groupItems]) => (
							<div key={category} className="ref-prompt-group">
								<div className="ref-prompt-group-title">
									{t(CATEGORY_I18N_KEYS[category] ?? 'settings.prompt.category.misc')}
								</div>
								{groupItems.map((item) => (
									<button
										key={item.key}
										type="button"
										className={itemClass(item, selected?.key ?? null)}
										onClick={() => selectItem(item)}
									>
										<span className="ref-prompt-item-title">{item.title}</span>
										{item.override ? <span className="ref-prompt-item-dot" aria-hidden /> : null}
									</button>
								))}
							</div>
						))}
					</div>
					{selected ? (
						<div className="ref-prompt-detail">
							<div className="ref-prompt-detail-head">
								<span className="ref-prompt-detail-key">{selected.key}</span>
								<span className="ref-prompt-detail-version">v{selected.version}</span>
								{selected.override ? (
									<span className="ref-prompt-tag ref-prompt-tag--overridden">
										{t('settings.prompt.tagOverridden')}
									</span>
								) : (
									<span className="ref-prompt-tag">{t('settings.prompt.tagBuiltin')}</span>
								)}
							</div>
							{selected.description ? (
								<p className="ref-prompt-detail-desc">{selected.description}</p>
							) : null}
							{selected.override?.stale ? (
								<div className="ref-prompt-stale" role="alert">
									{t('settings.prompt.staleNotice', {
										base: selected.override.baseVersion,
										current: selected.version,
									})}
								</div>
							) : null}
							{selected.readonly ? (
								<Tooltip title={t('settings.prompt.readonlyTip')}>
									<div className="ref-prompt-readonly-mask">
										<Input.TextArea value={effectiveText} disabled rows={16} />
									</div>
								</Tooltip>
							) : (
								<Input.TextArea
									className="ref-prompt-editor"
									value={draftText ?? effectiveText}
									onChange={(e) => {
										setDraftText(e.target.value);
										setDraftDirty(e.target.value !== (selected.override?.text ?? selected.defaultText));
									}}
									rows={16}
								/>
							)}
							{draftText && draftText.length > PROMPT_OVERRIDE_MAX_CHARS ? (
								<div className="ref-prompt-limit" role="alert">
									{t('settings.prompt.tooLarge', { max: PROMPT_OVERRIDE_MAX_CHARS })}
								</div>
							) : null}
							<div className="ref-prompt-actions">
								{selected.readonly ? null : (
									<>
										<span className="ref-prompt-switch-label">{t('settings.prompt.overrideSwitch')}</span>
										<Switch
											checked={draftDirty || !!selected.override}
											disabled={saving}
											onChange={(on) => {
												if (!on) {
													void clearOverride();
												} else {
													setDraftText(effectiveText || selected.defaultText);
													setDraftDirty(true);
												}
											}}
										/>
										<Popconfirm
											title={t('settings.prompt.clearConfirmTitle')}
											description={t('settings.prompt.clearConfirmDesc', { version: selected.version })}
											onConfirm={() => void clearOverride()}
										>
											<Button className="ref-prompt-btn" disabled={saving || !selected.override}>
												{t('settings.prompt.restoreDefault')}
											</Button>
										</Popconfirm>
									</>
								)}
								<span className="ref-prompt-actions-spacer" aria-hidden />
								<Button
									type="primary"
									disabled={!canSave}
									loading={saving}
									onClick={() => void save()}
								>
									{t('settings.prompt.save')}
								</Button>
							</div>
						</div>
					) : null}
				</div>
			)}
		</PanelRoot>
	);
}
