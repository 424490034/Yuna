import { FileTypeIcon } from '../../common/fileTypeIcons';
import { useAppShellGitFiles } from '../../shell/appShellContexts';
import { DROP_MIME, encodeDropPayload } from '../useEditorDropTarget';
import type { EditorTab } from '../EditorTabBar';
import type { EditorTabContextAction } from './EditorTabContextMenu';
import { useI18nOptional } from '../../../i18n/I18nContext';

/** 单个编辑器标签：视觉复刻现有 ref-tab-item（图标 + 文件名 + git 着色 + dirty 点 + 关闭钮） */
export type EditorTabItemProps = {
	/** 标签数据（tab 池记录） */
	tab: EditorTab;
	/** 是否为本组活动标签 */
	isActive: boolean;
	/** 本 tab 在组内标签序列中的索引（组内拖拽绝对插入位计算用） */
	index: number;
	/** 所属组 id */
	groupId: string;
	/** 激活标签回调 */
	onSelect: (groupId: string, tabId: string) => void;
	/** 关闭标签回调 */
	onClose: (groupId: string, tabId: string) => void;
	/** 标签右键回调（菜单坐标与目标由父级状态持有） */
	onContextMenu?: (groupId: string, tabId: string, x: number, y: number) => void;
	/** 右键菜单动作分发（双击转正复用 keepOpen 语义） */
	onContextAction?: (groupId: string, tabId: string, action: EditorTabContextAction['id']) => void;
	/** 拖放动作分发（组内重排 index / 跨组目标组与分区；由父级决定具体命令） */
	onDropAction?: (
		sourceGroupId: string,
		tabId: string,
		targetGroupId: string,
		opts: { toIndex?: number; zone?: 'left' | 'right' | 'up' | 'down' | 'center'; copy: boolean }
	) => void;
	/** 脏标签着色高亮（highlightModifiedTabs 设置，默认关） */
	highlightModified?: boolean;
};

/** porcelain XY → 标签文件名 git 着色类（与文件树徽标同色板） */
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

/** 编辑器标签单项（组内） */
export function EditorTabItem({
	tab,
	isActive,
	index,
	groupId,
	onSelect,
	onClose,
	onContextMenu,
	onContextAction,
	onDropAction,
	highlightModified = false,
}: EditorTabItemProps) {
	// 主项目 tab 的 git 状态着色（参考项目 tab 不参与主项目状态表）
	const { gitPathStatus } = useAppShellGitFiles();
	// i18n（Provider 外回退英文）
	const i18n = useI18nOptional();
	// 标签展示名：参考项目用消歧名，主项目用纯文件名
	const basename = tab.filePath.split(/[\\/]/).pop() ?? tab.filePath;
	const label = tab.displayName ?? basename;
	// git 着色仅主项目 tab
	const gitClass =
		tab.rootKey === undefined || tab.rootKey === 'main'
			? tabGitClass(gitPathStatus[tab.filePath.trim().replace(/\\/g, '/')]?.xy)
			: '';

	return (
		<div
			className={`ref-tab-item ${isActive ? 'is-active' : ''} ${tab.dirty ? 'is-dirty' : ''} ${
				highlightModified && tab.dirty ? 'is-dirty-highlight' : ''
			} ${tab.preview ? 'is-preview' : ''} ${tab.pinned ? 'is-pinned' : ''}`}
			draggable
			onDragStart={(e) => {
				// 拖拽载荷：源组 + tab id（供跨组判定）；Ctrl/Alt 由 drop 侧事件读取
				e.dataTransfer.setData(DROP_MIME, encodeDropPayload(groupId, tab.id));
				e.dataTransfer.effectAllowed = 'copyMove';
			}}
			onDragOver={(e) => {
				// 组内重排命中提示
				if (e.dataTransfer.types.includes(DROP_MIME)) {
					e.preventDefault();
					e.dataTransfer.dropEffect = 'move';
				}
			}}
			onDrop={(e) => {
				const raw = e.dataTransfer.getData(DROP_MIME);
				if (!raw || !onDropAction) return;
				e.preventDefault();
				e.stopPropagation();
				// 前半/后半判定目标绝对插入位（移除自身后：前半=原位，后半=原位+1）
				const rect = e.currentTarget.getBoundingClientRect();
				const toIndex = e.clientX < rect.left + rect.width / 2 ? index : index + 1;
				onDropAction(groupId, tab.id, groupId, { toIndex, copy: e.ctrlKey });
			}}
		>
			<div
				role="tab"
				aria-selected={isActive}
				className="ref-tab-main"
				tabIndex={0}
				title={tab.filePath}
				onClick={() => onSelect(groupId, tab.id)}
				onKeyDown={(e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						onSelect(groupId, tab.id);
					}
				}}
				// 中键直接关闭标签（编辑器惯例）
				onAuxClick={(e) => {
					if (e.button !== 1) return;
					e.preventDefault();
					e.stopPropagation();
					onClose(groupId, tab.id);
				}}
				// 双击转正预览标签（keepOpen 语义，无预览态时 no-op 由 glue 判定）
				onDoubleClick={() => {
					onContextAction?.(groupId, tab.id, 'keepOpen');
				}}
				// 右键弹出标签菜单（坐标随事件）
				onContextMenu={(e) => {
					if (!onContextMenu) return;
					e.preventDefault();
					onContextMenu(groupId, tab.id, e.clientX, e.clientY);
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
					e.preventDefault();
					e.stopPropagation();
					onClose(groupId, tab.id);
				}}
				onClick={(e) => {
					e.preventDefault();
					e.stopPropagation();
				}}
				aria-label={i18n?.t('editor.closeTabAria', { file: basename }) ?? `Close ${basename}`}
			>
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
					<path d="M8 8.707l3.646 3.647.708-.708L8.707 8l3.647-3.646-.708-.708L8 7.293 4.354 3.646l-.708.708L7.293 8l-3.647 3.646.708.708L8 8.707z" />
				</svg>
			</button>
		</div>
	);
}
