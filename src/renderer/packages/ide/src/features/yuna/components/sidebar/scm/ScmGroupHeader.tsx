import { useCallback, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { IconChevron, IconCloseSmall, IconDiff, IconPlus, IconTrash } from '../../common/icons';
import type { ScmGroup } from './types';

/** 分组头动作图标标识 */
export type ScmGroupActionIcon = 'add' | 'remove' | 'discard' | 'diff';

/** 分组头动作按钮描述 */
export interface ScmGroupAction {
	/** 动作唯一键 */
	key: string;
	/** 悬浮标题与无障碍名称 */
	title: string;
	/** 图标标识 */
	icon: ScmGroupActionIcon;
	/** 是否禁用 */
	disabled?: boolean;
	/** 是否为危险动作 */
	danger?: boolean;
	/** 点击回调 */
	onClick(): void;
}

/** 分组头组件入参 */
export interface ScmGroupHeaderProps {
	/** 分组数据 */
	group: ScmGroup;
	/** 是否折叠 */
	collapsed: boolean;
	/** 分组展示名 */
	label: string;
	/** 切换折叠状态 */
	onToggle(): void;
	/** 动作按钮集合 */
	actions: ReadonlyArray<ScmGroupAction>;
	/** 右键菜单回调 */
	onContextMenu?(event: ReactMouseEvent): void;
}

/** 按标识渲染动作图标 */
function GroupActionGlyph({ icon }: { icon: ScmGroupActionIcon }) {
	switch (icon) {
		case 'add':
			return <IconPlus className="ref-scmv-action-glyph" />;
		case 'remove':
			return <IconCloseSmall className="ref-scmv-action-glyph" />;
		case 'discard':
			return <IconTrash className="ref-scmv-action-glyph" />;
		case 'diff':
		default:
			return <IconDiff className="ref-scmv-action-glyph" />;
	}
}

/** 分组头：折叠箭头 + 名称 + 数量 + 动作按钮，点击整行切换折叠 */
export function ScmGroupHeader({ group, collapsed, label, onToggle, actions, onContextMenu }: ScmGroupHeaderProps) {
	/** 头部点击切换折叠 */
	const handleClick = useCallback(() => {
		onToggle();
	}, [onToggle]);

	/** 键盘 Enter/Space 切换折叠 */
	const handleKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLDivElement>) => {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				onToggle();
			}
		},
		[onToggle],
	);

	return (
		<div
			className={`ref-scmv-group-head${collapsed ? ' is-collapsed' : ''}`}
			role="button"
			tabIndex={0}
			aria-expanded={!collapsed}
			data-group={group.id}
			onClick={handleClick}
			onKeyDown={handleKeyDown}
			onContextMenu={onContextMenu}
		>
			<span className="ref-scmv-group-twistie">
				<IconChevron className={`ref-scmv-twistie${collapsed ? ' is-collapsed' : ''}`} />
			</span>
			<span className="ref-scmv-group-name">{label}</span>
			<span className="ref-scmv-group-count">{group.resources.length}</span>
			<div className="ref-scmv-group-actions">
				{actions.map((action) => (
					<button
						key={action.key}
						type="button"
						className={`ref-scmv-group-action${action.danger ? ' is-danger' : ''}`}
						data-icon={action.icon}
						title={action.title}
						aria-label={action.title}
						disabled={action.disabled}
						onClick={(event) => {
						// 动作按钮不触发行折叠
						event.stopPropagation();
							action.onClick();
						}}
					>
						<GroupActionGlyph icon={action.icon} />
					</button>
				))}
			</div>
		</div>
	);
}
