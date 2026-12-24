/**
 * PluginConfigModal — 插件配置表单弹窗（Schemastery 字段元数据驱动）。
 *
 * 行为：
 *   1. 打开时拉取后端字段元数据与已保存值（已合并默认值）
 *   2. 按字段类型渲染控件（boolean/string/number/enum/array/object）
 *   3. 保存期间按钮 loading；后端校验失败展示错误且不关闭弹窗
 *
 * 样式：复用 yuna 主题共享类与 --void-* 令牌，无内联样式。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Input, InputNumber, Switch } from 'antd';
import { useI18n } from '../../../i18n';
import { EditorThemeModal } from '../../common/editorThemeModal.styles';
import { VoidSelect } from '../../common/VoidSelect';
import { PluginSlotOutlet } from '../../../extensions/PluginSlotOutlet';
import { buildBundleDetailOwner } from '../../../utils/pluginDetailSubject';
import type { PluginDetailOwnerProps } from '../../../types/pluginDetailTypes';
import { DshAuxiliaryTaskModels } from './DshAuxiliaryTaskModels';

/** 平台 shell 类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 后端配置字段元数据（与服务端 PluginConfigField 对应） */
export interface PluginConfigFieldView {
	/** 字段键 */
	key: string;
	/** 控件类型 */
	type: 'boolean' | 'string' | 'number' | 'enum' | 'array' | 'object' | 'unknown';
	/** 展示标题 */
	title: string;
	/** 默认值 */
	defaultValue?: unknown;
	/** 描述 */
	description?: string;
	/** 是否必填 */
	required: boolean;
	/** enum 候选值 */
	enumValues?: unknown[];
	/** 数值下限 */
	min?: number;
	/** 数值上限 */
	max?: number;
	/** 是否敏感字段（只写输入，值不下发浏览器） */
	secret?: boolean;
	/** 是否 volatile 字段（热更新不重挂插件） */
	volatile?: boolean;
}

/** 一处被脱敏的敏感字段位置 */
interface RedactedSecretView {
	/** 路径 */
	path: string[];
	/** 是否已设置 */
	set: boolean;
}

/** 组件入参 */
export interface PluginConfigModalProps {
	/** 平台 shell */
	shell: ShellApi | null;
	/** 目标插件安装目录（null 表示关闭） */
	installDir: string | null;
	/** 插件展示名 */
	pluginName: string;
	/** 插件贡献键（官方 settings.section 登记归属；传入时详情槽位仅渲染该插件的贡献） */
	pluginId?: string | null;
	/** 详情槽位 owner props（官方 PluginDetailProps {subject}；缺省按插件包名构造 bundle 主体） */
	detailOwner?: PluginDetailOwnerProps | null;
	/** 保存成功回调 */
	onSaved?: () => void;
	/** 关闭回调（保存成功或用户取消都会触发） */
	onClose?: () => void;
}

/** 配置值类型（表单内部宽类型） */
type ConfigValues = Record<string, unknown>;

/** 读取配置值并转为字符串（控件输入用） */
function toInputText(value: unknown): string {
	if (value === undefined || value === null) {
		return '';
	}
	if (typeof value === 'string') {
		return value;
	}
	if (typeof value === 'number' || typeof value === 'boolean') {
		return String(value);
	}
	try {
		return JSON.stringify(value);
	} catch {
		return '';
	}
}

