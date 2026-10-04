/**
 * 开机动画公共类型定义
 *
 * 动画本体 = { styles, markup, run }：全部渲染在 shadow root 内（宿主元素由 runner 创建），
 * 与 yuna UI 完全隔离（class 名不泄漏）；run 返回的 disposer 负责清理定时器与监听。
 */

/** 动画运行模式（550C：简易 = logo 描线；完整 = logo + HUD 剧情覆写） */
export type BootAnimationMode = 'simple' | 'full';

/** 动画运行上下文（runner 注入，动画本体不得直接访问 document.body） */
export interface BootAnimationContext {
	/** 运行模式 */
	mode: BootAnimationMode;
	/** 宿主元素（已挂 shadow root，styles/markup 挂在其内部） */
	host: HTMLDivElement;
	/** 影子根节点 */
	shadow: ShadowRoot;
	/** 舞台容器（markup 挂载点） */
	stage: HTMLDivElement;
	/** 演出完成回调（正常播完时调用；跳过由 runner 自行处理，动画无需调用） */
	onDone: () => void;
}

/** 开机动画注册项 */
export interface BootAnimationDefinition {
	/** 动画 id（持久化用，注册后不可变更） */
	id: string;
	/** 完整模式的最长看门狗毫秒数（超时强制淡出，防止锁死用户） */
	fullWatchdogMs: number;
	/** 简易模式的最长看门狗毫秒数 */
	simpleWatchdogMs: number;
	/**
	 * 装配动画：写入 styles + markup 并启动演出
	 * @returns disposer（停止演出；跳过/结束时由 runner 调用）
	 */
	mount: (ctx: BootAnimationContext) => () => void;
}

/** 淡出总时长（内容先淡 200ms + 延迟 + 背景淡 420ms），与宿主 CSS `:host(.dsh550c-out)` 匹配 */
export const BOOT_SPLASH_FADE_MS = 620;
