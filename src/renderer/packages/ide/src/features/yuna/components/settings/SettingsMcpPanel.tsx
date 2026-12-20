/**
 * MCP (Model Context Protocol) 设置面板
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { hasPlatformElectron } from '../../mock/yunaShellMock';
import { formatMcpCommandPreview, serializeMcpArgs, serializeMcpKeyValueEntries } from '../../utils/mcpFormUtils';
import {
	collectMcpConflicts,
	resolveMcpScopeKey,
	resolveMcpScopeKind,
	resolveMcpSourceKey,
	resolveMcpSourceKind,
	type McpConflictInfo,
	type McpServerSection,
} from './mcpServerMeta';
import { SettingsMcpJsonEditor } from './SettingsMcpJsonEditor';
import { PluginSlotOutlet } from '../../extensions/PluginSlotOutlet';
import { SettingsMcpAutonomyCard } from './SettingsMcpAutonomyCard';
import { McpServerToolsSection, type McpToolTogglePatch } from './McpServerToolsSection';
import { SettingsOverlayDrawer, SettingsOverlayModal, settingsOverlayConfirm } from './SettingsOverlayShells';
import { McpServerAuthActions } from './McpServerAuthActions';
import { McpServerMetricsBadges } from './McpServerMetricsBadges';
import { McpWizardReview, McpWizardStageBar } from './McpWizardChrome';
import { MCP_WIZARD_PHASES, isMcpWizardStepValid } from './mcpWizardModel';
import { VoidSelect } from '../common/VoidSelect';
import type { McpServerConfig, McpServerStatus, McpServerTemplate } from '../../types/mcpTypes';
import { MCP_SERVER_TEMPLATES } from '../../types/mcpTypes';
import type { PluginRuntimeState } from '../../types/pluginRuntimeTypes';

type PluginMcpOverrideMap = Record<string, { enabled?: boolean; autoStart?: boolean }>;
type DisplayMcpStatus = Exclude<McpServerStatus['status'], 'disconnected'>;

// info 空工具列表稳定引用，避免每次渲染生成新数组触发工具开关状态重建
const EMPTY_TOOL_LIST: string[] = [];

// info 宿主继承 server 是否允许编辑工具级开关（内置与插件来源为只读）
function canEditHostServerTools(config: McpServerConfig): boolean {
	return (
		config.isBuiltin !== true &&
		config.source !== 'builtin' &&
		config.source !== 'plugin' &&
		config.pluginSourceName === undefined &&
		!config.id.startsWith('plugin-mcp:')
	);
}

function newId(): string {
	return globalThis.crypto?.randomUUID?.() ?? `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function IconPlus({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M12 5v14M5 12h14" strokeLinecap="round" />
		</svg>
	);
}

function IconTrash({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6" strokeLinecap="round" />
		</svg>
	);
}

function IconPlay({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M5 3l14 9-14 9V3z" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconStop({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<rect x="6" y="6" width="12" height="12" rx="1" />
		</svg>
	);
}

function IconRefresh({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M1 4v6h6M23 20v-6h-6" strokeLinecap="round" />
			<path d="M20.49 9A9 9 0 005.64 5.64L1 10M3.51 15A9 9 0 0018.36 18.36L23 14" strokeLinecap="round" />
		</svg>
	);
}

function IconChevronDown({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M6 9l6 6 6-6" strokeLinecap="round" />
		</svg>
	);
}

function IconChevronRight({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M9 18l6-6-6-6" strokeLinecap="round" />
		</svg>
	);
}

function IconCheck({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M5 12l5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconShieldCheck({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M12 3l7 3v5c0 4.5-3 7.5-7 10-4-2.5-7-5.5-7-10V6l7-3z" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M9 12l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconAlert({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="12" cy="12" r="10" />
			<path d="M12 8v4M12 16h.01" strokeLinecap="round" />
		</svg>
	);
}

function IconPlug({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M12 22v-6M9 8V2M15 8V2M12 16a4 4 0 00-4-4V8h8v4a4 4 0 00-4 4z" strokeLinecap="round" />
		</svg>
	);
}

function StatusBadge({ status, error }: { status: DisplayMcpStatus; error?: string }) {
	const { t } = useI18n();
	
	const statusClass = {
		not_started: 'ref-mcp-status--not-started',
		connected: 'ref-mcp-status--connected',
		connecting: 'ref-mcp-status--connecting',
		stopped: 'ref-mcp-status--stopped',
		error: 'ref-mcp-status--error',
		disabled: 'ref-mcp-status--disabled',
	}[status];
	
	const statusText = {
		not_started: t('mcp.status.notStarted'),
		connected: t('mcp.status.connected'),
		connecting: t('mcp.status.connecting'),
		stopped: t('mcp.status.stopped'),
		error: t('mcp.status.error'),
		disabled: t('mcp.status.disabled'),
	}[status];
	
	return (
		<span className={`ref-mcp-status ${statusClass}`} title={error}>
			{status === 'connected' ? <IconCheck /> : status === 'error' ? <IconAlert /> : null}
			<span>{statusText}</span>
		</span>
	);
}

type McpServerEditFormProps = {
	config: McpServerConfig;
	onChange: (config: McpServerConfig) => void;
	onSave: () => void;
	onCancel: () => void;
	onDelete?: () => void;
	isNew: boolean;
	/** 新建服务器时分步向导（阶段条 + 审查摘要）；编辑既有服务器保持平铺表单 */
	wizard?: boolean;
	/** 保存请求进行中（禁用表单动作按钮防止重复提交） */
	isSaving?: boolean;
	/** 删除请求进行中（禁用删除按钮防止重复提交） */
	isDeleting?: boolean;
};

type DraftArgEntry = {
	id: string;
	value: string;
};

type DraftKeyValueEntry = {
	id: string;
	key: string;
	value: string;
};

const MCP_ARG_PLACEHOLDERS = ['-y', '@modelcontextprotocol/server-filesystem', 'D:\\workspace'];
const MCP_STDIO_EXAMPLE = {
	command: 'npx',
	args: ['-y', '@modelcontextprotocol/server-filesystem', 'D:\\YourProject'],
};

function createDraftArgEntries(args: readonly string[] | undefined): DraftArgEntry[] {
	return (args ?? []).map((value) => ({ id: newId(), value }));
}

function createDraftKeyValueEntries(entries: Record<string, string> | undefined): DraftKeyValueEntry[] {
	return Object.entries(entries ?? {}).map(([key, value]) => ({ id: newId(), key, value }));
}

