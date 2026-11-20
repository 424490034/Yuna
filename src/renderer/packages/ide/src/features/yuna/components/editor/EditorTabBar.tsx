import { FileTypeIcon } from '../common/fileTypeIcons';
import { voidShellDebugLog } from '../../utils/tabCloseDebug';
import { useAppShellGitFiles } from '../shell/appShellContexts';
import { useI18nOptional } from '../../i18n/I18nContext';

export type { PendingReveal } from '../../utils/pendingReveal';
import type { PendingReveal } from '../../utils/pendingReveal';

export type MarkdownTabView = 'source' | 'preview';

export type EditorTab = {
	id: string;
	filePath: string;
	dirty: boolean;
	/** 所属 folder 键；缺省为主项目（旧 tab 无该字段，保持兼容） */
	rootKey?: string;
	/** 参考项目 tab 的消歧展示名（`项目名 • 相对路径`），主项目 tab 不设置 */
	displayName?: string;
	/** 未保存内容缓冲，切页恢复用（保存成功或还原后清空） */
	draft?: string;
	/** 编辑器内容加载失败标记（大文件/二进制等占位提示禁止落盘） */
	loadError?: boolean;
	/** 仅 `.md` / `.mdx`：当前为源码编辑或 Markdown 预览 */
	markdownView?: MarkdownTabView;
	/** 固定标签（不被预览替换、批量关闭保留、排序置顶；组内以 pinnedTabIds 为准，池记录供 UI 渲染） */
	pinned?: boolean;
	/** 预览态标签（斜体渲染，下一个预览打开时被替换；组内以 previewTabId 为准，池记录供 UI 渲染） */
	preview?: boolean;
	/** 钉住区标签（tab 栏最左固定可见区；组内以 stickyTabIds 为准，视图投影字段） */
	sticky?: boolean;
	/** 多选态标签（顶条高亮；组内以 selectedTabIds 为准，视图投影字段） */
	selected?: boolean;
	/** 只读标签：禁止任何写入路径（保存/另存为/还原/替换），编辑器进入只读模式 */
	readonly?: boolean;
	/** 虚拟只读文档（Git 错误输出等）：内容由内存提供，不落盘、不参与布局持久化恢复 */
	virtualContent?: { uri: string; language: string };
	/** 待定位区间（1-based 行，可选列）：随打开请求走，由承载该 tab 的编辑器实例在模型就绪后消费一次并清除 */
	pendingReveal?: PendingReveal;
	/** SVG 媒体 tab 以文本方式打开（缺省图片预览；仅 SVG 支持互切） */
	mediaAsText?: boolean;
};

/** porcelain XY → tab 文件名 git 着色类（与文件树徽标同色板） */
function tabGitClass(xy: string | undefined): string {
	const k = (xy ?? '').replace(/\./g, '').slice(-1).toLowerCase();
	switch (k) {
		case 'u':
			return ' ref-tab-label--git-u';
		case 'a':
			return ' ref-tab-label--git-a';
		case 'd':
			return ' ref-tab-label--git-d';
		case 'i':
			return ' ref-tab-label--git-i';
		case 'm':
			return ' ref-tab-label--git-m';
		default:
			return '';
	}
}

type Props = {
	tabs: EditorTab[];
	activeTabId: string | null;
	onSelect: (id: string) => void;
	onClose: (id: string) => void;
};

export function EditorTabBar({ tabs, activeTabId, onSelect, onClose }: Props) {
	// info 主项目 tab 的 git 状态着色（与文件树徽标同源；参考项目 tab 不参与主项目状态表）
	const { gitPathStatus } = useAppShellGitFiles();
	// i18n（Provider 外回退英文原文，与 EditorTabItem 同款）
	const i18n = useI18nOptional();
	if (tabs.length === 0) {
		return null;
	}

	return (
		<div className="ref-tab-bar" role="tablist">
			{tabs.map((tab) => {
				const basename = tab.filePath.split(/[\\/]/).pop() ?? tab.filePath;
				// info 参考项目 tab 显示消歧名（项目名 • 相对路径），主项目 tab 保持纯文件名
				const label = tab.displayName ?? basename;
				const isActive = tab.id === activeTabId;
				// info git 着色仅主项目 tab（参考根状态不在主项目 pathStatus 表内）
				const gitClass =
					tab.rootKey === undefined || tab.rootKey === 'main'
						? tabGitClass(gitPathStatus[tab.filePath.trim().replace(/\\/g, '/')]?.xy)
						: '';
				return (
					<div
						key={tab.id}
						className={`ref-tab-item ${isActive ? 'is-active' : ''} ${tab.dirty ? 'is-dirty' : ''}`}
					>
						<div
							role="tab"
							aria-selected={isActive}
							className="ref-tab-main"
							tabIndex={0}
							title={tab.filePath}
							onClick={() => {
								voidShellDebugLog('editor-file-tab-select', {
									tabId: tab.id,
									activeTabId,
									tabIds: tabs.map((x) => x.id),
								});
								onSelect(tab.id);
							}}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									onSelect(tab.id);
								}
							}}
							// info 中键直接关闭标签（VS Code 惯例）
							onAuxClick={(e) => {
								if (e.button !== 1) return;
								e.preventDefault();
								e.stopPropagation();
								onClose(tab.id);
							}}
						>
							<span className="ref-tab-icon">
								<FileTypeIcon fileName={basename} isDirectory={false} />
							</span>
							<span className={`ref-tab-label${gitClass}`}>{label}</span>
							{tab.dirty ? <span className="ref-tab-dot" aria-label={i18n?.t('editor.unsavedAria') ?? 'unsaved'} /> : null}
						</div>
						<button
							type="button"
							className="ref-tab-close"
							onMouseDown={(e) => {
								if (e.button !== 0) return;
								voidShellDebugLog('editor-file-tab-close-mousedown', {
									tabId: tab.id,
									activeTabId,
									button: e.button,
									tabIds: tabs.map((x) => x.id),
								});
								e.preventDefault();
								e.stopPropagation();
								onClose(tab.id);
							}}
							onClick={(e) => {
								voidShellDebugLog('editor-file-tab-close-click', {
									tabId: tab.id,
									activeTabId,
									button: e.button,
									tabIds: tabs.map((x) => x.id),
								});
								e.preventDefault();
								e.stopPropagation();
								onClose(tab.id);
							}}
							aria-label={`Close ${basename}`}
						>
							<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
								<path d="M8 8.707l3.646 3.647.708-.708L8.707 8l3.647-3.646-.708-.708L8 7.293 4.354 3.646l-.708.708L7.293 8l-3.647 3.646.708.708L8 8.707z" />
							</svg>
						</button>
					</div>
				);
			})}
		</div>
	);
}

/** Generate a stable tab id from a file path */
export function tabIdFromPath(filePath: string): string {
	return `tab:${filePath.replace(/\\/g, '/')}`;
}
