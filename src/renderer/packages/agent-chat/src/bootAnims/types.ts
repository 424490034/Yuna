/**
 * 开机动画公共类型定义
 *
 * 动画本体 = { styles, markup, run }：全部渲染在 shadow root 内（宿主元素由 runner 创建），
 * 与 yuna UI 完全隔离（class 名不泄漏）；run 返回的 disposer 负责清理定时器与监听。
 */

/** 动画运行模式（550C：简易 = logo 描线；完整 = logo + HUD 剧情覆写） */
export type BootAnimationMode = 'simple' | 'full';

/** 动画种类（canvas = 程序绘制；video = 视频片源） */
export type BootAnimationKind = 'canvas' | 'video';

/** 视频片源信息（片库列表项） */
export interface BootClipInfo {
	/** 片源 id（持久化用） */
	id: string;
	/** 视频地址（构建期静态资产 URL） */
	src: string;
}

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
	/** 动画种类（缺省 canvas；video 类动画由设置面板渲染片库） */
	kind?: BootAnimationKind;
	/** 完整模式的最长看门狗毫秒数（超时强制淡出，防止锁死用户） */
	fullWatchdogMs: number;
	/** 简易模式的最长看门狗毫秒数 */
	simpleWatchdogMs: number;
	/**
	 * 装配动画：写入 styles + markup 并启动演出
	 * @param ctx 运行上下文（video 类动画额外读取 ctx.clipId）
	 * @returns disposer（停止演出；跳过/结束时由 runner 注入）
	 */
	mount: (ctx: BootAnimationContext) => () => void;
}

/** 视频类动画运行上下文（在 BootAnimationContext 基础上追加片源与贴合选择） */
export interface BootVideoAnimationContext extends BootAnimationContext {
	/** 当前选中的片源 id（缺失/未知时由动画回落默认片源） */
	clipId?: string;
	/** 贴合方式（cover 铺满裁边 / contain 完整显示留黑边；缺失回落 cover） */
	fitMode?: 'cover' | 'contain';
}

/** 视频类开机动画注册项（片库渲染 + 按片源装配） */
export interface BootVideoAnimationDefinition extends BootAnimationDefinition {
	/** 视频种类标识 */
	kind: 'video';
	/** 片库清单（顺序即设置面板展示顺序；首项为默认片源） */
	clips: readonly BootClipInfo[];
	/** 默认片源 id（偏好缺失/未知时回落） */
	defaultClipId: string;
}

/** 淡出总时长（内容先淡 200ms + 延迟 + 背景淡 420ms），与宿主 CSS `:host(.dsh550c-out)` 匹配 */
export const BOOT_SPLASH_FADE_MS = 620;
