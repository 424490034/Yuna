import { useMemo } from 'react';
import { FileTypeIcon } from '../../../../../../../agent-chat/src/components/common/fileTypeIcons';
import { useI18nOptional } from '../../../../../../../agent-chat/src/i18n/I18nContext';

/** 快速切换 overlay 列表项 */
export type QuickSwitchItem = {
	/** tab id */
	id: string;
	/** 展示名（文件名） */
	label: string;
	/** 完整路径（次行描述） */
	filePath: string;
	/** 脏态（未保存圆点标记） */
	dirty?: boolean;
	/** 预览态（斜体） */
	preview?: boolean;
};

/** 快速切换 overlay props */
export type EditorQuickSwitcherProps = {
	/** 列表（MRU 序，首=最近使用） */
	items: readonly QuickSwitchItem[];
	/** 当前选中索引 */
	activeIndex: number;
	/** 确认选中项回调（点击项） */
	onPick: (tabId: string) => void;
	/** 取消回调（点击遮罩/Esc 由父级键序处理） */
	onCancel: () => void;
};

/** Ctrl+Tab 快速切换 overlay（MRU 编辑器面板） */
export function EditorQuickSwitcher({ items, activeIndex, onPick, onCancel }: EditorQuickSwitcherProps) {
	// i18n（Provider 外回退英文）
	const i18n = useI18nOptional();
	// 选中项引用（滚动到可见）
	const listRef = useMemo(() => ({ current: null as HTMLDivElement | null }), []);
	// 空列表不渲染（父级保证）
	if (items.length === 0) {
		return null;
	}
	return (
		<div
			className="ref-quick-switcher"
			role="dialog"
			aria-label={i18n?.t('editor.quickSwitch.aria') ?? 'Switch between opened editors'}
			onMouseDown={onCancel}
		>
			<div className="ref-quick-switcher-panel">
				<div className="ref-quick-switcher-header">
					{i18n?.t('editor.quickSwitch.title') ?? 'Opened Editors'}
				</div>
				<div
					className="ref-quick-switcher-list"
					ref={(el) => {
						listRef.current = el;
					}}
				>
					{items.map((item, idx) => (
						<button
							key={item.id}
							type="button"
							className={`ref-quick-switcher-item${idx === activeIndex ? ' is-active' : ''}`}
							role="option"
							aria-selected={idx === activeIndex}
							onMouseDown={(e) => {
								// 遮罩关闭判定先于按钮：阻止冒泡避免先触发 onCancel
								e.stopPropagation();
							}}
							onClick={() => onPick(item.id)}
						>
							<span className="ref-quick-switcher-item-icon">
								<FileTypeIcon fileName={item.label} isDirectory={false} />
							</span>
							<span className={`ref-quick-switcher-item-label${item.preview ? ' is-preview' : ''}`}>
								{item.label}
							</span>
							{item.dirty ? <span className="ref-quick-switcher-item-dot" aria-label="unsaved" /> : null}
							<span className="ref-quick-switcher-item-desc">{item.filePath}</span>
						</button>
					))}
				</div>
			</div>
		</div>
	);
}
