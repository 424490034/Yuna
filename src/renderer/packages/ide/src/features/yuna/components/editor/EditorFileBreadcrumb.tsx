/**
 * EditorFileBreadcrumb — 编辑器面包屑：文件路径段（点击弹兄弟条目）+ 符号段（点击弹符号列表）。
 * 无 workspaceRoot / symbols / 回调时退化为纯路径展示（向后兼容）。
 */

import { Fragment, useCallback, useMemo, useRef, useState } from 'react';
import { EditorBreadcrumbPicker } from './EditorBreadcrumbPicker';
import type { BreadcrumbPickerItem } from './EditorBreadcrumbPicker';
import { resolveSymbolChain, splitBreadcrumbSegments } from '../../utils/breadcrumbSymbols';
import type { BreadcrumbSymbol, BreadcrumbSegment } from '../../utils/breadcrumbSymbols';
import { MAIN_ROOT_KEY } from '../../utils/workspaceFolders';
import type { TFunction } from '../../i18n';

/** 面包屑 props（workspaceRoot/symbols 可选：缺省退化纯展示） */
interface EditorFileBreadcrumbProps {
	/** 当前文件工作区相对路径 */
	filePath: string;
	/** 翻译函数（浮层标题文案） */
	t: TFunction;
	/** 光标所在行（1 起始；符号链随光标更新的匹配输入） */
	cursorLine?: number;
	/** 当前 tab 归属 rootKey（fs:listDir 通道透传；缺省主项目） */
	tabRootKey?: string;
	/** 文件内符号列表（AppMainWorkspace 经 workspace:lsp:documentSymbol 拉取后传入） */
	breadcrumbSymbols?: BreadcrumbSymbol[];
	/** 符号定位回调（点击符号条目时按行号定位） */
	onBreadcrumbSymbolClick?: (line: number) => void;
	/** 跨文件打开回调（路径段点选文件时按 rootKey 打开） */
	onOpenFileAtLocation?: (relPath: string, line: number, rootKey?: string) => void;
	/** 目录列表拉取器（缺省用 shell.invoke fs:listDir；测试注入用） */
	listDir?: (
		dirRel: string,
		rootKey?: string
	) => Promise<Array<{ name: string; isDirectory: boolean; rel: string }>>;
}

/** 目录条目响应形状（workspaceRpc fs:listDir 实测） */
interface ListDirResp {
	ok?: boolean;
	entries?: Array<{ name: string; isDirectory: boolean; rel: string }>;
}

/** 面包屑浮层状态（段标识 + 锚点元素 + 条目） */
interface BcPickerState {
	/** 触发浮层的段标识（dir:<rel> / sym） */
	segKey: string;
	/** 锚点元素（浮层贴其展开） */
	anchorEl: HTMLElement;
	/** 浮层条目 */
	items: BreadcrumbPickerItem[];
}

/** 缺省目录列表拉取：走 shell.invoke fs:listDir（失败返回空列表） */
async function listDirViaShell(
	dirRel: string,
	rootKey?: string
): Promise<Array<{ name: string; isDirectory: boolean; rel: string }>> {
	const shellApi = window.yunaShell;
	if (!shellApi) {
		return [];
	}
	const raw = (await shellApi.invoke(
		'fs:listDir',
		dirRel,
		{ rootKey: rootKey && rootKey !== MAIN_ROOT_KEY ? rootKey : '' }
	)) as ListDirResp;
	return raw?.ok && Array.isArray(raw.entries) ? raw.entries : [];
}

