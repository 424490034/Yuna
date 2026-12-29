import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { loadYunaProjects, type YunaProjectOption } from './openWorkspaceProjects';

type YunaShell = NonNullable<Window['yunaShell']>;

type Row =
	| { kind: 'recent'; path: string }
	| { kind: 'wsfile'; path: string }
	| { kind: 'home'; path: string }
	| { kind: 'project'; id: number; name: string; path: string };

type Props = {
	open: boolean;
	onClose: () => void;
	shell?: YunaShell;
	homePath: string;
	onWorkspaceOpened: (path: string) => void;
	/** 打开前置决策（editor surface 独立语义）：返回 false 表示已由主进程处理（聚焦/同根 no-op），跳过本窗口挂载 */
	onBeforeOpen?: (path: string) => Promise<boolean>;
};

function IconFolderPlus({ className }: { className?: string }) {
	return (
		<svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
			<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" strokeLinejoin="round" />
			<path d="M12 11v6M9 14h6" strokeLinecap="round" />
		</svg>
	);
}

function IconFolder({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
			<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" strokeLinejoin="round" />
		</svg>
	);
}

function IconHome({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
			<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" strokeLinejoin="round" />
			<polyline points="9 22 9 12 15 12 15 22" strokeLinejoin="round" />
		</svg>
	);
}

function IconDesktop({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
			<rect x="2" y="3" width="20" height="14" rx="2" />
			<path d="M8 21h8M12 17v4" strokeLinecap="round" />
		</svg>
	);
}

function IconCloud({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
			<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" strokeLinejoin="round" />
		</svg>
	);
}

function IconServer({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
			<rect x="2" y="2" width="20" height="8" rx="2" />
			<rect x="2" y="14" width="20" height="8" rx="2" />
			<circle cx="6" cy="6" r="1" fill="currentColor" />
			<circle cx="6" cy="18" r="1" fill="currentColor" />
		</svg>
	);
}

function IconChevronRight({ className }: { className?: string }) {
	return (
		<svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
			<path d="M9 18l6-6-6-6" strokeLinecap="round" />
		</svg>
	);
}

function IconProject({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
			<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" strokeLinejoin="round" />
			<polyline points="3.27 6.96 12 12.01 20.73 6.96" strokeLinejoin="round" />
			<line x1="12" y1="22.08" x2="12" y2="12" />
		</svg>
	);
}

