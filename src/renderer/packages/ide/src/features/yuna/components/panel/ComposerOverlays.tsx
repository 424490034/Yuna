// info 面板内 Composer 浮层（+ / @ / 斜杠 / URL）：统一挂载到 .yuna-scope
import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { getYunaPopupContainer } from '../../utils/yunaPopupContainer';
import { ComposerPlusMenu, type ComposerMode } from '../menus/ComposerPlusMenu';
import { ComposerAtMenu } from '../menus/ComposerAtMenu';
import { ComposerSlashMenu } from '../menus/ComposerSlashMenu';
import { ComposerUrlCompletionMenu } from '../menus/ComposerUrlCompletionMenu';
import type { UseComposerKnowledgeBasesResult } from '../../hooks/useComposerKnowledgeBases';

// info 宿主受控知识库对象：选择状态由宿主维护，控制器不再创建内部列表状态
export type ComposerKnowledgeBasesControl = Pick<
	UseComposerKnowledgeBasesResult,
	'bases' | 'selectedIds' | 'toggle' | 'add' | 'remove' | 'refresh' | 'loading' | 'error'
>;

// info 四个菜单的可配置属性（去掉由本组件统一注入的 container）
export type ComposerPlusOverlayProps = Omit<ComponentProps<typeof ComposerPlusMenu>, 'container'>;
export type ComposerAtOverlayProps = Omit<ComponentProps<typeof ComposerAtMenu>, 'container'>;
export type ComposerSlashOverlayProps = Omit<ComponentProps<typeof ComposerSlashMenu>, 'container'>;
export type ComposerUrlOverlayProps = Omit<ComponentProps<typeof ComposerUrlCompletionMenu>, 'container'>;

// info 面板浮层配置：锚点/打开状态/选择回调均由宿主控制器提供
export interface ComposerOverlaysConfig {
	// info + 菜单（锚点、打开态、模式与技能/知识库选择）
	plusMenu: ComposerPlusOverlayProps;
	// info @ 菜单（光标锚点、候选与选中）
	atMenu: ComposerAtOverlayProps;
	// info 斜杠命令/技能菜单（光标锚点、候选与选中）
	slashMenu: ComposerSlashOverlayProps;
	// info internal-URL 补全菜单（光标锚点、候选与选中）
	urlMenu: ComposerUrlOverlayProps;
}

// info 面板浮层能力开关（嵌入宿主开启；IDE 由 AppShellOverlays 承载，不传即关闭）
export interface ComposerOverlaysCapability {
	// info 是否启用面板内浮层
	enabled: boolean;
	// info 模式行选择回调（缺省仅关闭菜单）
	onSelectMode?: (mode: ComposerMode) => void;
	// info 宿主不支持的模式（置灰并给出说明）
	disabledModes?: ComposerMode[];
	// info 宿主受控知识库选择（未传时由面板内部 hook 维护，IDE 行为不变）
	knowledgeBases?: ComposerKnowledgeBasesControl;
	// info 本轮联网搜索开关（宿主传入时 + 菜单展示切换行）
	webSearch?: boolean;
	onToggleWebSearch?: (next: boolean) => void;
}

// info 浮层组件入参
export interface ComposerOverlaysProps {
	// info 四个菜单完整配置
	config: ComposerOverlaysConfig;
	// info 宿主不支持的模式（透传 + 菜单禁用）
	disabledModes?: ComposerMode[];
}

// info 在面板 DOM 内解析最近的 .yuna-scope，解析完成前不渲染浮层，避免首帧逃逸到 body
export function ComposerOverlays({ config, disabledModes }: ComposerOverlaysProps) {
	const anchorRef = useRef<HTMLSpanElement | null>(null);
	const [container, setContainer] = useState<HTMLElement | null>(null);

	// info 挂载后按面板作用域解析挂载容器
	useLayoutEffect(() => {
		setContainer(getYunaPopupContainer(anchorRef.current));
	}, []);

	return (
		<>
			{/* info 隐藏锚点：仅用于定位 yuna 作用域，不参与布局与无障碍树 */}
			<span ref={anchorRef} hidden aria-hidden />
			{container ? (
				<>
					<ComposerPlusMenu
						{...config.plusMenu}
						disabledModes={disabledModes}
						container={container}
					/>
					<ComposerAtMenu {...config.atMenu} container={container} />
					<ComposerSlashMenu {...config.slashMenu} container={container} />
					<ComposerUrlCompletionMenu {...config.urlMenu} container={container} />
				</>
			) : null}
		</>
	);
}
