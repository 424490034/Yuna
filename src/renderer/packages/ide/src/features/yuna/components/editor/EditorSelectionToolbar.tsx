/**
 * EditorSelectionToolbar：Monaco 编辑器选区浮动工具条。
 * 选区非空时由 EditorPane 计算屏幕坐标后渲染在编辑器画布内，提供「添加到对话」动作。
 * 按钮 mousedown 阻止默认行为，避免点击夺焦点导致 Monaco 选区丢失。
 */

type Props = {
	/** 相对编辑器画布的像素定位 */
	top: number;
	/** 相对编辑器画布的像素定位 */
	left: number;
	/** 动作文案 */
	label: string;
	/** 点击「添加到对话」（行范围已在 EditorPane 侧快照，回调无需再读选区） */
	onAddToChat: () => void;
};

export function EditorSelectionToolbar({ top, left, label, onAddToChat }: Props) {
	return (
		<div className="ref-editor-selection-toolbar" style={{ top, left }}>
			<button
				type="button"
				className="ref-editor-selection-toolbar-btn"
				onMouseDown={(e) => e.preventDefault()}
				onClick={onAddToChat}
			>
				{label}
			</button>
		</div>
	);
}
