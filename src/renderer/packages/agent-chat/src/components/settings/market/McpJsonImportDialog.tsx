/**
 * McpJsonImportDialog — 市场页 MCP JSON 导入弹窗（统一弹窗壳）。
 * 输入：JSON 文本（按钮选文件 or 拖拽预填）→ parseMcpImportJson 多格式解析
 * → 勾选（默认全选，冲突项标红）→ 确认后经 onChangeMcpServers 合并写入（同名覆盖）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox } from 'antd';
import { useI18n } from '../../../i18n';
import { settingsOverlayConfirm, SettingsOverlayModal } from '../SettingsOverlayShells';
import type { McpServerConfig } from '../../../types/mcpTypes';
import { findImportConflicts, parseMcpImportJson } from './mcpImportParser';

/** 弹窗入参 */
export interface McpJsonImportDialogProps {
	/** 显隐 */
	open: boolean;
	/** 平台 shell（按钮选文件通道用） */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 拖拽预填 JSON 文本（父级 drop 路由） */
	initialText: string | null;
	/** 现有 IDE server 列表（冲突判定） */
	existingServers: McpServerConfig[];
	/** 确认导入回调（携带勾选的 server 列表） */
	onImport: (servers: McpServerConfig[]) => void;
	/** 关闭回调 */
	onClose: () => void;
}

/** 解析状态（成功列表 + 警告；失败为错误文案 key） */
type ParsedState =
	| { kind: 'ok'; servers: McpServerConfig[]; warnings: string[] }
	| { kind: 'invalid' }
	| null;