export function McpServerEditForm({ config, onChange, onSave, onCancel, onDelete, isNew, wizard = false, isSaving = false, isDeleting = false }: McpServerEditFormProps) {
	const { t } = useI18n();
	
	const [showEnv, setShowEnv] = useState(false);
	const [showHeaders, setShowHeaders] = useState(false);
	// 新建向导当前步索引（仅 wizard 模式生效）
	const [wizardStep, setWizardStep] = useState(0);
	const [argEntries, setArgEntries] = useState<DraftArgEntry[]>(() => createDraftArgEntries(config.args));
	const [envEntries, setEnvEntries] = useState<DraftKeyValueEntry[]>(() => createDraftKeyValueEntries(config.env));
	const [headerEntries, setHeaderEntries] = useState<DraftKeyValueEntry[]>(() => createDraftKeyValueEntries(config.headers));

	// 记录当前草稿对应的服务器 id，用于判断是否切换了服务器
	const loadedConfigIdRef = useRef(config.id);

	useEffect(() => {
		// 仅在切换到不同服务器时重置草稿，避免同一条目字段更新（编辑中）触发重置
		if (loadedConfigIdRef.current === config.id) {
			return;
		}
		loadedConfigIdRef.current = config.id;
		setWizardStep(0);
		setArgEntries(createDraftArgEntries(config.args));
		const nextEnvEntries = createDraftKeyValueEntries(config.env);
		const nextHeaderEntries = createDraftKeyValueEntries(config.headers);
		setEnvEntries(nextEnvEntries);
		setHeaderEntries(nextHeaderEntries);
		setShowEnv(nextEnvEntries.length > 0);
		setShowHeaders(nextHeaderEntries.length > 0);
	}, [config.id, config.args, config.env, config.headers]);

	const commitArgs = useCallback(
		(nextEntries: DraftArgEntry[]) => {
			setArgEntries(nextEntries);
			onChange({ ...config, args: serializeMcpArgs(nextEntries.map((entry) => entry.value)) });
		},
		[config, onChange]
	);

	const commitEnvEntries = useCallback(
		(nextEntries: DraftKeyValueEntry[]) => {
			setEnvEntries(nextEntries);
			onChange({
				...config,
				env: serializeMcpKeyValueEntries(nextEntries.map(({ key, value }) => ({ key, value }))),
			});
		},
		[config, onChange]
	);

	const commitHeaderEntries = useCallback(
		(nextEntries: DraftKeyValueEntry[]) => {
			setHeaderEntries(nextEntries);
			onChange({
				...config,
				headers: serializeMcpKeyValueEntries(nextEntries.map(({ key, value }) => ({ key, value }))),
			});
		},
		[config, onChange]
	);

	const updateArg = useCallback(
		(idx: number, value: string) => {
			const nextEntries = [...argEntries];
			nextEntries[idx] = { ...nextEntries[idx], value };
			commitArgs(nextEntries);
		},
		[argEntries, commitArgs]
	);

	const addArgEntry = useCallback(() => {
		commitArgs([...argEntries, { id: newId(), value: '' }]);
	}, [argEntries, commitArgs]);

	const removeArgEntry = useCallback(
		(idx: number) => {
			commitArgs(argEntries.filter((_, i) => i !== idx));
		},
		[argEntries, commitArgs]
	);

	const updateEnv = useCallback(
		(idx: number, field: 'key' | 'value', val: string) => {
			const nextEntries = [...envEntries];
			nextEntries[idx] = { ...nextEntries[idx], [field]: val };
			commitEnvEntries(nextEntries);
		},
		[commitEnvEntries, envEntries]
	);

	const addEnvEntry = useCallback(() => {
		setShowEnv(true);
		commitEnvEntries([...envEntries, { id: newId(), key: '', value: '' }]);
	}, [commitEnvEntries, envEntries]);

	const removeEnvEntry = useCallback(
		(idx: number) => {
			commitEnvEntries(envEntries.filter((_, i) => i !== idx));
		},
		[commitEnvEntries, envEntries]
	);

	const updateHeader = useCallback(
		(idx: number, field: 'key' | 'value', val: string) => {
			const nextEntries = [...headerEntries];
			nextEntries[idx] = { ...nextEntries[idx], [field]: val };
			commitHeaderEntries(nextEntries);
		},
		[commitHeaderEntries, headerEntries]
	);

	const addHeaderEntry = useCallback(() => {
		setShowHeaders(true);
		commitHeaderEntries([...headerEntries, { id: newId(), key: '', value: '' }]);
	}, [commitHeaderEntries, headerEntries]);

	const removeHeaderEntry = useCallback(
		(idx: number) => {
			commitHeaderEntries(headerEntries.filter((_, i) => i !== idx));
		},
		[commitHeaderEntries, headerEntries]
	);

	const commandPreview = useMemo(() => {
		return formatMcpCommandPreview(config.command, argEntries.map((entry) => entry.value));
	}, [argEntries, config.command]);

	// 是否启用分步向导
	const wizardActive = wizard;
	// 向导最后一步索引
	const wizardLastStep = MCP_WIZARD_PHASES.length - 1;
	// 当前阶段标识（用于步骤标题与说明）
	const wizardPhase = MCP_WIZARD_PHASES[wizardStep] ?? MCP_WIZARD_PHASES[0];
	// 当前步是否可继续进入下一步
	const canGoNext = useMemo(
		() => !wizardActive || isMcpWizardStepValid(wizardStep, config),
		[wizardActive, wizardStep, config]
	);
	// 判断指定步内容是否可见（非向导模式恒可见）
	const isStepVisible = useCallback(
		(step: number) => !wizardActive || wizardStep === step,
		[wizardActive, wizardStep]
	);
	// 进入下一步
	const goNext = useCallback(() => {
		setWizardStep((prev) => Math.min(prev + 1, wizardLastStep));
	}, [wizardLastStep]);
	// 返回上一步（可修改已填内容）
	const goBack = useCallback(() => {
		setWizardStep((prev) => Math.max(prev - 1, 0));
	}, []);

	return (
		<div className="ref-mcp-edit-form">
			{wizardActive ? <McpWizardStageBar stepIndex={wizardStep} /> : null}

			{wizardActive ? (
				<div className="ref-mcp-wizard-step-head">
					<h4 className="ref-settings-agent-card-title">{t(`mcp.wizard.title.${wizardPhase}`)}</h4>
					<p className="ref-settings-agent-card-desc">{t(`mcp.wizard.desc.${wizardPhase}`)}</p>
				</div>
			) : null}

			{isStepVisible(0) ? (
				<>
					<div className="ref-mcp-edit-row">
						<label className="ref-mcp-edit-field">
							<span>{t('mcp.form.name')}</span>
							<input
								value={config.name}
								onChange={(e) => onChange({ ...config, name: e.target.value })}
								placeholder={t('mcp.form.namePlaceholder')}
							/>
						</label>
					</div>
					<div className="ref-mcp-edit-row">
						<label className="ref-mcp-edit-field ref-mcp-edit-field--inline">
							<span>{t('mcp.form.enabled')}</span>
							<input
								type="checkbox"
								checked={config.enabled}
								onChange={(e) => onChange({ ...config, enabled: e.target.checked })}
							/>
						</label>
						<label className="ref-mcp-edit-field ref-mcp-edit-field--inline">
							<span>{t('mcp.form.autoStart')}</span>
							<input
								type="checkbox"
								checked={config.autoStart ?? true}
								onChange={(e) => onChange({ ...config, autoStart: e.target.checked })}
							/>
						</label>
					</div>
				</>
			) : null}

			{isStepVisible(1) ? (
				<div className="ref-mcp-edit-row">
					<label className="ref-mcp-edit-field">
						<span>{t('mcp.form.transport')}</span>
						<VoidSelect
							ariaLabel={t('mcp.form.transport')}
							value={config.transport}
							onChange={(v) => onChange({ ...config, transport: v as 'stdio' | 'sse' | 'http' })}
							options={[
								{ value: 'stdio', label: t('mcp.transport.stdio') },
								{ value: 'sse', label: t('mcp.transport.sse') },
								{ value: 'http', label: t('mcp.transport.http') },
							]}
						/>
					</label>
				</div>
			) : null}

			{config.transport === 'stdio' ? (
				<>
					{isStepVisible(2) ? (
						<>
					<div className="ref-mcp-edit-row">
						<label className="ref-mcp-edit-field">
							<span>{t('mcp.form.command')}</span>
							<input
								value={config.command ?? ''}
								onChange={(e) => onChange({ ...config, command: e.target.value })}
								placeholder="npx"
							/>
						</label>
					</div>
					<div className="ref-mcp-edit-row">
						<div className="ref-mcp-edit-field">
							<div className="ref-mcp-edit-list-head">
								<span className="ref-mcp-edit-list-title">{t('mcp.form.args')}</span>
								{argEntries.length > 0 ? <span className="ref-mcp-edit-expand-count">{argEntries.length}</span> : null}
								<button
									type="button"
									className="ref-mcp-edit-add-small"
									onClick={addArgEntry}
									title={t('mcp.form.argsAdd')}
									aria-label={t('mcp.form.argsAdd')}
								>
									<IconPlus />
								</button>
							</div>
							<p className="ref-settings-field-hint ref-mcp-edit-help">{t('mcp.form.argsHint')}</p>
							<div className="ref-mcp-edit-example" aria-label={t('mcp.form.exampleTitle')}>
								<span className="ref-mcp-edit-example-title">{t('mcp.form.exampleTitle')}</span>
								<div className="ref-mcp-edit-example-row">
									<span className="ref-mcp-edit-example-label">{t('mcp.form.command')}</span>
									<code>{MCP_STDIO_EXAMPLE.command}</code>
								</div>
								{MCP_STDIO_EXAMPLE.args.map((arg, idx) => (
									<div key={`${arg}-${idx}`} className="ref-mcp-edit-example-row">
										<span className="ref-mcp-edit-example-label">{t('mcp.form.exampleArg', { index: idx + 1 })}</span>
										<code>{arg}</code>
									</div>
								))}
							</div>
							<div className="ref-mcp-edit-env-list">
								{argEntries.map((entry, idx) => (
									<div key={entry.id} className="ref-mcp-edit-env-row">
										<input
											value={entry.value}
											onChange={(e) => updateArg(idx, e.target.value)}
											placeholder={MCP_ARG_PLACEHOLDERS[idx] ?? t('mcp.form.argsItemPlaceholder')}
										/>
										<button
											type="button"
											className="ref-mcp-edit-env-remove"
											onClick={() => removeArgEntry(idx)}
											title={t('mcp.form.argsRemove')}
											aria-label={t('mcp.form.argsRemove')}
										>
											<IconTrash />
										</button>
									</div>
								))}
								{argEntries.length === 0 ? <p className="ref-mcp-edit-env-empty">{t('mcp.form.argsEmpty')}</p> : null}
							</div>
							{commandPreview ? (
								<div className="ref-mcp-edit-command-preview">
									<span className="ref-mcp-edit-command-preview-label">{t('mcp.form.commandPreview')}</span>
									<code>{commandPreview}</code>
								</div>
							) : null}
						</div>
					</div>
						</>
					) : null}

					{isStepVisible(3) ? (
					<div className="ref-mcp-edit-row">
						<div className="ref-mcp-edit-expand">
							<button
								type="button"
								className="ref-mcp-edit-expand-btn"
								onClick={() => setShowEnv(!showEnv)}
							>
								{showEnv ? <IconChevronDown /> : <IconChevronRight />}
								<span>{t('mcp.form.env')}</span>
								{envEntries.length > 0 ? <span className="ref-mcp-edit-expand-count">{envEntries.length}</span> : null}
							</button>
							<button
								type="button"
								className="ref-mcp-edit-add-small"
								onClick={addEnvEntry}
								title={t('mcp.form.envAdd')}
								aria-label={t('mcp.form.envAdd')}
							>
								<IconPlus />
							</button>
						</div>
						{showEnv ? (
							<div className="ref-mcp-edit-env-list">
								{envEntries.map((entry, idx) => (
									<div key={entry.id} className="ref-mcp-edit-env-row">
										<input
											value={entry.key}
											onChange={(e) => updateEnv(idx, 'key', e.target.value)}
											placeholder="API_KEY"
										/>
										<input
											value={entry.value}
											onChange={(e) => updateEnv(idx, 'value', e.target.value)}
											placeholder="your-api-key"
											type="password"
										/>
										<button
											type="button"
											className="ref-mcp-edit-env-remove"
											onClick={() => removeEnvEntry(idx)}
											title={t('mcp.form.envRemove')}
											aria-label={t('mcp.form.envRemove')}
										>
											<IconTrash />
										</button>
									</div>
								))}
								{envEntries.length === 0 ? (
									<p className="ref-mcp-edit-env-empty">{t('mcp.form.envEmpty')}</p>
								) : null}
							</div>
						) : null}
					</div>
					) : null}
				</>
			) : (
				<>
					{isStepVisible(2) ? (
					<div className="ref-mcp-edit-row">
						<label className="ref-mcp-edit-field">
							<span>{t('mcp.form.url')}</span>
							<input
								value={config.url ?? ''}
								onChange={(e) => onChange({ ...config, url: e.target.value })}
								placeholder={
									config.transport === 'http'
										? 'http://localhost:8080/mcp'
										: 'http://localhost:8080/sse'
								}
							/>
						</label>
					</div>
					) : null}
					{isStepVisible(3) ? (
					<div className="ref-mcp-edit-row">
						<div className="ref-mcp-edit-expand">
							<button
								type="button"
								className="ref-mcp-edit-expand-btn"
								onClick={() => setShowHeaders(!showHeaders)}
							>
								{showHeaders ? <IconChevronDown /> : <IconChevronRight />}
								<span>{t('mcp.form.headers')}</span>
								{headerEntries.length > 0 ? <span className="ref-mcp-edit-expand-count">{headerEntries.length}</span> : null}
							</button>
							<button
								type="button"
								className="ref-mcp-edit-add-small"
								onClick={addHeaderEntry}
								title={t('mcp.form.headersAdd')}
								aria-label={t('mcp.form.headersAdd')}
							>
								<IconPlus />
							</button>
						</div>
						{showHeaders ? (
							<div className="ref-mcp-edit-env-list">
								{headerEntries.map((entry, idx) => (
									<div key={entry.id} className="ref-mcp-edit-env-row">
										<input
											value={entry.key}
											onChange={(e) => updateHeader(idx, 'key', e.target.value)}
											placeholder="Authorization"
										/>
										<input
											value={entry.value}
											onChange={(e) => updateHeader(idx, 'value', e.target.value)}
											placeholder="Bearer xxx"
										/>
										<button
											type="button"
											className="ref-mcp-edit-env-remove"
											onClick={() => removeHeaderEntry(idx)}
											title={t('mcp.form.headersRemove')}
											aria-label={t('mcp.form.headersRemove')}
										>
											<IconTrash />
										</button>
									</div>
								))}
								{headerEntries.length === 0 ? (
									<p className="ref-mcp-edit-env-empty">{t('mcp.form.headersEmpty')}</p>
								) : null}
							</div>
						) : null}
					</div>
					) : null}
				</>
			)}
			
			{isStepVisible(4) ? (
				<>
			<div className="ref-mcp-edit-row">
				<label className="ref-mcp-edit-field">
					<span>{t('mcp.form.timeout')}</span>
					<span className="ref-mcp-edit-inline-value">
						<input
							type="number"
							value={config.timeout ?? 30000}
							onChange={(e) => onChange({ ...config, timeout: Number(e.target.value) || 30000 })}
							min={5000}
							max={300000}
							step={1000}
						/>
						<span className="ref-mcp-edit-unit">ms</span>
					</span>
				</label>
			</div>
				</>
			) : null}
			
			{wizardActive ? (
				<>
					{wizardStep === wizardLastStep ? <McpWizardReview config={config} /> : null}
					<div className="ref-mcp-edit-actions ref-mcp-wizard-actions">
						<button type="button" className="ref-mcp-edit-cancel" onClick={onCancel} disabled={isSaving || isDeleting}>
							{t('common.cancel')}
						</button>
						<button
							type="button"
							className="ref-mcp-edit-cancel"
							onClick={goBack}
							disabled={isSaving || wizardStep === 0}
						>
							{t('mcp.wizard.back')}
						</button>
						{wizardStep === wizardLastStep ? (
							<button
								type="button"
								className="ref-mcp-edit-save ref-mcp-wizard-primary"
								onClick={onSave}
								disabled={isSaving || isDeleting}
								aria-busy={isSaving}
							>
								{isSaving ? t('extensions.host.saving') : t('common.save')}
							</button>
						) : (
							<button
								type="button"
								className="ref-mcp-edit-save ref-mcp-wizard-primary"
								onClick={goNext}
								disabled={!canGoNext}
							>
								{t('mcp.wizard.next')}
							</button>
						)}
					</div>
				</>
			) : (
			<div className="ref-mcp-edit-actions">
				<button type="button" className="ref-mcp-edit-save" onClick={onSave} disabled={isSaving} aria-busy={isSaving}>
					{isSaving ? t('extensions.host.saving') : t('common.save')}
				</button>
				<button type="button" className="ref-mcp-edit-cancel" onClick={onCancel} disabled={isSaving || isDeleting}>
					{t('common.cancel')}
				</button>
				{!isNew && onDelete ? (
					<button
						type="button"
						className="ref-mcp-edit-delete"
						onClick={onDelete}
						disabled={isSaving || isDeleting}
						aria-busy={isDeleting}
					>
						<IconTrash />
						<span>{isDeleting ? t('mcp.action.pending') : t('common.delete')}</span>
					</button>
				) : null}
			</div>
			)}
		</div>
	);
}

