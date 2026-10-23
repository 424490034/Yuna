// info 外部调用分组的选项卡片：单选卡（浏览器引擎）与开关卡（电脑操作）共用同一视觉外壳

import type { ReactNode } from 'react';

/** 卡片公共外观属性 */
interface CardVisualProps {
	/** 选项图标节点（内联 SVG，颜色由容器 color 令牌驱动，随主题切换） */
	icon: ReactNode;
	/** 选项名称 */
	title: string;
	/** 选项描述 */
	description: string;
	/** 是否处于选中 / 开启态 */
	selected: boolean;
}

/** 视觉外壳属性（图标 + 文案 + 右侧控件） */
interface CardShellProps {
	/** 选项图标节点（内联 SVG，颜色由容器 color 令牌驱动，随主题切换） */
	icon: ReactNode;
	/** 选项名称 */
	title: string;
	/** 选项描述 */
	description: string;
	/** 右侧附加控件（开关卡传入开关按钮） */
	control?: ReactNode;
}

/** 卡片视觉外壳：图标 + 名称 + 描述 + 右侧控件（无控件时展示选中标记） */
function CapabilityCardShell({
	icon,
	title,
	description,
	control,
}: CardShellProps) {
	/** 选中标记占位（纯装饰，语义由外层 aria 承载；常驻渲染避免选中时布局跳动） */
	const selectionMark = <span className="ref-settings-capability-card-check" aria-hidden />;
	return (
		<>
			<span className="ref-settings-capability-card-icon" aria-hidden>{icon}</span>
			<span className="ref-settings-capability-card-text">
				<span className="ref-settings-capability-card-title">{title}</span>
				<span className="ref-settings-capability-card-desc">{description}</span>
			</span>
			{control ?? selectionMark}
		</>
	);
}

/** 单选卡属性 */
interface RadioCardProps extends CardVisualProps {
	/** 选中该档位 */
	onSelect: () => void;
	/** 单选组内的 Tab 停靠点（roving tabindex） */
	tabIndex: number;
	/** 卡片 DOM 引用登记（方向键切换后移焦用） */
	buttonRef: (el: HTMLButtonElement | null) => void;
}

/** 单选卡：整卡即 role=radio 按钮，点击或方向键切换档位 */
export function CapabilityRadioCard({
	icon,
	title,
	description,
	selected,
	onSelect,
	tabIndex,
	buttonRef,
}: RadioCardProps) {
	return (
		<button
			type="button"
			role="radio"
			aria-checked={selected}
			tabIndex={tabIndex}
			ref={buttonRef}
			className={`ref-settings-capability-card ${selected ? 'is-selected' : ''}`}
			onClick={onSelect}
		>
			<CapabilityCardShell
				icon={icon}
				title={title}
				description={description}
			/>
		</button>
	);
}

/** 开关卡属性 */
interface ToggleCardProps extends CardVisualProps {
	/** 开关无障碍名称 */
	ariaLabel: string;
	/** 切换开启状态 */
	onToggle: () => void;
}

/** 开关卡：整卡即 role=switch 按钮（与单选卡同构），右侧开关为纯视觉轨道 */
export function CapabilityToggleCard({
	icon,
	title,
	description,
	selected,
	ariaLabel,
	onToggle,
}: ToggleCardProps) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={selected}
			aria-label={ariaLabel}
			className={`ref-settings-capability-card ref-settings-capability-card--toggle ${
				selected ? 'is-selected' : ''
			}`}
			onClick={onToggle}
		>
			<CapabilityCardShell
				icon={icon}
				title={title}
				description={description}
				control={
					<span
						className={`ref-settings-toggle ${selected ? 'is-on' : ''}`}
						aria-hidden
					>
						<span className="ref-settings-toggle-knob" />
					</span>
				}
			/>
		</button>
	);
}