/** MCP JSON 导入弹窗 */
export function McpJsonImportDialog({
	open,
	shell,
	initialText,
	existingServers,
	onImport,
	onClose,
}: McpJsonImportDialogProps) {
	const { t } = useI18n();
	// info 导入的 JSON 文本
	const [text, setText] = useState('');
	// info 解析结果
	const [parsed, setParsed] = useState<ParsedState>(null);
	// info 勾选状态（key=server name）
	const [selected, setSelected] = useState<Record<string, boolean>>({});
	// info 导入请求进行中（防重复提交）
	const [importing, setImporting] = useState(false);
	// info 解析文本的可变引用（effect 经 ref 调用，避免把函数加入依赖数组）
	const consumeTextRef = useRef<(next: string) => void>(() => {});

	// info 弹窗关闭时重置内部状态
	useEffect(() => {
		if (!open) {
			setText('');
			setParsed(null);
			setSelected({});
			setImporting(false);
		}
	}, [open]);

	// info 拖拽预填：父级 drop 路由的 JSON 文本直接进解析（经 ref 调用避免 effect 依赖函数）
	consumeTextRef.current = (next: string) => {
		try {
			const result = parseMcpImportJson(next);
			setParsed({ kind: 'ok', servers: result.servers, warnings: result.warnings });
			const nextSelected: Record<string, boolean> = {};
			for (const server of result.servers) {
				nextSelected[server.name] = true;
			}
			setSelected(nextSelected);
		} catch {
			setParsed({ kind: 'invalid' });
			setSelected({});
		}
	};

	// info 拖拽预填：打开且带预填文本时自动解析
	useEffect(() => {
		if (open && initialText) {
			setText(initialText);
			consumeTextRef.current(initialText);
		}
	}, [open, initialText]);

	/** 按钮选 JSON 文件：term:pickPath → ext 根直读绝对路径（外部文件通道） */
	const pickJsonFile = useCallback(async () => {
		if (!shell) return;
		try {
			const picked = (await shell.invoke('term:pickPath', {
				kind: 'file',
				title: t('market.mcp.jsonPick'),
			})) as { path?: string; paths?: string[] } | undefined;
			const path = picked?.path || (Array.isArray(picked?.paths) ? picked.paths[0] : '');
			if (!path) return;
			const read = (await shell.invoke('fs:readFile', path, { rootKey: 'ext' })) as {
				ok?: boolean;
				content?: string;
			};
			if (read?.ok && typeof read.content === 'string') {
				setText(read.content);
				consumeTextRef.current(read.content);
			} else {
				setParsed({ kind: 'invalid' });
			}
		} catch {
			setParsed({ kind: 'invalid' });
		}
	}, [shell, t]);

	/** 手动解析当前文本 */
	const handleParse = useCallback(() => {
		consumeTextRef.current(text);
	}, [text]);

	// info 冲突集合（与现有 server 同名，小写）
	const conflicts = useMemo(
		() => (parsed?.kind === 'ok' ? findImportConflicts(parsed.servers, existingServers) : new Set<string>()),
		[parsed, existingServers],
	);

	// info 勾选的 server 列表
	const selectedServers = useMemo(
		() => (parsed?.kind === 'ok' ? parsed.servers.filter((server) => selected[server.name]) : []),
		[parsed, selected],
	);

	/** 确认导入：同名覆盖（弹窗内已显式标红提示） */
	const handleConfirm = useCallback(async () => {
		if (selectedServers.length === 0 || importing) {
			return;
		}
		setImporting(true);
		try {
			// info 同名覆盖：合并时按 name 替换既有条目，其余保留
			const merged = [...existingServers];
			for (const server of selectedServers) {
				const index = merged.findIndex((item) => item.name.toLowerCase() === server.name.toLowerCase());
				if (index >= 0) {
					merged[index] = server;
				} else {
					merged.push(server);
				}
			}
			onImport(merged);
			onClose();
		} finally {
			setImporting(false);
		}
	}, [selectedServers, importing, existingServers, onImport, onClose]);

	/** 弹窗关闭：导入进行中禁止 Esc/遮罩中途关闭 */
	const handleClose = useCallback(() => {
		if (!importing) {
			onClose();
		}
	}, [importing, onClose]);

	/** 冲突覆盖确认弹窗（统一确认框，挂窗口根容器） */
	const confirmOverwrite = useCallback(() => {
		const conflictNames = selectedServers
			.filter((server) => conflicts.has(server.name.trim().toLowerCase()))
			.map((server) => server.name);
		if (conflictNames.length === 0) {
			void handleConfirm();
			return;
		}
		settingsOverlayConfirm({
			title: t('market.mcp.conflictBadge'),
			content: conflictNames.join(', '),
			okText: t('common.confirm'),
			cancelText: t('common.cancel'),
			onOk: () => handleConfirm(),
		});
	}, [selectedServers, conflicts, handleConfirm, t]);

	return (
		<SettingsOverlayModal
			open={open}
			title={t('market.mcp.jsonImport')}
			onClose={handleClose}
			keyboard={!importing}
			maskClosable={!importing}
			closable={!importing}
			footer={[
				<Button key="cancel" onClick={onClose} disabled={importing}>
					{t('common.cancel')}
				</Button>,
				<Button
					key="import"
					type="primary"
					loading={importing}
					disabled={parsed?.kind !== 'ok' || selectedServers.length === 0}
					onClick={confirmOverwrite}
				>
					{t('market.mcp.jsonImport')}
				</Button>,
			]}
		>
			<div>
				<div className="ref-settings-agent-import-actions">
					<Button onClick={pickJsonFile}>{t('market.mcp.jsonPick')}</Button>
					<Button onClick={handleParse} disabled={!text.trim()}>
						{t('market.mcp.parsedTitle')}
					</Button>
				</div>
				<p className="ref-settings-agent-section-desc">{t('market.mcp.jsonDropHint')}</p>
				{parsed?.kind === 'invalid' ? (
					<p className="ref-settings-agent-import-error">{t('market.mcp.invalidJson')}</p>
				) : null}
				{parsed?.kind === 'ok' ? (
					<>
						<div className="ref-settings-agent-template-desc">{t('market.mcp.parsedTitle')}</div>
						<div className="ref-market-mcp-list">
							{parsed.servers.map((server) => {
								const conflict = conflicts.has(server.name.trim().toLowerCase());
								const detail =
									server.transport === 'stdio'
										? `${server.command ?? ''} ${(server.args ?? []).join(' ')}`.trim()
										: (server.url ?? '');
								return (
									<div key={server.id} className="ref-market-mcp-item">
										<Checkbox
											checked={!!selected[server.name]}
											onChange={(e) =>
												setSelected((prev) => ({ ...prev, [server.name]: e.target.checked }))
											}
										/>
										<div className="ref-market-mcp-item-meta">
											<span className="ref-market-mcp-item-name">{server.name}</span>
											<span className="ref-market-mcp-item-desc">
												{server.transport} · {detail}
											</span>
										</div>
										{conflict ? (
											<span className="ref-market-badge ref-market-badge--warn">
												{t('market.mcp.conflictBadge')}
											</span>
										) : null}
									</div>
								);
							})}
						</div>
						{parsed.warnings.length > 0 ? (
							<ul className="ref-market-mcp-warnings">
								{parsed.warnings.map((warning) => (
									<li key={warning}>{warning}</li>
								))}
							</ul>
						) : null}
					</>
				) : null}
			</div>
		</SettingsOverlayModal>
	);
}