export function OpenWorkspaceModal({ open, onClose, shell, homePath, onWorkspaceOpened, onBeforeOpen }: Props) {
	const { t } = useI18n();
	/** 工作区打开错误码 → 可读提示 */
	const formatWorkspaceOpenError = useCallback(
		(code?: string): string => {
			switch (code) {
				case 'workspace-in-user-data':
					return t('ws.errInUserData');
				case 'workspace-contains-user-data':
					return t('ws.errContainsUserData');
				case 'workspace-in-install-dir':
					return t('ws.errInInstallDir');
				case 'workspace-contains-install-dir':
					return t('ws.errContainsInstallDir');
				default:
					return code ?? t('ws.openFailed');
			}
		},
		[t],
	);
	const [query, setQuery] = useState('');
	const [recents, setRecents] = useState<string[]>([]);
	/** 最近列表中的 .yuna-workspace 文件条目（组合工作区身份） */
	const [wsFileRecents, setWsFileRecents] = useState<string[]>([]);
	const [projects, setProjects] = useState<YunaProjectOption[]>([]);
	const [projectsLoading, setProjectsLoading] = useState(false);
	const [selected, setSelected] = useState(0);
	const [footerHint, setFooterHint] = useState<string | null>(null);
	const inputRef = useRef<HTMLInputElement>(null);

	const reloadRecents = useCallback(async () => {
		if (!shell) {
			return;
		}
		const r = (await shell.invoke('workspace:listRecents')) as {
			paths?: string[];
			workspaceFiles?: string[];
		};
		setRecents(Array.isArray(r.paths) ? r.paths : []);
		setWsFileRecents(Array.isArray(r.workspaceFiles) ? r.workspaceFiles : []);
	}, [shell]);

	/** 拉取平台已配置项目（每次打开弹框刷新，保证数据新鲜） */
	const reloadProjects = useCallback(async () => {
		setProjectsLoading(true);
		const options = await loadYunaProjects();
		setProjects(options);
		setProjectsLoading(false);
	}, []);

	useEffect(() => {
		if (!open) {
			return;
		}
		setQuery('');
		setFooterHint(null);
		void reloadRecents();
		void reloadProjects();
		setSelected(0);
		const t = window.setTimeout(() => inputRef.current?.focus(), 50);
		return () => window.clearTimeout(t);
	}, [open, reloadRecents, reloadProjects]);

	const rows: Row[] = useMemo(() => {
		const q = query.trim().toLowerCase();
		const match = (p: string) => !q || p.toLowerCase().includes(q);
		const recentRows: Row[] = recents.filter(match).map((path) => ({ kind: 'recent' as const, path }));
		const wsFileRows: Row[] = wsFileRecents
			.filter(match)
			.map((path) => ({ kind: 'wsfile' as const, path }));
		const homeMatch =
			!q ||
			q.includes('home') ||
			q.includes('主') ||
			(homePath && homePath.toLowerCase().includes(q));
		const tail: Row[] = [];
		if (homePath && homeMatch) {
			tail.push({ kind: 'home', path: homePath });
		}
		/** 平台项目行：按名称或路径过滤顶部搜索词 */
		const projectRows: Row[] = projects
			.filter((p) => !q || p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q))
			.map((p) => ({ kind: 'project' as const, id: p.id, name: p.name, path: p.path }));
		return [...recentRows, ...wsFileRows, ...tail, ...projectRows];
	}, [recents, wsFileRecents, query, homePath, projects]);

	/** 最近列表 + 主目录行数（平台项目行全局索引偏移基准） */
	const listRowCount = rows.filter((row) => row.kind !== 'project').length;
	/** 平台项目行（渲染于运行环境区，索引接续最近列表之后） */
	const projectRows = useMemo(() => rows.filter((row): row is Extract<Row, { kind: 'project' }> => row.kind === 'project'), [rows]);

	useEffect(() => {
		if (selected >= rows.length) {
			setSelected(rows.length > 0 ? rows.length - 1 : 0);
		}
	}, [rows.length, selected]);

	const openRow = useCallback(
		async (row: Row) => {
			if (!shell) {
				setFooterHint(t('ws.needDesktop'));
				return;
			}
			setFooterHint(null);
			// info 打开前置决策：同根 no-op / 聚焦持有 editor 窗口时跳过本窗口挂载
			if (onBeforeOpen && !(await onBeforeOpen(row.path))) {
				onClose();
				return;
			}
			const r = (await shell.invoke('workspace:openPath', row.path)) as { ok: boolean; path?: string; error?: string };
			if (r.ok && r.path) {
				onWorkspaceOpened(r.path);
				onClose();
			} else {
				setFooterHint(formatWorkspaceOpenError(r.error));
				void reloadRecents();
			}
		},
		[shell, onWorkspaceOpened, onBeforeOpen, onClose, reloadRecents, formatWorkspaceOpenError, t]
	);

	const onPickFolder = useCallback(async () => {
		if (!shell) {
			setFooterHint(t('ws.needDesktop'));
			return;
		}
		setFooterHint(null);
		// info 打开前置决策（选目录后同样走独立语义分流）
		const picked = onBeforeOpen
			? await (async () => {
					// info pickFolder 原子选择+挂载，无法先决策后挂载；editor 语义改走 pickDirectory + openPath
					const dir = (await shell.invoke('workspace:pickDirectory')) as { ok?: boolean; canceled?: boolean; path?: string };
					if (!dir?.ok || !dir.path) {
						return null;
					}
					return (await onBeforeOpen(dir.path)) ? { path: dir.path } : { path: null };
				})()
			: await (async () => {
					const r = (await shell.invoke('workspace:pickFolder')) as { ok: boolean; path?: string; error?: string };
					if (!r.ok) {
						if (r.error) {
							setFooterHint(formatWorkspaceOpenError(r.error));
						}
						return null;
					}
					return r.path ? { path: r.path } : null;
				})();
		if (!picked) {
			return;
		}
		if (!picked.path) {
			// info 决策拦截（聚焦/同根）：直接关闭
			onClose();
			return;
		}
		const r = (await shell.invoke('workspace:openPath', picked.path)) as { ok: boolean; path?: string; error?: string };
		if (r.ok && r.path) {
			onWorkspaceOpened(r.path);
			onClose();
		} else {
			setFooterHint(formatWorkspaceOpenError(r.error));
		}
	}, [shell, onWorkspaceOpened, onBeforeOpen, onClose, t, formatWorkspaceOpenError]);

	useEffect(() => {
		if (!open) {
			return;
		}
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				onClose();
				return;
			}
			const t = e.target as HTMLElement | null;
			if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
				return;
			}
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				setSelected((i) => Math.min(i + 1, Math.max(rows.length - 1, 0)));
			}
			if (e.key === 'ArrowUp') {
				e.preventDefault();
				setSelected((i) => Math.max(i - 1, 0));
			}
			if (e.key === 'Enter' && rows.length > 0) {
				e.preventDefault();
				const row = rows[selected];
				if (row) {
					void openRow(row);
				}
			}
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [open, onClose, rows, selected, openRow]);

	if (!open) {
		return null;
	}

	return (
		<div className="ws-modal-backdrop" role="presentation" onClick={onClose}>
			<div
				className="ws-modal"
				role="dialog"
				aria-labelledby="ws-modal-title"
				onClick={(e) => e.stopPropagation()}
			>
				<div className="ws-modal-head">
					<IconFolderPlus className="ws-modal-head-icon" />
					<h2 id="ws-modal-title" className="ws-modal-title">
						{t('ws.title')}
					</h2>
				</div>

				<div className="ws-modal-search-wrap">
					<input
						ref={inputRef}
						type="text"
						className="ws-modal-search"
						placeholder={t('ws.filterPlaceholder')}
						value={query}
						onChange={(e) => {
							setQuery(e.target.value);
							setSelected(0);
						}}
						onKeyDown={(e) => {
							if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
								e.preventDefault();
								if (e.key === 'ArrowDown') {
									setSelected((i) => Math.min(i + 1, Math.max(rows.length - 1, 0)));
								} else {
									setSelected((i) => Math.max(i - 1, 0));
								}
							}
							if (e.key === 'Enter' && rows.length > 0) {
								e.preventDefault();
								const row = rows[selected];
								if (row) {
									void openRow(row);
								}
							}
						}}
					/>
				</div>

				<div className="ws-modal-scroll">
					<div className="ws-modal-section-label">{t('ws.recents')}</div>
					<div className="ws-modal-list" role="listbox" aria-label={t('ws.recentsAria')}>
						{listRowCount === 0 ? (
							<div className="ws-modal-empty">{t('ws.empty')}</div>
						) : (
							rows.slice(0, listRowCount).map((row, i) => (
								<button
									key={row.kind === 'home' ? 'home' : row.path}
									type="button"
									role="option"
									aria-selected={i === selected}
									className={`ws-modal-row ${i === selected ? 'is-selected' : ''}`}
									onMouseEnter={() => setSelected(i)}
									onClick={() => void openRow(row)}
								>
									{row.kind === 'home' ? <IconHome className="ws-modal-row-icon" /> : <IconFolder className="ws-modal-row-icon" />}
									<span className="ws-modal-row-text">
										{row.kind === 'home'
											? t('ws.home')
											: row.kind === 'wsfile'
												? `${row.path.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? row.path}`.replace(/\.yuna-workspace$/i, '')
												: row.path}
										{row.kind === 'wsfile' ? <span className="ws-modal-row-badge">{t('ws.workspaceBadge')}</span> : null}
									</span>
								</button>
							))
						)}
					</div>

					<div className="ws-modal-section-label">{t('ws.runOn')}</div>
					<div className="ws-modal-runon">
						<button type="button" className="ws-modal-runon-row" disabled title={t('common.soon')}>
							<IconDesktop className="ws-modal-row-icon" />
							<span className="ws-modal-row-text">{t('ws.thisPc')}</span>
							<IconChevronRight className="ws-modal-chev" />
						</button>
						<button type="button" className="ws-modal-runon-row" disabled title={t('common.soon')}>
							<IconCloud className="ws-modal-row-icon" />
							<span className="ws-modal-row-text">{t('ws.yunaCloud')}</span>
							<IconChevronRight className="ws-modal-chev" />
						</button>
					</div>

					{projectsLoading && projects.length === 0 ? (
						<div className="ws-modal-empty">{t('ws.projectsLoading')}</div>
					) : projects.length > 0 ? (
						<>
							<div className="ws-modal-section-label">{t('ws.platformProjects')}</div>
							<div className="ws-modal-projects" role="listbox" aria-label={t('ws.platformProjects')}>
								{projectRows.length === 0 ? (
									<div className="ws-modal-empty">{t('ws.noProjectsMatch')}</div>
								) : (
									projectRows.map((row, i) => {
										/** 全局行索引（接续最近列表，保证键盘导航与高亮一致） */
										const globalIndex = listRowCount + i;
										return (
											<button
												key={`project-${row.id}`}
												type="button"
												role="option"
												aria-selected={globalIndex === selected}
												className={`ws-modal-row ${globalIndex === selected ? 'is-selected' : ''}`}
												title={row.path}
												onMouseEnter={() => setSelected(globalIndex)}
												onClick={() => void openRow(row)}
											>
												<IconProject className="ws-modal-row-icon" />
												<span className="ws-modal-row-text">{row.name}</span>
											</button>
										);
									})
								)}
							</div>
						</>
					) : null}
				</div>

				<div className="ws-modal-footer">
					<button type="button" className="ws-modal-footer-btn" onClick={() => void onPickFolder()}>
						<IconFolder className="ws-modal-footer-icon" />
						{t('ws.openFolder')}
					</button>
					<button type="button" className="ws-modal-footer-btn" disabled title={t('common.soon')}>
						<IconServer className="ws-modal-footer-icon" />
						{t('ws.connectSsh')}
					</button>
				</div>
				{footerHint ? <p className="ws-modal-hint">{footerHint}</p> : null}
			</div>
		</div>
	);
}
