/**
 * SettingsExtensionConfigurationCard — 已装扩展 `contributes.configuration` 的展示与修改（P6-2 重构）。
 *
 * 交互范式与「编码 CLI」一致：已声明配置的扩展以「logo + 展示名 + 可配置项数」列表展示，
 * 点击行弹出该扩展的配置 Modal（统一保存按钮）；配置值修改落盘 `editor.extensions.configuration`
 * 并投影到 vscode 用户配置，扩展侧 `getConfiguration()` 读到新值。
 *
 * 数据流：主进程汇总各已启用扩展的配置声明（含 displayName/icon/version，%NLS% 已解析）与已保存值
 * → 列表渲染 → 弹框草稿编辑 → 保存时逐键提交。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { getServePort } from '../../vendor/renderer/packages/ide/src/config/setupAxios';
import * as S from './SettingsExtensionConfigurationCard.styles';
import { SettingsOverlayModal } from './SettingsOverlayShells';
import { ExtensionConfigObjectEditor } from './ExtensionConfigObjectEditor';
import {
	getExtensionConfiguration,
	listConfigurationContributions,
	setExtensionConfigurationValues,
} from '../../extensions/extensionsClient';
import type { ExtConfigurationContribution, ExtConfigurationScalar, ExtConfigurationValues } from '../../extensions/extensionsClient';
import {
	configurationFieldOf,
	fallbackConfigurationValue,
	readConfigurationDefault,
	readConfigurationTitle,
} from '../../extensions/extConfigurationFields';
import type { ExtConfigurationField } from '../../extensions/extConfigurationFields';

/** 把错误转成可展示文案 */
function errorTextOf(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

/** 构造扩展内文件的 HTTP 地址（logo 等静态资源直接经按需读取端点取字节） */
function extensionAssetUrl(extensionId: string, relative: string): string {
	const params = new URLSearchParams({ id: extensionId, path: relative });
	return `http://127.0.0.1:${getServePort()}/api/ide/extensions/file?${params.toString()}`;
}

/** 扩展配置归口区块 */
export function SettingsExtensionConfigurationCard() {
	const { t } = useI18n();
	const [contributions, setContributions] = useState<ExtConfigurationContribution[]>([]);
	const [values, setValues] = useState<ExtConfigurationValues>({});
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// info 当前打开弹框的扩展 id（null = 关闭）
	const [openId, setOpenId] = useState<string | null>(null);
	// info 弹框内草稿（配置键 → 值；打开时按已保存值+默认值初始化，保存时逐键提交）
	const [draft, setDraft] = useState<Record<string, ExtConfigurationScalar>>({});
	// info 用户实际编辑过的顶层配置键：只提交这些键，未修改字段不写回空值覆盖扩展默认值
	const [dirtyKeys, setDirtyKeys] = useState<ReadonlySet<string>>(() => new Set());
	// info 弹窗挂载容器（上溯到设置浮层根，避免 transform 祖先裁剪 fixed 弹窗）
	const [containerEl, setContainerEl] = useState<HTMLElement | null>(null);

	/** 拉取配置声明与已保存值（失败保留上次结果并提示） */
	const refresh = useCallback(async () => {
		setLoading(true);
		try {
			const [nextContributions, nextValues] = await Promise.all([
				listConfigurationContributions(),
				getExtensionConfiguration(),
			]);
			setContributions(nextContributions);
			setValues(nextValues);
			setError(null);
		} catch (err) {
			setError(errorTextOf(err));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	// info 跨窗口同步：配置写入广播更新已保存值；扩展集合变化时重拉声明与值
	useEffect(() => {
		const offSettings = window.yunaShell?.subscribeExtensionsSettingsChanged?.((payload) => {
			if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
				return;
			}
			const message = payload as { scope?: unknown; values?: ExtConfigurationValues };
			if (message.scope === 'configuration' && message.values) {
				setValues(message.values);
			}
		});
		const offChanged = window.yunaShell?.subscribeExtensionsChanged?.(() => {
			void refresh();
		});
		return () => {
			offSettings?.();
			offChanged?.();
		};
	}, [refresh]);

	/** 打开弹框：按该扩展当前值 + 声明默认值初始化草稿 */
	const openEditor = useCallback(
		(contribution: ExtConfigurationContribution) => {
			const next: Record<string, ExtConfigurationScalar> = {};
			for (const [key, schema] of Object.entries(contribution.properties)) {
				const saved = values[contribution.extensionId]?.[key];
				if (saved !== undefined) {
					next[key] = saved;
					continue;
				}
				const declaredDefault = readConfigurationDefault(schema);
				if (declaredDefault !== undefined) {
					next[key] = declaredDefault;
				}
			}
			setDraft(next);
			setDirtyKeys(new Set());
			setOpenId(contribution.extensionId);
		},
		[values]
	);

	/** 关闭弹框（清空草稿） */
	const closeEditor = useCallback(() => {
		setOpenId(null);
		setDraft({});
		setDirtyKeys(new Set());
	}, []);

	/** 记录一道用户编辑（子字段/数组项修改也归属其顶层配置键） */
	const updateDraftValue = useCallback((key: string, value: ExtConfigurationScalar) => {
		setDraft((prev) => ({ ...prev, [key]: value }));
		setDirtyKeys((prev) => {
			if (prev.has(key)) {
				return prev;
			}
			const next = new Set(prev);
			next.add(key);
			return next;
		});
	}, []);

	/** 保存进行中屏蔽关闭（Esc / 遮罩 / 关闭按钮），避免提交中途被打断 */
	const requestCloseEditor = useCallback(() => {
		if (saving) return;
		closeEditor();
	}, [closeEditor, saving]);

	/** 保存：只提交本次编辑过的顶层配置键 → 回读全量；投影由编辑器窗口的广播订阅完成 */
	const saveDraft = useCallback(async () => {
		const extensionId = openId;
		if (!extensionId) {
			return;
		}
		setSaving(true);
		setError(null);
		try {
			if (dirtyKeys.size > 0) {
				const patch: Record<string, ExtConfigurationScalar> = {};
				for (const key of dirtyKeys) {
					patch[key] = draft[key] ?? null;
				}
				await setExtensionConfigurationValues(extensionId, patch);
				const nextValues = await getExtensionConfiguration();
				setValues(nextValues);
			}
			closeEditor();
		} catch (err) {
			setError(errorTextOf(err));
		} finally {
			setSaving(false);
		}
	}, [openId, draft, dirtyKeys, closeEditor]);

	/** 弹框挂载容器回调（state 化确保挂载后回填） */
	const attachRoot = useCallback((node: HTMLDivElement | null) => {
		setContainerEl(node?.closest<HTMLElement>('.ref-settings-backdrop') ?? node);
	}, []);

	/** 当前打开的扩展声明 */
	const activeContribution = useMemo(
		() => contributions.find((item) => item.extensionId === openId) ?? null,
		[contributions, openId]
	);

	/** 渲染标量控件（boolean/enum/number/string；复杂结构走对象/数组编辑器） */
	const renderScalarControl = useCallback(
		(field: ExtConfigurationField, value: ExtConfigurationScalar, onChange: (next: ExtConfigurationScalar) => void) => {
			if (field.kind === 'boolean') {
				return (
					<input
						type="checkbox"
						checked={value === true}
						onChange={(event) => onChange(event.target.checked)}
						aria-label={t('extensions.configuration.title')}
					/>
				);
			}
			if (field.kind === 'enum') {
				const selectedIndex = field.options.findIndex((option) => option.value === value);
				return (
					<S.ConfigSelect
						value={String(selectedIndex >= 0 ? selectedIndex : 0)}
						onChange={(event) => {
							const option = field.options[Number(event.target.value)];
							if (option) {
								onChange(option.value);
							}
						}}
					>
						{field.options.map((option, index) => (
							<option key={`${typeof option.value}:${String(option.value)}`} value={String(index)}>
								{option.label}
							</option>
						))}
					</S.ConfigSelect>
				);
			}
			if (field.kind === 'number') {
				return (
					<S.ConfigInput
						type="number"
						value={value === null ? '' : String(value)}
						onChange={(event) => onChange(Number(event.target.value) || 0)}
					/>
				);
			}
				if (field.kind === 'string') {
					return (
						<S.ConfigInput
							type="text"
							value={value === null ? '' : String(value)}
							onChange={(event) => onChange(event.target.value)}
						/>
					);
			}
			// info unsupported 形态由上层直接走对象编辑器回落，不在此渲染
			return <S.Muted>{t('extensions.configuration.unsupported')}</S.Muted>;
		},
		[t]
	);

	/** 无扩展声明配置时不渲染区块（避免设置页出现空壳卡片） */
	const hasAny = useMemo(() => contributions.length > 0, [contributions]);
	if (!loading && !hasAny && !error) {
		return null;
	}

	return (
		<S.Card data-testid="settings-extension-configuration-card" ref={attachRoot}>
			<S.CardHead>
				<S.Title>{t('extensions.configuration.title')}</S.Title>
				<S.Muted>{t('extensions.configuration.hint')}</S.Muted>
			</S.CardHead>
			{error ? <S.ErrorText>{error}</S.ErrorText> : null}
			{loading && contributions.length === 0 ? (
				<S.Muted>{t('extensions.loading')}</S.Muted>
			) : (
				<S.ExtList>
					{contributions.map((contribution) => {
						/** 展示名：displayName 优先，回落声明标题，再回落扩展 id */
						const displayName = contribution.displayName ?? contribution.title ?? contribution.extensionId;
						/** logo 地址（icon 声明存在时经按需端点取字节） */
						const iconUrl = contribution.icon ? extensionAssetUrl(contribution.extensionId, contribution.icon) : null;
						/** 配置项数 */
						const propertyCount = Object.keys(contribution.properties).length;
						return (
							<S.ExtRow
								key={contribution.extensionId}
								onClick={() => openEditor(contribution)}
								data-testid={`ext-config-row-${contribution.extensionId}`}
							>
								<S.ExtIcon aria-hidden>
									{iconUrl ? (
										<S.ExtIconImg
											src={iconUrl}
											alt=""
											onError={(event) => {
												// info logo 加载失败回落字母头像（清单写错/文件缺失时不留破图）
												event.currentTarget.style.display = 'none';
											}}
										/>
									) : (
										displayName.charAt(0).toUpperCase()
									)}
								</S.ExtIcon>
								<S.ExtInfo>
									<S.ExtName>{displayName}</S.ExtName>
									<S.ExtMeta>
										{t('extensions.configuration.itemCount', { count: propertyCount })} · v{contribution.version}
									</S.ExtMeta>
								</S.ExtInfo>
								<S.ExtChevron aria-hidden>›</S.ExtChevron>
							</S.ExtRow>
						);
					})}
				</S.ExtList>
			)}
			{/* info 扩展配置弹框：统一保存按钮；挂载到设置浮层根避免被裁剪 */}
			<SettingsOverlayModal
				open={openId !== null}
				title={activeContribution ? (activeContribution.displayName ?? activeContribution.title) : null}
				onClose={requestCloseEditor}
				width={720}
				getContainer={containerEl ?? false}
				closable={!saving}
				maskClosable={!saving}
				keyboard={!saving}
				footer={
					<S.ModalFooter>
						<S.Muted>{activeContribution?.extensionId}</S.Muted>
						<S.FooterActions>
							<S.ActionButton onClick={requestCloseEditor} disabled={saving}>
								{t('extensions.cancel')}
							</S.ActionButton>
							<S.ActionButton $variant="primary" onClick={() => void saveDraft()} disabled={saving}>
								{saving ? t('extensions.host.saving') : t('extensions.host.save')}
							</S.ActionButton>
						</S.FooterActions>
					</S.ModalFooter>
				}
			>
				<S.ConfigList>
					{activeContribution
						? Object.entries(activeContribution.properties).map(([key, schema]) => {
								const field = configurationFieldOf(schema);
								const current = draft[key] !== undefined ? draft[key] : fallbackConfigurationValue(schema);
								const label = readConfigurationTitle(schema, key);
								return (
									<S.ConfigItem key={key}>
										<S.ConfigLabel>{label}</S.ConfigLabel>
										{typeof schema === 'object' && schema !== null && 'description' in schema ? (
											<S.ConfigDesc>{String((schema as Record<string, unknown>).description)}</S.ConfigDesc>
										) : null}
										{field.kind === 'unsupported' ? (
											<ExtensionConfigObjectEditor
												schema={schema}
												value={current}
												onChange={(next) => updateDraftValue(key, next)}
												readonlyJsonText={JSON.stringify(current, null, 2)}
												fallbackHint={t('extensions.configuration.fallbackHint')}
												renderScalarControl={renderScalarControl}
											/>
										) : (
											renderScalarControl(field, current, (next) =>
												updateDraftValue(key, next)
											)
										)}
									</S.ConfigItem>
								);
							})
						: null}
				</S.ConfigList>
			</SettingsOverlayModal>
		</S.Card>
	);
}
