/**
 * 开机动画注册表
 *
 * 可扩展设计：新增动画只需新建 animXxx.ts 实现 BootAnimationDefinition，
 * 并在 BOOT_ANIMATIONS 中追加一条注册项；设置面板与 runner 均从注册表读取，
 * 无需改动分发逻辑。
 */

import type { BootAnimationDefinition } from './types';
import { CSS_550C, BOOT_MARKUP, APP_MARKUP } from './anim550cAssets';
import { createShow } from './anim550cShow';
import { enhanceShow } from './anim550cEnhance';
import { ANIM_DEEPSEEK } from './animVideo';

/** 550C 开机动画（UAV 基站覆写主题，琥珀 CRT 终端风） */
const ANIM_550C: BootAnimationDefinition = {
	id: '550c',
	fullWatchdogMs: 30_000,
	simpleWatchdogMs: 12_000,
	mount: (ctx) => {
		// info 装配样式与标记（样式含宿主几何与两段式淡出）
		const style = document.createElement('style');
		style.textContent = `
${CSS_550C}
/* ── 宿主几何与两段式淡出（原作 HOST_CSS 保真） ── */
:host{position:fixed;inset:0;display:block;box-sizing:border-box;z-index:2147483000;background:var(--bg,#050403)}
:host(.yuna-boot-out){opacity:0;transition:opacity 420ms cubic-bezier(.4,0,.2,1) 200ms}
:host(.yuna-boot-out) .yuna-boot-stage{opacity:0;transition:opacity 200ms ease-out}
.yuna-boot-stage{height:100%}
`;
		ctx.shadow.appendChild(style);
		// info 舞台容器：height-only 布局（非 fixed），避免形成堆叠上下文困住 #boot 的 z-index
		const stage = ctx.stage;
		stage.className = 'yuna-boot-stage';
		stage.innerHTML = ctx.mode === 'full' ? BOOT_MARKUP + APP_MARKUP : BOOT_MARKUP;
		ctx.shadow.appendChild(stage);
		// info 内容增强（终端质感/时间戳自洽）
		const stopEnhance = enhanceShow(stage, { mode: ctx.mode });
		// info 演出编排（播完/跳过后通知 runner 淡出）
		const show = createShow(stage, { mode: ctx.mode });
		void show.start().then(ctx.onDone, () => {
			/* 跳过以 CANCELLED reject，同样走淡出 */
			ctx.onDone();
		});
		return () => {
			show.cancel();
			stopEnhance();
		};
	},
};

/** 已注册的开机动画（顺序即设置面板展示顺序） */
export const BOOT_ANIMATIONS: readonly BootAnimationDefinition[] = [ANIM_550C, ANIM_DEEPSEEK];

/** 按 id 查找动画定义 */
export function findBootAnimation(id: string): BootAnimationDefinition | null {
	return BOOT_ANIMATIONS.find((a) => a.id === id) ?? null;
}
