/**
 * EditorGroupEmptyLayer：空组覆盖层（水印容器 + 关闭钮 + 双击/中键/右键交互）。
 * 官方语义：空容器双击新建、中键关闭组、右键弹空组菜单；仅 tabs.length===0 时渲染。
 */

import { EmptyEditorGroupContext } from './EmptyEditorGroupContext';
import { useI18nOptional } from '../../../../../../../agent-chat/src/i18n/I18nContext';

/** 空组交互动作（拆分方向/关闭组） */
export type EmptyGroupAction = 'splitUp' | 'splitDown' | 'splitLeft' | 'splitRight' | 'closeGroup';

/** 组件入参 */
export interface EditorGroupEmptyLayerProps {
	/** 组 id */
	groupId: string;
	/** 是否活动组（非活动空组才显示右上关闭钮） */
	isActiveGroup: boolean;
	/** 右键菜单坐标（null 隐藏；宿主 onContextMenu 捕获后传入） */
	menu: { x: number; y: number } | null;
	/** 关闭菜单回调 */
	onCloseMenu: () => void;
	/** 空组菜单动作分发（拆分/关闭组） */
	onEmptyGroupAction?: (groupId: string, action: EmptyGroupAction) => void;
	/** 关闭空组回调 */
	onCloseEmptyGroup?: (groupId: string) => void;
}

/** 空组覆盖层（水印容器 + 右键菜单；非空组菜单隐藏时仅渲染水印） */
export function EditorGroupEmptyLayer({
	groupId,
	isActiveGroup,
	menu,
	onCloseMenu,
	onEmptyGroupAction,
	onCloseEmptyGroup,
}: EditorGroupEmptyLayerProps) {
	// i18n（Provider 外回退英文）
	const i18n = useI18nOptional();
	return (
		<>
			{/* 空态水印容器（右上关闭钮仅非活动空组显示） */}
			<div className="ref-editor-group-empty">
				<div className="ref-editor-group-empty-card">
					{onCloseEmptyGroup && !isActiveGroup ? (
						<button
							type="button"
							className="ref-editor-group-empty-close"
							aria-label={i18n?.t('editor.closeGroupAria') ?? 'Close group'}
							onClick={() => onCloseEmptyGroup(groupId)}
						>
							<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
								<path d="M8 8.707l3.646 3.647.708-.708L8.707 8l3.647-3.646-.708-.708L8 7.293 4.354 3.646l-.708.708L7.293 8l-3.647 3.646.708.708L8 8.707z" />
							</svg>
						</button>
					) : null}
				</div>
			</div>
			{menu ? (
				<EmptyEditorGroupContext
					x={menu.x}
					y={menu.y}
					onClose={onCloseMenu}
					onAction={(action) => {
						onCloseMenu();
						onEmptyGroupAction?.(groupId, action);
					}}
				/>
			) : null}
		</>
	);
}