type McpServerRowProps = {
	config: McpServerConfig;
	status: McpServerStatus | null;
	/** 启停按钮：不提供时隐藏（继承 server 运行时由宿主管理，不暴露启停） */
	onStart?: () => void;
	onStop?: () => void;
	onRestart?: () => void;
	/** 停止/错误态恢复入口（继承 server 用：内置=按需启用，用户=重试连接） */
	onResume?: () => void;
	/** 停止/错误态重试按钮（内置 server 不提供：内置走按需启用语义） */
	onRetry?: () => void;
	onToggleEnabled?: (next: boolean) => void;
	toggleBusy?: boolean;
	onEdit?: () => void;
	onDelete?: () => void;
	readOnly?: boolean;
	pendingAction?: 'start' | 'stop' | 'restart';
	actionError?: string | null;
	/** 删除请求进行中（禁用行删除按钮防重复提交） */
	deleteBusy?: boolean;
	/** 授权治理入口（远程 server 展示；缺失时不渲染） */
	authActions?: ReactNode;
	/** 信任入口（未信任的 stdio server 展示；缺失时不渲染） */
	onTrust?: () => void;
	/** 信任请求进行中（禁用按钮防重复提交） */
	trustBusy?: boolean;
	/** 面板分区：IDE 专属 / 宿主继承 / 插件提供 */
	section: McpServerSection;
	/** 同名冲突同伴（缺失表示无冲突） */
	conflict?: McpConflictInfo;
	/** 工具级开关是否可编辑（内置/插件/只读 server 为 false） */
	toolsEditable?: boolean;
	/** 工具级开关持久化回调，失败时抛出以触发回滚 */
	onToggleTools?: (patch: McpToolTogglePatch) => Promise<void>;
};

function deriveDisplayMcpStatus(
	config: McpServerConfig,
	status: McpServerStatus | null,
	pendingAction?: 'start' | 'stop' | 'restart'
): DisplayMcpStatus {
	if (pendingAction === 'start' || pendingAction === 'restart') {
		return 'connecting';
	}
	if (pendingAction === 'stop') {
		return 'stopped';
	}
	if (!config.enabled) {
		return 'disabled';
	}
	if (!status) {
		return 'not_started';
	}
	switch (status.status) {
		case 'connected':
		case 'connecting':
		case 'error':
		case 'disabled':
		case 'not_started':
		case 'stopped':
			return status.status;
		case 'disconnected':
		default:
			return 'stopped';
	}
}