/** 编辑器面包屑（路径段点击导航 + 符号段点击导航） */
export function EditorFileBreadcrumb({
	filePath,
	t,
	cursorLine,
	tabRootKey,
	breadcrumbSymbols,
	onBreadcrumbSymbolClick,
	onOpenFileAtLocation,
	listDir = listDirViaShell,
}: EditorFileBreadcrumbProps) {
	// 路径分段（纯函数拆段：目录段 + 文件段）
	const segments = useMemo(() => splitBreadcrumbSegments(filePath), [filePath]);
	// 符号列表（未传时为空；纯展示退化）
	const symbols = useMemo(() => breadcrumbSymbols ?? [], [breadcrumbSymbols]);
	// 符号段启用（有符号列表 + 有定位回调才展示符号链）
	const symbolEnabled = symbols.length > 0 && typeof onBreadcrumbSymbolClick === 'function';
	// 光标所在符号链（随 cursorLine 更新；无光标行时不展示）
	const symbolChain = useMemo(
		() => (symbolEnabled && cursorLine != null ? resolveSymbolChain(symbols, cursorLine) : []),
		[symbolEnabled, symbols, cursorLine]
	);
	// 浮层状态（null 隐藏）
	const [picker, setPicker] = useState<BcPickerState | null>(null);
	// 在途目录拉取序号（竞态丢弃旧响应）
	const dirSeqRef = useRef(0);
	// 路径段点击是否启用（需打开回调；目录列表拉取失败时浮层为空列表兜底）
	const pathClickEnabled = typeof onOpenFileAtLocation === 'function';

	// 关闭浮层（Esc/点击外部/选中后统一入口）
	const closePicker = useCallback(() => {
		dirSeqRef.current += 1;
		setPicker(null);
	}, []);

	// 目录段点击：拉取该目录兄弟条目并弹浮层（点目录进入、点文件打开）
	const onDirSegmentClick = useCallback(
		(seg: BreadcrumbSegment, anchorEl: HTMLElement) => {
			if (!pathClickEnabled) {
				return;
			}
			// 目录 rel 取该段的父目录（点 src/renderer 段列 src 下条目）
			const dirRel = seg.rel.includes('/') ? seg.rel.slice(0, seg.rel.lastIndexOf('/')) : '';
			const seq = ++dirSeqRef.current;
			void listDir(dirRel, tabRootKey)
				.then((entries) => {
					// 竞态/已关闭时丢弃
					if (seq !== dirSeqRef.current) {
						return;
					}
					const items: BreadcrumbPickerItem[] = entries.map((ent) => ({
						key: ent.isDirectory ? `dir:${ent.rel}` : `file:${ent.rel}`,
						label: ent.name,
						detail: ent.isDirectory ? undefined : ent.rel,
					}));
					setPicker({ segKey: `dir:${seg.rel}`, anchorEl, items });
				})
				.catch(() => {
					// 拉取失败静默（不弹浮层）
				});
		},
		[pathClickEnabled, listDir, tabRootKey]
	);

	// 符号段点击：弹全量符号列表浮层
	const onSymbolSegmentClick = useCallback(
		(anchorEl: HTMLElement) => {
			const items: BreadcrumbPickerItem[] = symbols.map((s) => ({
				key: `sym:${s.line}:${s.name}`,
				label: s.name,
				detail: `${s.kind}${s.container ? ` · ${s.container}` : ''}`,
			}));
			setPicker({ segKey: 'sym', anchorEl, items });
		},
		[symbols]
	);

	// 浮层选中分发：符号定位 / 目录进入 / 文件打开
	const onPickerPick = useCallback(
		(item: BreadcrumbPickerItem) => {
			const ctx = picker;
			closePicker();
			if (!ctx) {
				return;
			}
			// 符号条目：key 形如 sym:<line>:<name>，按行号定位
			if (item.key.startsWith('sym:')) {
				const line = Number(item.key.split(':')[1]);
				if (Number.isFinite(line) && line >= 1) {
					onBreadcrumbSymbolClick?.(line);
				}
				return;
			}
			if (!onOpenFileAtLocation) {
				return;
			}
			// 目录条目：进入该目录（尝试打开同名文件；目标不存在时主进程拒绝，链路静默）
			if (item.key.startsWith('dir:')) {
				const targetDir = item.key.slice(4);
				const fileName = filePath.replace(/\\/g, '/').split('/').pop() ?? '';
				if (fileName) {
					onOpenFileAtLocation(`${targetDir}/${fileName}`, 1, tabRootKey || undefined);
				}
				return;
			}
			// 文件条目：直接打开
			if (item.key.startsWith('file:')) {
				onOpenFileAtLocation(item.key.slice(5), 1, tabRootKey || undefined);
			}
		},
		[picker, closePicker, onBreadcrumbSymbolClick, onOpenFileAtLocation, tabRootKey, filePath]
	);

	// 空路径：纯展示兜底
	if (segments.length === 0) {
		return <div className="ref-editor-breadcrumb-inner" aria-label={filePath} />;
	}

	return (
		<div className="ref-editor-breadcrumb-inner" aria-label={filePath}>
			{segments.map((seg, i) => {
				// 目录段可点击（有打开回调时）；文件段仅高亮展示
				const clickable = !seg.isFile && pathClickEnabled;
				return (
					<Fragment key={seg.rel}>
						{i > 0 ? (
							<span className="ref-editor-bc-sep" aria-hidden>
								›
							</span>
						) : null}
						{clickable ? (
							<button
								type="button"
								className="ref-editor-bc-part ref-editor-bc-part--link"
								onClick={(e) => onDirSegmentClick(seg, e.currentTarget)}
							>
								{seg.name}
							</button>
						) : (
							<span className={seg.isFile ? 'ref-editor-bc-current' : 'ref-editor-bc-part'}>
								{seg.name}
							</span>
						)}
					</Fragment>
				);
			})}
			{symbolChain.length > 0 ? (
				<Fragment>
					<span className="ref-editor-bc-sep" aria-hidden>
						›
					</span>
					<button
						type="button"
						className="ref-editor-bc-symbol"
						title={t('breadcrumb.symbols')}
						onClick={(e) => onSymbolSegmentClick(e.currentTarget)}
					>
						{symbolChain.map((s) => s.name).join('.')}
					</button>
				</Fragment>
			) : null}
			{picker ? (
				<EditorBreadcrumbPicker
					anchorEl={picker.anchorEl}
					items={picker.items}
					title={picker.segKey.startsWith('sym:') ? t('breadcrumb.symbols') : t('breadcrumb.pickSiblings')}
					onPick={onPickerPick}
					onClose={closePicker}
				/>
			) : null}
		</div>
	);
}
