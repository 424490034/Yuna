/**
 * useExplorerDragDropTypes — 资源管理器拖拽编排的参数与事件绑定契约（拆分模块共用，纯类型无运行时依赖）。
 */

import type { DragEvent } from 'react';
import type { ExplorerRow } from '../flattenRows';
import type { ExplorerSelectionState } from '../behaviorTable';
import type { WorkspaceExplorerActions } from '../types';
import type { TFunction } from '../../i18n';

/** 投放前确认信息（destRel=目标目录相对路径；segmentIndex=压缩链命中段索引） */
export type ExplorerDropConfirmInfo = {
	/** 投放语义 */
	mode: 'move' | 'copy' | 'import';
	/** 目标目录展示名（压缩链命中段优先展示真实段路径） */
	destLabel: string;
	/** 目标目录相对路径 */
	destRel: string;
	/** 条目数量 */
	count: number;
	/** 压缩链命中段索引（未命中压缩段时缺省） */
	segmentIndex?: number;
};

/** hook 参数 */
export type UseExplorerDragDropParams = {
	/** 可见行（拖拽源条目定位 + 投放落点解析） */
	rows: ExplorerRow[];
	/** 当前选择（拖拽行在多选集合内时整批携带） */
	selection: ExplorerSelectionState;
	/** 动作桥解析（按行所属根取 moveEntries/importEntries；null=该根禁用拖拽与投放） */
	actionsOfRow: (row: ExplorerRow | null) => WorkspaceExplorerActions | null;
	/** 行所属根键解析（row=null 时取焦点根，用于在途载荷根校验与空白区投放） */
	rootKeyOfRow: (row: ExplorerRow | null) => string;
	/** 渲染层 shell（仓外文件经 getPathForFile 解析绝对路径） */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 展开集合（键 rootKey:rel；悬停防重与投放成功展开判定） */
	expanded: ReadonlySet<string>;
	/** 确保目录已加载（悬停自动展开前拉取子列表） */
	ensureDirLoaded: (rootKey: string, rel: string) => Promise<void>;
	/** 切换目录展开（悬停自动展开 + 投放成功展开） */
	toggleDir: (rootKey: string, rel: string) => void;
	/** 手动刷新（投放成功后即时重拉已加载目录） */
	refresh: () => void;
	/** 是否启用拖拽（explorer.enableDragAndDrop） */
	enabled?: boolean;
	/** 投放落点展示名（确认文案用） */
	describeDest?: (row: ExplorerRow | null) => string;
	/** 投放前确认（explorer.confirmDragAndDrop；返回 false 取消） */
	beforeDrop?: (info: ExplorerDropConfirmInfo) => Promise<boolean>;
	/** 仓外导入完成回调（成功/失败都回调，用于覆盖确认弹窗确定性收口） */
	onExternalImportSettled?: (result: { ok: boolean }) => void;
	/** 根重排执行完成回调（成功/失败都回调，用于重排确认弹窗确定性收口） */
	onRootReorderSettled?: (ok: boolean) => void;
	/** 根目录重排（多根资源管理器；仅参考根可排） */
	onReorderRoots?: (sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => void;
	/** 可重排根键集合（主根不参与） */
	reorderableRootKeys?: readonly string[];
	/** 行相对路径 → 绝对路径（树拖出编辑器区开档用；缺失返回 null 且该批不带 uri-list） */
	resolveAbsPath?: (rootKey: string, relPath: string) => string | null;
	/** 只读判定（目标目录/条目命中只读规则时拒绝投放） */
	isReadonlyRel?: (rootKey: string, rel: string, isDir: boolean) => boolean;
	/** 目标目录已有子项名集合（仓外拖入同名冲突预判） */
	existingNamesOf?: (rootKey: string, destRel: string) => Promise<ReadonlySet<string>>;
	/** 同名覆盖确认（返回 true 时以确认名单 overwriteNames 重试） */
	confirmOverwrite?: (info: { names: string[]; destLabel: string }) => Promise<boolean>;
	/** 根重排确认（root→root 拖拽专用） */
	beforeReorderRoots?: (info: {
		sourceRootKey: string;
		targetRootKey: string;
		position: 'before' | 'after';
	}) => Promise<boolean>;
	/** 拖入单个文件后自动打开（explorer.autoOpenDroppedFile） */
	autoOpenDroppedFile?: boolean;
	/** 文件打开回调（自动打开拖入文件用） */
	onOpenFile?: (rel: string, rootKey: string, opts?: { pinned?: boolean; preserveFocus?: boolean }) => void;
	/** 树滚动容器（拖拽边缘自动滚动宿主） */
	scrollContainer?: () => HTMLElement | null;
	/** 错误提示通道（投放失败时与 Ctrl+V 同口径提示） */
	notifyError?: (msg: string) => void;
	/** 翻译函数（投放失败文案本地化；缺省使用内置中文） */
	t?: TFunction;
};

/** 事件绑定（row=null 表示树空白区=仓根投放目标） */
export type ExplorerDragDropBinding = {
	/** 当前投放高亮行键（空白区映射到根行键） */
	dropTargetKey: string | null;
	/** 根重排插入线（before/after 目标行） */
	dropIndicator: { key: string; position: 'before' | 'after' } | null;
	/** 行拖拽开始（写 MIME 载荷 + effectAllowed=move；无动作桥/截断标记行拒绝） */
	onRowDragStart: (e: DragEvent, row: ExplorerRow) => void;
	/** 行/空白区拖入（可投放才 preventDefault 并给光标语义；行事件阻止冒泡防双高亮） */
	onRowDragOver: (e: DragEvent, row: ExplorerRow | null) => void;
	/** 行/空白区拖离（清除本行高亮；容器级需确认真正离开） */
	onRowDragLeave: (e: DragEvent, row: ExplorerRow | null) => void;
	/** 行/空白区放下（仓内=移动，仓外=导入；二次门禁兜底） */
	onRowDrop: (e: DragEvent, row: ExplorerRow | null) => void;
	/** 拖拽结束（清在途载荷与投放态） */
	onDragEnd: () => void;
};