function McpServerRow({
	config,
	status,
	onEdit,
	onStart,
	onStop,
	onRestart,
	onResume,
	onRetry,
	onToggleEnabled,
	toggleBusy = false,
	onDelete,
	readOnly = false,
	pendingAction,
	actionError,
	deleteBusy = false,
	authActions,
	section,
	conflict,
	toolsEditable = false,
	onToggleTools,
	onTrust,
	trustBusy = false,
}: McpServerRowProps) {
	const { t } = useI18n();
	// info 冲突详情展开态（徽标点击切换，默认收起）
	const [showConflict, setShowConflict] = useState(false);
	
	const currentStatus = deriveDisplayMcpStatus(config, status, pendingAction);
	const tools = status?.tools ?? [];
	const sourceKind = resolveMcpSourceKind(config);
	const scopeKind = resolveMcpScopeKind(config, section);
	
	return (
		<div className={`ref-mcp-server-row ${config.enabled ? '' : 'ref-mcp-server-row--disabled'}`}>
			<div className="ref-mcp-server-head">
				<div className="ref-mcp-server-info">
					<span className="ref-mcp-server-name">{config.name}</span>
					<span
						className="ref-mcp-server-badge ref-mcp-server-badge--source"
						title={`${t('mcp.source.label')}: ${config.pluginSourceName ?? t(resolveMcpSourceKey(sourceKind))}`}
					>
						{config.pluginSourceName ?? t(resolveMcpSourceKey(sourceKind))}
					</span>
					<span
						className="ref-mcp-server-badge ref-mcp-server-badge--scope"
						title={`${t('mcp.scope.label')}: ${t(resolveMcpScopeKey(scopeKind))}`}
					>
						{t(resolveMcpScopeKey(scopeKind))}
					</span>
					{conflict ? (
						<button
							type="button"
							className="ref-mcp-server-badge ref-mcp-server-badge--conflict"
							onClick={() => setShowConflict((prev) => !prev)}
							aria-expanded={showConflict}
							title={t('mcp.conflict.badge')}
						>
							<IconAlert />
							<span>{t('mcp.conflict.badge')}</span>
						</button>
					) : null}
					<span className="ref-mcp-server-transport">
						<IconPlug />
						<span>{config.transport}</span>
					</span>
					<McpServerMetricsBadges metrics={status?.toolMetrics} />
					<StatusBadge status={currentStatus} error={status?.error} />
				</div>
				<div className="ref-mcp-server-actions">
					{onToggleEnabled ? (
						<label className="ref-mcp-server-toggle" title={t('mcp.form.enabled')}>
							<input
								type="checkbox"
								checked={config.enabled}
								disabled={toggleBusy || !!pendingAction}
								onChange={(e) => onToggleEnabled(e.target.checked)}
							/>
							<span>{t('mcp.form.enabled')}</span>
						</label>
					) : null}
					{onTrust ? (
						<button
							type="button"
							className="ref-mcp-server-action"
							onClick={onTrust}
							disabled={trustBusy}
							aria-busy={trustBusy}
							aria-label={trustBusy ? t('mcp.action.pending') : t('mcp.action.trust')}
							title={trustBusy ? t('mcp.action.pending') : t('mcp.action.trust')}
						>
							<IconShieldCheck />
						</button>
					) : null}
					{config.enabled && !pendingAction && onStart && onStop && onRestart
						? currentStatus === 'connected' ? (
								<>
									<button type="button" className="ref-mcp-server-action" onClick={onStop} title={t('mcp.action.stop')}>
										<IconStop />
									</button>
									<button type="button" className="ref-mcp-server-action" onClick={onRestart} title={t('mcp.action.restart')}>
										<IconRefresh />
									</button>
								</>
							) : currentStatus === 'connecting' ? (
								<button type="button" className="ref-mcp-server-action" onClick={onStop} title={t('mcp.action.stop')}>
									<IconStop />
								</button>
							) : currentStatus === 'disabled' ? null : (
								<button type="button" className="ref-mcp-server-action" onClick={onStart} title={t('mcp.action.start')}>
									<IconPlay />
								</button>
							)
						: null}
					{/* info 停止/错误态恢复入口：优先 onResume（继承 server：内置=按需启用/用户=重试），其次 onRetry */}
					{config.enabled && !pendingAction && (onResume || onRetry) && !onStart
						? currentStatus === 'connected' || currentStatus === 'connecting' || currentStatus === 'disabled' ? null : (
							<button
								type="button"
								className="ref-mcp-server-action"
								onClick={onResume ?? onRetry}
								title={t('mcp.action.retry')}
							>
								<IconPlay />
							</button>
						)
						: null}
					{!readOnly && onEdit ? (
						<button type="button" className="ref-mcp-server-action" onClick={onEdit} title={t('mcp.action.edit')}>
							<IconGear />
						</button>
					) : null}
					{!readOnly && onDelete ? (
						<button
							type="button"
							className="ref-mcp-server-action ref-mcp-server-action--delete"
							onClick={onDelete}
							disabled={deleteBusy}
							aria-busy={deleteBusy}
							title={deleteBusy ? t('mcp.action.pending') : t('common.delete')}
						>
							<IconTrash />
						</button>
					) : null}
				</div>
			</div>

			{authActions ? <div className="ref-mcp-server-auth-slot">{authActions}</div> : null}

			{actionError ? (
				<div className="ref-mcp-server-error">
					<IconAlert />
					<span>{actionError}</span>
				</div>
			) : null}

			{conflict && showConflict ? (
				<div className="ref-mcp-server-conflict">
					<span className="ref-mcp-server-conflict-title">{t('mcp.conflict.title')}</span>
					<p className="ref-mcp-server-conflict-hint">
						{t('mcp.conflict.hint', { count: conflict.peers.length })}
					</p>
					<ul className="ref-mcp-server-conflict-list">
						{conflict.peers.map((peer) => (
							<li key={peer.key} className="ref-mcp-server-conflict-item">
								<span className="ref-mcp-server-conflict-name">{peer.name}</span>
								<span className="ref-mcp-server-badge">{peer.sourceName ?? t(peer.sourceKey)}</span>
								<span className="ref-mcp-server-badge">{t(peer.scopeKey)}</span>
							</li>
						))}
					</ul>
					<div className="ref-mcp-server-conflict-actions">
						{onEdit ? (
							<button type="button" className="ref-mcp-auth-action" onClick={onEdit}>
								{t('mcp.conflict.action.edit')}
							</button>
						) : onToggleEnabled ? (
							<button
								type="button"
								className="ref-mcp-auth-action"
								disabled={toggleBusy}
								onClick={() => onToggleEnabled(!config.enabled)}
							>
								{config.enabled ? t('mcp.conflict.action.disable') : t('mcp.conflict.action.enable')}
							</button>
						) : (
							<span className="ref-mcp-server-conflict-hint">{t('mcp.conflict.action.manage')}</span>
						)}
					</div>
				</div>
			) : null}
			
			<McpServerToolsSection
				tools={tools}
				autoApproveTools={config.autoApproveTools ?? EMPTY_TOOL_LIST}
				disabledTools={config.disabledTools ?? EMPTY_TOOL_LIST}
				editable={toolsEditable}
				onToggleTools={onToggleTools}
			/>
		</div>
	);
}

function IconGear({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="12" cy="12" r="3" />
			<path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" strokeLinecap="round" />
		</svg>
	);
}

function IconTemplate({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<rect x="3" y="3" width="18" height="18" rx="2" />
			<path d="M3 9h18M9 21V9" strokeLinecap="round" />
		</svg>
	);
}

/** gh 登录会话形状（mcp:ghAuthStart 回包） */
type GhLoginSession = { ok?: boolean; code?: string; url?: string; error?: string };
/** gh 登录状态形状（mcp:ghAuthStatus 回包） */
type GhAuthStatusResult = { ok?: boolean; loggedIn?: boolean; user?: string; error?: string };

// info github 内置 server 的 gh CLI 登录轮询间隔（毫秒）
const GH_AUTH_POLL_INTERVAL_MS = 3000;

/**
 * github 内置 server 专属的 gh CLI 登录入口：
 * 展示「登录 GitHub」按钮（已登录时显示账号名），点击发起 gh 设备码登录；
 * 弹窗内复制一次性码 → 打开浏览器授权，轮询登录状态，成功后自动关闭并刷新连接
 */