/** 插件配置弹窗 */
export function PluginConfigModal({
	shell,
	installDir,
	pluginName,
	pluginId,
	detailOwner,
	onSaved,
	onClose,
}: PluginConfigModalProps) {
	const { t } = useI18n();
	const [fields, setFields] = useState<PluginConfigFieldView[]>([]);
	const [values, setValues] = useState<ConfigValues>({});
	const [secrets, setSecrets] = useState<Record<string, boolean>>({});
	const [secretDrafts, setSecretDrafts] = useState<Record<string, string>>({});
	const [loading, setLoading] = useState(false);
	const [saving, setSaving] = useState(false);
	const [errors, setErrors] = useState<string[]>([]);

	const open = installDir != null;

	// info 打开时拉取字段元数据与当前配置
	useEffect(() => {
		if (!shell || !installDir) {
			return;
		}
		let cancelled = false;
		setLoading(true);
		setErrors([]);
		void (async () => {
			try {
				const result = (await shell.invoke('plugins:getConfig', { installDir })) as {
					ok?: boolean;
					error?: string;
					fields?: PluginConfigFieldView[];
					values?: ConfigValues;
					errors?: string[];
					secrets?: RedactedSecretView[];
				};
				if (cancelled) {
					return;
				}
				if (!result?.ok) {
					setErrors([result?.error ?? t('settings.plugins.config.loadFailed')]);
					setFields([]);
					setValues({});
					setSecrets({});
					setSecretDrafts({});
					return;
				}
				setFields(Array.isArray(result.fields) ? result.fields : []);
				setValues(result.values && typeof result.values === 'object' ? result.values : {});
				// info 敏感字段位置：只写输入框知道该槽位是否已有值
				const nextSecrets: Record<string, boolean> = {};
				for (const secret of Array.isArray(result.secrets) ? result.secrets : []) {
					if (secret.path.length === 1) {
						nextSecrets[secret.path[0]] = secret.set === true;
					}
				}
				setSecrets(nextSecrets);
				setSecretDrafts({});
				setErrors(Array.isArray(result.errors) ? result.errors : []);
			} catch (error) {
				if (!cancelled) {
					setErrors([error instanceof Error ? error.message : t('settings.plugins.config.loadFailed')]);
				}
			} finally {
				if (!cancelled) {
					setLoading(false);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [installDir, shell, t]);

	/** 更新单字段值 */
	const updateValue = useCallback((key: string, next: unknown) => {
		setValues((prev) => ({ ...prev, [key]: next }));
	}, []);

	/** 提交保存 */
	const handleSave = useCallback(async () => {
		if (!shell || !installDir) {
			return;
		}
		setSaving(true);
		setErrors([]);
		try {
			// info 敏感字段只提交已重述的新值（空串视为未修改，宿主保留原 secret）
			const submitValues: ConfigValues = { ...values };
			for (const field of fields) {
				if (field.secret !== true) {
					continue;
				}
				const draft = secretDrafts[field.key] ?? '';
				if (draft !== '') {
					submitValues[field.key] = draft;
				} else if (!Object.hasOwn(values, field.key)) {
					delete submitValues[field.key];
				}
			}
			const result = (await shell.invoke('plugins:saveConfig', { installDir, config: submitValues })) as {
				ok?: boolean;
				error?: string;
				errors?: string[];
				values?: ConfigValues;
			};
			if (!result?.ok) {
				setErrors(
					Array.isArray(result?.errors) && result.errors.length > 0
						? result.errors
						: [result?.error ?? t('settings.plugins.config.saveFailed')]
				);
				return;
			}
			if (result.values && typeof result.values === 'object') {
				setValues(result.values);
			}
			// info 保存成功后清空只写输入，并重新标记 secret 槽位已有值
			setSecretDrafts({});
			setSecrets((prev) => {
				const next = { ...prev };
				for (const field of fields) {
					if (field.secret === true && (secretDrafts[field.key] ?? '') !== '') {
						next[field.key] = true;
					}
				}
				return next;
			});
			onSaved?.();
			onClose?.();
		} catch (error) {
			setErrors([error instanceof Error ? error.message : t('settings.plugins.config.saveFailed')]);
		} finally {
			setSaving(false);
		}
	}, [fields, installDir, onClose, onSaved, secretDrafts, shell, t, values]);

	/** enum 选项（字符串化以兼容非字符串候选值） */
	const renderField = useCallback(
		(field: PluginConfigFieldView) => {
			const raw = values[field.key];
			// info 敏感字段：只写密码框，不回显已保存值
			if (field.secret === true) {
				return (
					<div key={field.key} className="ref-settings-field ref-settings-plugins-config-field">
						<span className="ref-settings-plugins-config-label">
							{field.title}
							{secrets[field.key] ? <em className="ref-settings-plugins-config-required">*</em> : null}
						</span>
						<Input.Password
							value={secretDrafts[field.key] ?? ''}
							placeholder={secrets[field.key] ? t('settings.plugins.config.secretSet') : t('settings.plugins.config.secretUnset')}
							onChange={(event) =>
								setSecretDrafts((prev) => ({ ...prev, [field.key]: event.target.value }))
							}
							aria-label={field.title}
							autoComplete="off"
						/>
						{field.description ? (
							<span className="ref-settings-plugins-config-desc">{field.description}</span>
						) : null}
					</div>
				);
			}
			if (field.type === 'boolean') {
				return (
					<div key={field.key} className="ref-settings-field ref-settings-plugins-config-field">
						<span className="ref-settings-plugins-config-label">
							{field.title}
							{field.required ? <em className="ref-settings-plugins-config-required">*</em> : null}
						</span>
						<Switch
							checked={raw === true}
							onChange={(checked) => updateValue(field.key, checked)}
							aria-label={field.title}
						/>
						{field.description ? (
							<span className="ref-settings-plugins-config-desc">{field.description}</span>
						) : null}
					</div>
				);
			}
			if (field.type === 'enum' && Array.isArray(field.enumValues) && field.enumValues.length > 0) {
				const options = field.enumValues.map((option) => ({
					value: String(option),
					label: String(option),
				}));
				return (
					<div key={field.key} className="ref-settings-field ref-settings-plugins-config-field">
						<span className="ref-settings-plugins-config-label">
							{field.title}
							{field.required ? <em className="ref-settings-plugins-config-required">*</em> : null}
						</span>
						<VoidSelect
							ariaLabel={field.title}
							value={toInputText(raw)}
							// info 回写时还原原始候选类型（数值 union 不能以字符串提交，否则校验必失败）
							onChange={(next) => {
								const matched = field.enumValues?.find((option) => String(option) === next);
								updateValue(field.key, matched !== undefined ? matched : next);
							}}
							options={options}
						/>
						{field.description ? (
							<span className="ref-settings-plugins-config-desc">{field.description}</span>
						) : null}
					</div>
				);
			}
			if (field.type === 'number') {
				return (
					<div key={field.key} className="ref-settings-field ref-settings-plugins-config-field">
						<span className="ref-settings-plugins-config-label">
							{field.title}
							{field.required ? <em className="ref-settings-plugins-config-required">*</em> : null}
						</span>
						<InputNumber
							value={typeof raw === 'number' ? raw : undefined}
							min={field.min}
							max={field.max}
							className="ref-settings-plugins-config-input"
							onChange={(next) => updateValue(field.key, typeof next === 'number' ? next : undefined)}
							aria-label={field.title}
						/>
						{field.description ? (
							<span className="ref-settings-plugins-config-desc">{field.description}</span>
						) : null}
					</div>
				);
			}
			// info string/array/object/unknown 统一按文本编辑：复合类型要求合法 JSON
			const isComposite = field.type === 'array' || field.type === 'object' || field.type === 'unknown';
			return (
				<div key={field.key} className="ref-settings-field ref-settings-plugins-config-field">
					<span className="ref-settings-plugins-config-label">
						{field.title}
						{field.required ? <em className="ref-settings-plugins-config-required">*</em> : null}
					</span>
					{isComposite ? (
						<Input.TextArea
							rows={3}
							value={toInputText(raw)}
							onChange={(event) => {
								const text = event.target.value;
								if (text.trim() === '') {
									updateValue(field.key, undefined);
									return;
								}
								try {
									updateValue(field.key, JSON.parse(text));
								} catch {
									// info 非法 JSON 不写入表单值，保留原始文本由用户修正
									updateValue(field.key, raw);
								}
							}}
						/>
					) : (
						<Input
							value={toInputText(raw)}
							onChange={(event) => updateValue(field.key, event.target.value)}
							aria-label={field.title}
						/>
					)}
					{field.description ? (
						<span className="ref-settings-plugins-config-desc">{field.description}</span>
					) : null}
				</div>
			);
		},
		[secretDrafts, secrets, t, updateValue, values]
	);

	// info 槽位上下文：详情槽位不绑定具体会话，工作区与工作流由插件自行按需取用
	const slotContext = useMemo(
		() => ({ threadId: null, workspaceRoot: null, activeWorkflowId: null, t }),
		[t],
	);
	// info 详情槽位 owner：官方 PluginDetailProps {subject}，缺省按当前插件构造 bundle 主体
	const resolvedDetailOwner = useMemo<PluginDetailOwnerProps>(
		() =>
			detailOwner ??
			buildBundleDetailOwner({
				pluginName: pluginName.trim() || pluginId || '',
				version: null,
				enabled: true,
			}),
		[detailOwner, pluginId, pluginName],
	);

	const body = useMemo(() => {
		if (loading) {
			return <p className="ref-settings-proxy-hint">{t('common.loading')}</p>;
		}
		if (fields.length === 0) {
			return <p className="ref-settings-proxy-hint">{t('settings.plugins.config.empty')}</p>;
		}
		return <div className="ref-settings-plugins-config-form">{fields.map((field) => renderField(field))}</div>;
	}, [fields, loading, renderField, t]);

	return (
		<EditorThemeModal
			open={open}
			title={t('settings.plugins.config.title', { name: pluginName })}
			cancelText={t('common.cancel')}
			okText={t('common.save')}
			confirmLoading={saving}
			okButtonProps={{ disabled: loading || fields.length === 0 }}
			// info 加宽到 720：插件 detail 槽位自带表单（label+控件同行布局）在 520 默认宽下
			//      被挤压成两行文字；加宽后单行放得下，仍不够宽时由容器换行约束兜底
			width={720}
			zIndex={12000}
			destroyOnHidden
			onOk={() => void handleSave()}
			onCancel={() => {
				// info 取消仅关闭弹窗，不触发 onSaved（避免无谓的面板重载）
				if (!saving) {
					onClose?.();
				}
			}}
		>
			{/* info 限高滚动容器：字段多的插件（十几个配置项）不再撑爆视口，错误区与详情槽位一并纳入 */}
			<div className="ref-settings-plugins-config-scroll">
				{/* info 官方 plugins.detail.actions 宿主表面：详情页头部操作控件（由插件按 subject 自行决定是否渲染） */}
				<PluginSlotOutlet
					slotId="settings.plugins.detailActions"
					context={slotContext}
					owner={resolvedDetailOwner}
				/>
				{errors.length > 0 ? (
					<div className="ref-settings-plugins-inline-error" role="alert">
						{errors.join('；')}
					</div>
				) : null}
				{body}
				{/* info 官方插件任务模型设置区：由官方客户端 bundle 在本仓 Yuna 详情内渲染 */}
				<PluginSlotOutlet
					slotId="plugins.bundle.settings"
					context={slotContext}
					owner={resolvedDetailOwner}
				/>
				{/* info 任务模型设置（Yuna 原生等价实现；官方槽位有贡献时自行让位） */}
				<DshAuxiliaryTaskModels shell={shell} installDir={installDir ?? undefined} />
				{/* info 官方 plugins.detail.section 宿主表面：详情页正文之后的插件扩展分区（不按插件过滤，条目按 subject 认领） */}
				<PluginSlotOutlet
					slotId="plugins.detail.section"
					context={slotContext}
					owner={resolvedDetailOwner}
				/>
				{/* info 插件详情槽位（= 官方 settings.section 分区页，登录/账号配置所在）：
				        传插件贡献键时仅渲染该插件的分区页（官方设置分区按注册归属呈现） */}
				<PluginSlotOutlet slotId="settings.plugins.detail" context={slotContext} pluginId={pluginId ?? undefined} />
			</div>
		</EditorThemeModal>
	);
}
