// info 面板内 Composer 浮层挂载器：控制器产出配置并回填输入区同步/键盘回调
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import type { AtComposerSlot } from '../../hooks/useComposerAtMention';
import type { ComposerMode } from '../menus/ComposerPlusMenu';
import { ComposerOverlays } from './ComposerOverlays';
import { useComposerOverlaysController } from './useComposerOverlaysController';
import type { UseComposerOverlaysControllerParams } from './composerOverlaysTypes';

// info 输入区回调桥：ChatComposer 通过 ref 读取最新控制器，避免浮层状态与输入区 props 互相拖拽
export interface ComposerOverlaysApi {
	// info 光标变化时同步浮层
	syncComposerOverlays: (root: HTMLElement, slot: AtComposerSlot) => void;
	// info 斜杠菜单键盘处理
	slashCommandKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => boolean;
	// info 取回并清空「斜杠命令 Enter 采纳后待提交」标记
	consumePendingCommandSubmit: () => boolean;
	// info @ 菜单键盘处理
	atMentionKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => boolean;
	// info URL 菜单键盘处理
	urlCompletionKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => boolean;
}

// info 挂载器入参
export interface ComposerOverlaysMountProps extends UseComposerOverlaysControllerParams {
	// info 输入区回调桥
	apiRef: RefObject<ComposerOverlaysApi | null>;
	// info 宿主不支持的模式（由能力开关透传，菜单置灰）
	disabledModes?: ComposerMode[];
}

// info 装配控制器并渲染四菜单（仅在嵌入宿主开启面板浮层时挂载）
export function ComposerOverlaysMount(props: ComposerOverlaysMountProps) {
	const { apiRef, disabledModes, ...controllerParams } = props;
	const controller = useComposerOverlaysController(controllerParams);
	// info 渲染期回填桥接对象（与输入区共享同一套状态机实例）
	apiRef.current = controller;
	return <ComposerOverlays config={controller.config} disabledModes={disabledModes} />;
}