function GhLoginActions({
	shell,
	serverId,
	getContainer,
	onLoginSuccess,
}: {
	shell: NonNullable<Window['yunaShell']> | null;
	serverId: string;
	getContainer?: () => HTMLElement;
	onLoginSuccess: () => void | Promise<void>;
}) {
	const { t } = useI18n();
	const [loggedInUser, setLoggedInUser] = useState<string | null>(null);
	const [checking, setChecking] = useState(true);
	const [loginOpen, setLoginOpen] = useState(false);
	const [session, setSession] = useState<GhLoginSession | null>(null);
	const [starting, setStarting] = useState(false);
	const [loginError, setLoginError] = useState<string | null>(null);
	// info 弹窗 ref：登录成功后需要主动关闭（SettingsOverlayModal 是受控组件）
	const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

	// info 首次挂载查询登录状态（决定按钮文案「登录 GitHub」/「已登录 account」）
	const refreshStatus = useCallback(async () => {
		try {
			const result = (await shell?.invoke('mcp:ghAuthStatus', {})) as GhAuthStatusResult | undefined;
			setLoggedInUser(result?.loggedIn ? (result.user || 'github.com') : null);
		} catch {
			setLoggedInUser(null);
		} finally {
			setChecking(false);
		}
	}, [shell]);

	useEffect(() => {
		void refreshStatus();
		return () => {
			if (pollTimerRef.current) {
				clearInterval(pollTimerRef.current);
				pollTimerRef.current = null;
			}
		};
	}, [refreshStatus]);

	const stopPolling = useCallback(() => {
		if (pollTimerRef.current) {
			clearInterval(pollTimerRef.current);
			pollTimerRef.current = null;
		}
	}, []);

	// info 登录成功收尾：停止轮询、关弹窗、刷新状态并通知父级重连 github server
	const finishLogin = useCallback(() => {
		stopPolling();
		setLoginOpen(false);
		setSession(null);
		void refreshStatus().then(() => onLoginSuccess());
	}, [stopPolling, refreshStatus, onLoginSuccess]);

	const startPolling = useCallback(() => {
		stopPolling();
		pollTimerRef.current = setInterval(() => {
			void (async () => {
				try {
					const result = (await shell?.invoke('mcp:ghAuthStatus', {})) as GhAuthStatusResult | undefined;
					if (result?.loggedIn) {
						finishLogin();
					}
				} catch {
					// info 轮询失败静默（网络抖动），下一轮再试
				}
			})();
		}, GH_AUTH_POLL_INTERVAL_MS);
	}, [shell, finishLogin, stopPolling]);

	const handleStartLogin = useCallback(async () => {
		setLoginError(null);
		setStarting(true);
		try {
			const result = (await shell?.invoke('mcp:ghAuthStart', {})) as GhLoginSession | undefined;
			if (result?.ok && result.code && result.url) {
				setSession(result);
				setLoginOpen(true);
				startPolling();
			} else {
				setLoginError(result?.error ?? t('mcp.ghLogin.failed'));
			}
		} catch (err) {
			setLoginError(String(err));
		} finally {
			setStarting(false);
		}
	}, [shell, startPolling, t]);

	// info 复制一次性码（经 electron 剪贴板通道；失败不阻断，用户可手动选中复制）
	const handleCopyCode = useCallback(async () => {
		if (!session?.code) return;
		try {
			await shell?.invoke('clipboard:writeText', { text: session.code });
		} catch {
			// info 剪贴板不可用时静默，UI 上码始终可见可手动复制
		}
	}, [shell, session]);

	// info 打开授权页（electron openExternal；浏览器 mock 环境退化为 window.open）
	const handleOpenUrl = useCallback(() => {
		if (!session?.url) return;
		void (async () => {
			try {
				await shell?.invoke('shell:openExternalUrl', { url: session.url });
			} catch {
				window.open(session.url, '_blank', 'noopener');
			}
		})();
	}, [shell, session]);

	const handleCancelLogin = useCallback(() => {
		stopPolling();
		setLoginOpen(false);
		setSession(null);
	}, [stopPolling]);

	// info github 行始终渲染登录入口（已登录显示账号徽标）；serverId 预留后续多 server 扩展
	void serverId;
	return (
		<>
			{checking ? null : loggedInUser ? (
				<span className="ref-mcp-gh-login-badge" title={t('mcp.ghLogin.loggedInTitle')}>
					{t('mcp.ghLogin.loggedIn', { user: loggedInUser })}
				</span>
			) : (
				<button
					type="button"
					className="ref-mcp-server-action ref-mcp-gh-login-btn"
					onClick={() => void handleStartLogin()}
					disabled={starting}
					aria-busy={starting}
					title={t('mcp.ghLogin.start')}
				>
					<span>{starting ? t('mcp.ghLogin.starting') : t('mcp.ghLogin.start')}</span>
				</button>
			)}
			<SettingsOverlayModal
				open={loginOpen}
				title={t('mcp.ghLogin.title')}
				width={460}
				onClose={handleCancelLogin}
				getContainer={getContainer ?? undefined}
				rootClassName="ref-settings-mcp-gh-login-modal"
				footer={null}
			>
				<div className="ref-mcp-gh-login-body">
					<p className="ref-mcp-gh-login-step">{t('mcp.ghLogin.stepCopy')}</p>
					<div className="ref-mcp-gh-login-code-row">
						<code className="ref-mcp-gh-login-code">{session?.code ?? ''}</code>
						<button type="button" className="ref-mcp-gh-login-copy" onClick={() => void handleCopyCode()}>
							{t('mcp.ghLogin.copy')}
						</button>
					</div>
					<p className="ref-mcp-gh-login-step">{t('mcp.ghLogin.stepOpen')}</p>
					<div className="ref-mcp-gh-login-actions">
						<button type="button" className="ref-mcp-gh-login-primary" onClick={handleOpenUrl}>
							{t('mcp.ghLogin.openBrowser')}
						</button>
						<span className="ref-mcp-gh-login-waiting">{t('mcp.ghLogin.waiting')}</span>
					</div>
				</div>
				{loginError ? (
					<div className="ref-mcp-server-error">
						<IconAlert />
						<span>{loginError}</span>
					</div>
				) : null}
			</SettingsOverlayModal>
		</>
	);
}

export type SettingsMcpPanelProps = {
	/** IDE 专属 server（洋葱圈外圈，可编辑，真源在 IDE 设置域） */
	servers: McpServerConfig[];
	/** IDE 专属 server 运行时状态 */
	statuses: McpServerStatus[];
	onChangeServers: (servers: McpServerConfig[]) => void;
	/** 刷新 IDE 专属 server 状态 */
	onRefreshStatuses: () => void;
	onStartServer: (id: string) => void;
	onStopServer: (id: string) => void;
	onRestartServer: (id: string) => void;
	shell: NonNullable<Window['yunaShell']> | null;
	/** 继承自宿主平台的 server（洋葱圈内圈只读引用，IDE 级启停走覆盖层） */
	inheritedServers: McpServerConfig[];
	/** 继承/插件 server 的宿主运行时状态 */
	inheritedStatuses: McpServerStatus[];
	/** 继承 server 的 IDE 级启停覆盖（key 为 server id） */
	inheritedOverrides: Record<string, boolean>;
	onToggleInheritedServer: (id: string, enabled: boolean) => void;
	/** 刷新继承/插件 server 的宿主运行时状态 */
	onRefreshInheritedStatuses: () => void;
	/** MCP 市场安装完成后刷新继承 server 列表（重拉宿主 mcp:getServers 镜像） */
	onRefreshInheritedServers?: () => void | Promise<void>;
	/** MCP 启动窗口毫秒数（undefined = 未配置，走后端默认 250ms） */
	mcpStartupTimeoutMs?: number;
	/** MCP 启动窗口变更（undefined 入参表示恢复默认） */
	onChangeMcpStartupTimeoutMs?: (value: number | undefined) => void;
};

export function SettingsMcpPanel({
	servers,
	statuses,
	onChangeServers,
	onRefreshStatuses,
	onStartServer: _onStartServer,
	onStopServer: _onStopServer,
	onRestartServer: _onRestartServer,
	shell,
	inheritedServers,
	inheritedStatuses,
	inheritedOverrides,
	onToggleInheritedServer,
	onRefreshInheritedStatuses,
	onRefreshInheritedServers,
	mcpStartupTimeoutMs,
	onChangeMcpStartupTimeoutMs,
}: SettingsMcpPanelProps) {
	const { t } = useI18n();
	
	const [editingId, setEditingId] = useState<string | null>(null);
	const [editingConfig, setEditingConfig] = useState<McpServerConfig | null>(null);
	const [showTemplates, setShowTemplates] = useState(false);
	// info JSON 编辑弹窗开关（可视化列表保持原位）
	const [jsonOpen, setJsonOpen] = useState(false);
	// info 弹层挂载容器（上溯设置浮层根，避免弹层被裁剪）
	const [containerEl, setContainerEl] = useState<HTMLElement | null>(null);
	const [pluginServers, setPluginServers] = useState<McpServerConfig[]>([]);
	const [pendingPluginToggleIds, setPendingPluginToggleIds] = useState<string[]>([]);
	const [pendingActions, setPendingActions] = useState<Record<string, 'start' | 'stop' | 'restart'>>({});
	const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
	/** 保存请求进行中（平台环境禁用表单动作按钮） */
	const [isSaving, setIsSaving] = useState(false);
	/** 删除请求进行中的 server id（平台环境禁用删除按钮） */
	const [deletingId, setDeletingId] = useState<string | null>(null);
	
	const statusMap = useMemo(() => {
		const map = new Map<string, McpServerStatus>();
		for (const s of statuses) {
			map.set(s.id, s);
		}
		return map;
	}, [statuses]);

	// info 继承/插件 server 的宿主运行时状态映射
	const inheritedStatusMap = useMemo(() => {
		const map = new Map<string, McpServerStatus>();
		for (const s of inheritedStatuses) {
			map.set(s.id, s);
		}
		return map;
	}, [inheritedStatuses]);

	// info 跨分区同名冲突：来源/范围取自真实配置，冲突由名称归一组内聚合
	const conflictMap = useMemo(
		() =>
			collectMcpConflicts([
				{ section: 'owned', servers },
				{ section: 'inherited', servers: inheritedServers },
				{ section: 'plugin', servers: pluginServers },
			]),
		[servers, inheritedServers, pluginServers],
	);

	// info 继承 server 切换的 pending 状态（禁用开关防重复点击）
	const [pendingInheritedToggleIds, setPendingInheritedToggleIds] = useState<string[]>([]);
	// info 未信任 stdio server 的信任请求 pending（禁用按钮防重复提交）
	const [pendingTrustIds, setPendingTrustIds] = useState<string[]>([]);

	const startEdit = useCallback((config: McpServerConfig) => {
		// info 编辑抽屉与 JSON 弹窗互斥，避免两层弹层叠加
		setJsonOpen(false);
		setEditingId(config.id);
		setEditingConfig(config);
	}, []);

	const startNew = useCallback(() => {
		const newConfig: McpServerConfig = {
			// info IDE 专属 server 强制 ide. 前缀（宿主端以此识别内存临时注册）
			id: `ide.${newId()}`,
			name: '',
			enabled: true,
			transport: 'stdio',
			command: '',
			args: [],
			env: {},
			autoStart: true,
			timeout: 30000,
		};
		// info 新建抽屉与 JSON 弹窗互斥，避免两层弹层叠加
		setJsonOpen(false);
		setEditingId(newConfig.id);
		setEditingConfig(newConfig);
	}, []);
	
	const cancelEdit = useCallback(() => {
		setEditingId(null);
		setEditingConfig(null);
	}, []);

	/** 官方 connectors.custom / connectors.actions 视图状态，映射到当前 MCP server 编辑抽屉。 */
	const connectorView = useMemo(
		() => editingId === null
			? { kind: 'list' as const }
			: servers.some((server) => server.id === editingId)
				? { kind: 'server' as const, id: editingId }
				: { kind: 'new' as const },
		[editingId, servers],
	);
	const setConnectorView = useCallback((view: unknown): void => {
		if (!view || typeof view !== 'object') return;
		const record = view as { kind?: unknown; id?: unknown };
		if (record.kind === 'list') {
			cancelEdit();
			return;
		}
		if (record.kind === 'new') {
			startNew();
			return;
		}
		if (record.kind === 'server' && typeof record.id === 'string') {
			const server = servers.find((item) => item.id === record.id);
			if (server) startEdit(server);
		}
	}, [cancelEdit, servers, startEdit, startNew]);
	const connectorSlotContext = useMemo(
		() => ({ threadId: null, workspaceRoot: null, activeWorkflowId: null, t }),
		[t],
	);

	// info 编辑抽屉忙碌中（保存/删除进行时）：屏蔽关闭，避免请求中途被打断
	const editBusy = isSaving || deletingId !== null;

	/** 关闭编辑抽屉（忙碌时无视 Esc / 遮罩 / 关闭按钮） */
	const requestCancelEdit = useCallback(() => {
		if (editBusy) return;
		cancelEdit();
	}, [cancelEdit, editBusy]);
	
	const saveEdit = useCallback(async () => {
		if (!editingConfig || isSaving) return;
		// info 洋葱圈外圈：IDE 专属 server 真源在 IDE 设置域，本地乐观更新 + mcp 域即时落盘
		const existing = servers.findIndex(s => s.id === editingConfig.id);
		const nextServers = existing >= 0
			? servers.map((s, i) => i === existing ? editingConfig : s)
			: [...servers, editingConfig];
		onChangeServers(nextServers);
		// info 未启用时无需连接，直接退出编辑态
		if (!shell || !hasPlatformElectron() || editingConfig.enabled === false) {
			setEditingId(null);
			setEditingConfig(null);
			return;
		}
		setIsSaving(true);
		try {
			// info 连接需携带完整配置：宿主内存 ephemeral 注册随进程消失，渲染侧随连随传
			const result = (await shell.invoke('mcp:ideConnect', editingConfig.id, editingConfig)) as { ok?: boolean; error?: string } | undefined;
			if (result?.ok === false) {
				setActionErrors((prev) => ({ ...prev, [editingConfig.id]: result.error ?? 'connect failed' }));
				return;
			}
			setEditingId(null);
			setEditingConfig(null);
		} catch {
			setActionErrors((prev) => ({ ...prev, [editingConfig.id]: 'ide-mcp-service-unreachable' }));
		} finally {
			setIsSaving(false);
			await onRefreshStatuses();
		}
	}, [editingConfig, isSaving, shell, servers, onChangeServers, onRefreshStatuses]);

	const clearActionError = useCallback((id: string) => {
		setActionErrors((prev) => {
			const next = { ...prev };
			delete next[id];
			return next;
		});
	}, []);

	/** 持久化 IDE 专属 server 的工具开关：先落 IDE 设置域，连接中再重连使下一轮注册生效 */
	const persistOwnedToolPatch = useCallback(
		async (config: McpServerConfig, patch: McpToolTogglePatch) => {
			const nextConfig: McpServerConfig = { ...config, ...patch };
			const prevServers = servers;
			onChangeServers(servers.map((s) => (s.id === config.id ? nextConfig : s)));
			// info 仅连接中的 server 需要立即重连，未连接 server 在下次连接时读取新配置
			const connected = statusMap.get(config.id)?.status === 'connected';
			if (!shell || !hasPlatformElectron() || !connected) {
				return;
			}
			try {
				const result = (await shell.invoke('mcp:ideConnect', config.id, nextConfig)) as
					| { ok?: boolean; error?: string }
					| undefined;
				if (result?.ok === false) {
					throw new Error(result.error ?? 'mcp-ide-connect-failed');
				}
			} catch (err) {
				// 连接失败回滚 IDE 设置域，避免持久化与运行时不一致
				onChangeServers(prevServers);
				throw err;
			} finally {
				await onRefreshStatuses();
			}
		},
		[servers, onChangeServers, statusMap, shell, onRefreshStatuses],
	);

	/** 持久化宿主继承 server 的工具开关：复用现有更新路由/store，连接中的 server 重连生效 */
	const persistInheritedToolPatch = useCallback(
		async (config: McpServerConfig, patch: McpToolTogglePatch) => {
			if (!shell) {
				throw new Error('mcp-service-unreachable');
			}
			// info 更新前记录连接态：更新路由会断开连接并注销工具，需重连让新配置进入下一轮注册
			const connected = inheritedStatusMap.get(config.id)?.status === 'connected';
			const result = (await shell.invoke('mcp:saveServer', { ...config, ...patch })) as
				| { ok?: boolean }
				| undefined;
			// info 无回包即服务不可达；显式失败标记同样视为保存失败
			if (!result || result.ok === false) {
				throw new Error('mcp-update-failed');
			}
			if (connected) {
				await shell.invoke('mcp:startServer', config.id);
			}
			// info 宿主配置与运行时状态同口径刷新，保证开关状态回显真实持久化结果
			await Promise.all([onRefreshInheritedServers?.(), onRefreshInheritedStatuses()]);
		},
		[shell, inheritedStatusMap, onRefreshInheritedServers, onRefreshInheritedStatuses],
	);

	/** 信任未信任的 stdio server：宿主置 isTrusted 并自动连接，随后同口径刷新配置与状态 */
	const handleTrustServer = useCallback(
		async (id: string) => {
			if (!shell || pendingTrustIds.includes(id)) {
				return;
			}
			clearActionError(id);
			setPendingTrustIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
			try {
				const result = (await shell.invoke('mcp:trustServer', id)) as
					| { ok?: boolean; error?: string }
					| undefined;
				// info 信任已落库（isTrusted=true）：无论连接成败都刷新，失败时展示 error 并隐藏信任入口
				await Promise.all([onRefreshInheritedServers?.(), onRefreshInheritedStatuses()]);
				if (result?.ok === false) {
					setActionErrors((prev) => ({ ...prev, [id]: result.error ?? t('mcp.action.trustFailed') }));
				}
			} catch {
				setActionErrors((prev) => ({ ...prev, [id]: t('mcp.action.trustFailed') }));
			} finally {
				setPendingTrustIds((prev) => prev.filter((item) => item !== id));
			}
		},
		[shell, pendingTrustIds, clearActionError, onRefreshInheritedServers, onRefreshInheritedStatuses, t],
	);

	const deleteServer = useCallback(async (id: string) => {
		if (deletingId) return;
		setDeletingId(id);
		clearActionError(id);
		// info 平台环境：先移除宿主内存运行时与工具注册，再清理本地真源
		if (shell && hasPlatformElectron()) {
			try {
				const result = (await shell.invoke('mcp:ideRemove', id)) as { ok?: boolean; error?: string } | undefined;
				if (result?.ok === false) {
					setActionErrors((prev) => ({ ...prev, [id]: result.error ?? 'delete failed' }));
					return;
				}
			} catch {
				setActionErrors((prev) => ({ ...prev, [id]: 'ide-mcp-service-unreachable' }));
				return;
			} finally {
				setDeletingId(null);
			}
		}
		onChangeServers(servers.filter(s => s.id !== id));
		// info 删除的是当前编辑中的 server 时同步退出编辑态
		if (id === editingId) {
			cancelEdit();
		}
	}, [deletingId, shell, servers, onChangeServers, clearActionError, editingId, cancelEdit]);

	/** 删除前统一确认（确认后执行删除） */
	const requestDeleteServer = useCallback(
		(id: string) => {
			settingsOverlayConfirm({
				title: t('common.delete'),
				content: t('mcp.confirmDelete'),
				okText: t('common.delete'),
				cancelText: t('common.cancel'),
				danger: true,
				onOk: () => deleteServer(id),
			});
		},
		[deleteServer, t],
	);

	/** 弹层挂载容器回调：优先设置浮层根，测试环境回落当前节点 */
	const attachRoot = useCallback((node: HTMLDivElement | null) => {
		setContainerEl(node?.closest<HTMLElement>('.ref-settings-backdrop') ?? node);
	}, []);

	const handleStartServer = useCallback(
		async (id: string) => {
			clearActionError(id);
			setPendingActions((prev) => ({ ...prev, [id]: 'start' }));
			try {
				// info IDE 专属 server 走 /ide/mcp/rpc 且携带配置；继承/插件 server 走宿主运行时
				const result = id.startsWith('ide.')
					? (await shell?.invoke('mcp:ideConnect', id, servers.find((s) => s.id === id) ?? {})) as { ok?: boolean; error?: string } | undefined
					: (await shell?.invoke('mcp:startServer', id)) as { ok?: boolean; error?: string } | undefined;
				if (result?.ok === false && result.error) {
					setActionErrors((prev) => ({ ...prev, [id]: result.error! }));
				}
			} finally {
				setPendingActions((prev) => {
					const next = { ...prev };
					delete next[id];
					return next;
				});
				// info 双状态源分别刷新：IDE 专属与宿主运行时
				await Promise.all([onRefreshStatuses(), onRefreshInheritedStatuses()]);
			}
		},
		[shell, onRefreshStatuses, onRefreshInheritedStatuses, clearActionError, servers]
	);

	const handleStopServer = useCallback(
		async (id: string) => {
			clearActionError(id);
			setPendingActions((prev) => ({ ...prev, [id]: 'stop' }));
			try {
				const result = id.startsWith('ide.')
					? (await shell?.invoke('mcp:ideDisconnect', id)) as { ok?: boolean; error?: string } | undefined
					: (await shell?.invoke('mcp:stopServer', id)) as { ok?: boolean; error?: string } | undefined;
				if (result?.ok === false && result.error) {
					setActionErrors((prev) => ({ ...prev, [id]: result.error! }));
				}
			} finally {
				setPendingActions((prev) => {
					const next = { ...prev };
					delete next[id];
					return next;
				});
				await Promise.all([onRefreshStatuses(), onRefreshInheritedStatuses()]);
			}
		},
		[shell, onRefreshStatuses, onRefreshInheritedStatuses, clearActionError]
	);

	const handleRestartServer = useCallback(
		async (id: string) => {
			clearActionError(id);
			setPendingActions((prev) => ({ ...prev, [id]: 'restart' }));
			try {
				if (id.startsWith('ide.')) {
					// info IDE 专属 server 无宿主 restart 动作：断开后携带配置重连
					await shell?.invoke('mcp:ideDisconnect', id);
					const result = (await shell?.invoke('mcp:ideConnect', id, servers.find((s) => s.id === id) ?? {})) as { ok?: boolean; error?: string } | undefined;
					if (result?.ok === false && result.error) {
						setActionErrors((prev) => ({ ...prev, [id]: result.error! }));
					}
				} else {
					const result = (await shell?.invoke('mcp:restartServer', id)) as { ok?: boolean; error?: string } | undefined;
					if (result?.ok === false && result.error) {
						setActionErrors((prev) => ({ ...prev, [id]: result.error! }));
					}
				}
			} finally {
				setPendingActions((prev) => {
					const next = { ...prev };
					delete next[id];
					return next;
				});
				await Promise.all([onRefreshStatuses(), onRefreshInheritedStatuses()]);
			}
		},
		[shell, onRefreshStatuses, onRefreshInheritedStatuses, clearActionError, servers]
	);

	// info 启用按需内置 server（builtin-set-enabled：持久化启用标记 + 按需创建实例 + 连接 + 注册工具）
	const handleEnableBuiltinServer = useCallback(
		async (id: string) => {
			clearActionError(id);
			setPendingActions((prev) => ({ ...prev, [id]: 'start' }));
			try {
				const result = (await shell?.invoke('mcp:setBuiltinEnabled', { serverId: id, enabled: true })) as
					| { ok?: boolean; error?: string }
					| undefined;
				if (result?.ok === false && result.error) {
					setActionErrors((prev) => ({ ...prev, [id]: result.error! }));
				}
			} finally {
				setPendingActions((prev) => {
					const next = { ...prev };
					delete next[id];
					return next;
				});
				await Promise.all([onRefreshStatuses(), onRefreshInheritedStatuses()]);
			}
		},
		[shell, onRefreshStatuses, onRefreshInheritedStatuses, clearActionError]
	);

	// info 重试用户 server 连接（错误/停止态；宿主 retry 会先断开旧实例再重连并注册工具）
	const handleRetryServer = useCallback(
		async (id: string) => {
			clearActionError(id);
			setPendingActions((prev) => ({ ...prev, [id]: 'start' }));
			try {
				const result = (await shell?.invoke('mcp:retryServer', id)) as { ok?: boolean; error?: string } | undefined;
				if (result?.ok === false && result.error) {
					setActionErrors((prev) => ({ ...prev, [id]: result.error! }));
				}
			} finally {
				setPendingActions((prev) => {
					const next = { ...prev };
					delete next[id];
					return next;
				});
				await Promise.all([onRefreshStatuses(), onRefreshInheritedStatuses()]);
			}
		},
		[shell, onRefreshStatuses, onRefreshInheritedStatuses, clearActionError]
	);
	
	const applyTemplate = useCallback((template: McpServerTemplate) => {
		const newConfig: McpServerConfig = {
			// info IDE 专属 server 强制 ide. 前缀（宿主端以此识别内存临时注册）
			id: `ide.${newId()}`,
			name: template.name,
			enabled: true,
			transport: template.transport,
			command: template.command ?? '',
			args: template.args ?? [],
			env: template.env ?? {},
			url: template.url ?? '',
			autoStart: true,
			timeout: 30000,
		};
		setJsonOpen(false);
		setEditingId(newConfig.id);
		setEditingConfig(newConfig);
		setShowTemplates(false);
	}, []);

	const listPluginServers = useCallback(async (): Promise<McpServerConfig[]> => {
		if (!shell) {
			return [];
		}
		try {
			const runtime = (await shell.invoke('plugins:getRuntimeState')) as PluginRuntimeState;
			return Array.isArray(runtime?.mcpServers) ? runtime.mcpServers : [];
		} catch {
			return [];
		}
	}, [shell]);

	const togglePluginServerEnabled = useCallback(async (config: McpServerConfig, enabled: boolean) => {
		if (!shell) {
			return;
		}
		setPendingPluginToggleIds((prev) => (prev.includes(config.id) ? prev : [...prev, config.id]));
		try {
			const current = (await shell.invoke('settings:get')) as { pluginMcpOverrides?: PluginMcpOverrideMap } | undefined;
			const nextOverrides: PluginMcpOverrideMap = { ...(current?.pluginMcpOverrides ?? {}) };
			nextOverrides[config.id] = {
				...(nextOverrides[config.id] ?? {}),
				enabled,
			};
			await shell.invoke('settings:set', { pluginMcpOverrides: nextOverrides });
			if (enabled) {
				await onRefreshStatuses();
			} else {
				await handleStopServer(config.id);
			}
			setPluginServers(await listPluginServers());
		} finally {
			setPendingPluginToggleIds((prev) => prev.filter((id) => id !== config.id));
		}
	}, [listPluginServers, onRefreshStatuses, handleStopServer, shell]);
	
	// Auto-refresh statuses on mount（IDE 专属 + 宿主运行时双状态源）
	useEffect(() => {
		onRefreshStatuses();
		onRefreshInheritedStatuses();
		// info 宿主列表同口径刷新：工作区配置发现在该接口内完成，打开面板即可见
		void onRefreshInheritedServers?.();
	}, [onRefreshStatuses, onRefreshInheritedStatuses, onRefreshInheritedServers]);

	useEffect(() => {
		if (!shell) {
			setPluginServers([]);
			return;
		}
		let cancelled = false;
		const loadPluginServers = async () => {
			const next = await listPluginServers();
			if (!cancelled) {
				setPluginServers(next);
			}
		};
		void loadPluginServers();
		const unsubscribe = shell.subscribePluginsChanged?.(() => {
			void loadPluginServers();
		});
		return () => {
			cancelled = true;
			unsubscribe?.();
		};
	}, [listPluginServers, shell]);
	
	return (
		<div className="ref-settings-panel ref-settings-panel--mcp" ref={attachRoot}>
			<p className="ref-settings-mcp-lead">{t('mcp.lead')}</p>

			{/* MCP 启动窗口设置卡：首轮工具发现的等待窗口；慢 server 调大后可在同轮可用 */}
			<div className="ref-settings-agent-card ref-settings-mcp-startup-card">
				<div className="ref-settings-agent-card-head">
					<h3 className="ref-settings-agent-card-title">{t('mcp.startupTimeout.title')}</h3>
				</div>
				<p className="ref-settings-agent-card-desc">{t('mcp.startupTimeout.desc')}</p>
				<div className="ref-settings-mcp-startup-row">
					<VoidSelect
						value={mcpStartupTimeoutMs === undefined ? 'default' : String(mcpStartupTimeoutMs)}
						onChange={(next) => onChangeMcpStartupTimeoutMs?.(next === 'default' ? undefined : Number(next))}
						options={[
							{ value: 'default', label: t('mcp.startupTimeout.optionDefault') },
							{ value: '250', label: t('mcp.startupTimeout.option250') },
							{ value: '1000', label: t('mcp.startupTimeout.option1000') },
							{ value: '2000', label: t('mcp.startupTimeout.option2000') },
							{ value: '5000', label: t('mcp.startupTimeout.option5000') },
							{ value: '10000', label: t('mcp.startupTimeout.option10000') },
							{ value: '0', label: t('mcp.startupTimeout.optionWaitAll') },
						]}
						ariaLabel={t('mcp.startupTimeout.title')}
					/>
				</div>
			</div>

			{/* 模型自主安装设置卡：总开关 + 包名/URL/命令白名单 */}
			<SettingsMcpAutonomyCard shell={shell} />

			<div className="ref-settings-mcp-toolbar">
				<button type="button" className="ref-settings-mcp-add" onClick={startNew}>
					<IconPlus />
					<span>{t('mcp.addServer')}</span>
				</button>
				<button
					type="button"
					className="ref-settings-mcp-templates"
					onClick={() => setShowTemplates(!showTemplates)}
				>
					<IconTemplate />
					<span>{t('mcp.templates')}</span>
					{showTemplates ? <IconChevronDown /> : <IconChevronRight />}
				</button>
				<button type="button" className="ref-settings-mcp-refresh" onClick={() => { onRefreshStatuses(); onRefreshInheritedStatuses(); }} title={t('common.refresh')}>
					<IconRefresh />
				</button>
				<PluginSlotOutlet
					slotId="connectors.actions"
					context={connectorSlotContext}
					ownerProps={{ setView: setConnectorView }}
				/>				<div className="ref-settings-mcp-mode-switch">
					<button
						type="button"
						className={!jsonOpen ? 'ref-settings-mcp-mode--active' : ''}
						onClick={() => setJsonOpen(false)}
					>
						{t('mcp.visualMode')}
					</button>
					<button
						type="button"
						className={jsonOpen ? 'ref-settings-mcp-mode--active' : ''}
						onClick={() => {
							cancelEdit();
							setJsonOpen(true);
						}}
					>
						{t('mcp.jsonMode')}
					</button>
				</div>
			</div>
			
			{showTemplates ? (
				<div className="ref-settings-mcp-templates-panel">
					<p className="ref-settings-mcp-templates-hint">{t('mcp.templatesHint')}</p>
					<ul className="ref-settings-mcp-templates-list">
						{MCP_SERVER_TEMPLATES.map((template) => (
							<li key={template.id} className="ref-settings-mcp-template-item">
								<button
									type="button"
									className="ref-settings-mcp-template-btn"
									onClick={() => applyTemplate(template)}
								>
									<span className="ref-settings-mcp-template-name">{template.name}</span>
									<span className="ref-settings-mcp-template-desc">{template.description}</span>
								</button>
							</li>
						))}
					</ul>
				</div>
			) : null}

			{/* info JSON 编辑改为居中弹窗：可视化列表保持在原位 */}
			<SettingsOverlayModal
				open={jsonOpen}
				title={t('mcp.jsonMode')}
				width={780}
				onClose={() => setJsonOpen(false)}
				getContainer={containerEl ?? false}
				rootClassName="ref-settings-mcp-json-modal"
				footer={null}
			>
				<SettingsMcpJsonEditor
					servers={servers}
					onChangeServers={onChangeServers}
					templates={MCP_SERVER_TEMPLATES}
				/>
			</SettingsOverlayModal>

			{/* info 单 server 编辑改为抽屉：添加 / 编辑 / 模板新建共用 */}
			<SettingsOverlayDrawer
				open={editingId !== null && editingConfig !== null}
				title={
					editingConfig && servers.some((s) => s.id === editingConfig.id)
						? t('mcp.editServer')
						: t('mcp.newServer')
				}
				width={600}
				onClose={requestCancelEdit}
				rootClassName="ref-settings-mcp-edit-drawer"
				getContainer={containerEl ?? false}
				closable={!editBusy}
				maskClosable={!editBusy}
				keyboard={!editBusy}
			>
				{editingConfig ? (
					<>
						{actionErrors[editingConfig.id] ? (
							<div className="ref-mcp-server-error">
								<IconAlert />
								<span>{actionErrors[editingConfig.id]}</span>
							</div>
						) : null}
						<McpServerEditForm
							config={editingConfig}
							onChange={setEditingConfig}
							onSave={saveEdit}
							onCancel={requestCancelEdit}
							onDelete={() => requestDeleteServer(editingConfig.id)}
							isNew={!servers.some((s) => s.id === editingConfig.id)}
							wizard={!servers.some((s) => s.id === editingConfig.id)}
							isSaving={isSaving}
							isDeleting={deletingId === editingConfig.id}
						/>
					</>
				) : null}
			</SettingsOverlayDrawer>

			<section className="ref-settings-mcp-servers">
				<h2 className="ref-settings-mcp-servers-title">{t('mcp.serversTitle')}</h2>
				{servers.length === 0 ? (
					<p className="ref-settings-mcp-empty">{t('mcp.noServers')}</p>
				) : (
					<ul className="ref-settings-mcp-servers-list">
						{servers.map((config) => (
							<li key={config.id}>
								<McpServerRow
									config={config}
									status={statusMap.get(config.id) ?? null}
									section="owned"
									conflict={conflictMap.get(`owned:${config.id}`)}
									onEdit={() => startEdit(config)}
									onStart={() =>
										config.isBuiltin
											? void handleEnableBuiltinServer(config.id)
											: void handleStartServer(config.id)
									}
									onStop={() => handleStopServer(config.id)}
									onRestart={() => handleRestartServer(config.id)}
									onRetry={config.isBuiltin ? undefined : () => void handleRetryServer(config.id)}
									onDelete={() => requestDeleteServer(config.id)}
									pendingAction={pendingActions[config.id]}
									actionError={actionErrors[config.id] ?? null}
									deleteBusy={deletingId === config.id}
									toolsEditable
									onToggleTools={(patch) => persistOwnedToolPatch(config, patch)}
									authActions={
										config.transport === 'stdio' ? null : (
											<McpServerAuthActions
												serverId={config.id}
												shell={shell}
												onDone={() => {
													void onRefreshStatuses();
													void onRefreshInheritedStatuses();
												}}
											/>
										)
									}
								/>
							</li>
						))}
					</ul>
				)}
			</section>

			{inheritedServers.length > 0 ? (
				<section className="ref-settings-mcp-servers">
					<h2 className="ref-settings-mcp-servers-title">{t('mcp.inheritedServersTitle')}</h2>
					<p className="ref-settings-agent-section-desc">{t('mcp.inheritedServersDesc')}</p>
					<ul className="ref-settings-mcp-servers-list">
						{inheritedServers.map((config) => {
							// info IDE 级启停覆盖：未设置时跟随宿主全局状态；覆盖关闭时状态归一为 disabled
							const ideEnabled = config.id in inheritedOverrides
								? inheritedOverrides[config.id]
								: config.enabled !== false;
							const runtimeStatus = inheritedStatusMap.get(config.id) ?? null;
							const displayStatus: McpServerStatus | null = runtimeStatus
								? (ideEnabled ? runtimeStatus : { ...runtimeStatus, status: 'disabled', tools: [] })
								: null;
							const runtimeState = runtimeStatus?.status ?? 'stopped';
							// info 继承 server 启动/重试路由：内置走按需启用（builtin-set-enabled），用户 server 停止/错误态走 retry
							const handleResume = () => {
								if (config.isBuiltin) {
									void handleEnableBuiltinServer(config.id);
									return;
								}
								if (runtimeState === 'error' || runtimeState === 'stopped' || runtimeState === 'disconnected') {
									void handleRetryServer(config.id);
									return;
								}
								void handleStartServer(config.id);
							};
							// info github 内置 server 行附加 gh CLI 登录入口（登录成功后自动重连以加载私有仓库能力）
							const ghAuthActions = config.id === 'builtin.github' && shell ? (
								<GhLoginActions
									shell={shell}
									serverId={config.id}
									getContainer={containerEl ? () => containerEl : undefined}									onLoginSuccess={() => {
										if (runtimeState !== 'connected') {
											handleResume();
										}
									}}
								/>
							) : null;
							return (
								<li key={config.id}>
									<McpServerRow
										config={{ ...config, enabled: ideEnabled }}
										status={displayStatus}
										section="inherited"
										conflict={conflictMap.get(`inherited:${config.id}`)}
										onToggleEnabled={(next) => {
											setPendingInheritedToggleIds((prev) => (prev.includes(config.id) ? prev : [...prev, config.id]));
											try {
												onToggleInheritedServer(config.id, next);
											} finally {
												setPendingInheritedToggleIds((prev) => prev.filter((id) => id !== config.id));
											}
										}}
										toggleBusy={pendingInheritedToggleIds.includes(config.id)}
										onResume={ideEnabled ? handleResume : undefined}
										onTrust={
											config.isTrusted === false && config.transport === 'stdio'
												? () => handleTrustServer(config.id)
												: undefined
										}
										trustBusy={pendingTrustIds.includes(config.id)}
										pendingAction={pendingActions[config.id]}
										actionError={actionErrors[config.id] ?? null}
										authActions={ghAuthActions}
										readOnly
										toolsEditable={canEditHostServerTools(config)}
										onToggleTools={(patch) => persistInheritedToolPatch(config, patch)}
									/>
								</li>
							);
						})}
					</ul>
				</section>
			) : null}

			{pluginServers.length > 0 ? (
				<section className="ref-settings-mcp-servers">
					<h2 className="ref-settings-mcp-servers-title">{t('mcp.pluginServersTitle')}</h2>
					<p className="ref-settings-agent-section-desc">{t('mcp.pluginServersDesc')}</p>
					<ul className="ref-settings-mcp-servers-list">
						{pluginServers.map((config) => (
							<li key={config.id}>
								<McpServerRow
									config={config}
									status={inheritedStatusMap.get(config.id) ?? null}
									section="plugin"
									conflict={conflictMap.get(`plugin:${config.id}`)}
									onStart={() => handleStartServer(config.id)}
									onStop={() => handleStopServer(config.id)}
									onRestart={() => handleRestartServer(config.id)}
									onToggleEnabled={(next) => void togglePluginServerEnabled(config, next)}
									toggleBusy={pendingPluginToggleIds.includes(config.id)}
									readOnly
								/>
							</li>
						))}
					</ul>
				</section>
			) : null}
			
			<PluginSlotOutlet
				slotId="connectors.custom"
				context={connectorSlotContext}
				ownerProps={{ view: connectorView, setView: setConnectorView }}
			/>
			<div className="ref-settings-mcp-doc">
				<p>{t('mcp.docHint')}</p>
				<a href="https://modelcontextprotocol.io/introduction" target="_blank" rel="noopener noreferrer">
					{t('mcp.docLink')}
				</a>
			</div>
		</div>
	);
}

// watch trigger probe
