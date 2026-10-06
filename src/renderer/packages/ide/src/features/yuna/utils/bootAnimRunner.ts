/**
 * 开机动画运行器
 *
 * 职责：读取启动偏好（localStorage 快照，先于 settings:get）→ 按注册表装配动画 →
 * App 挂载后两段式淡出（内容先淡、背景后淡）→ 移除宿主。
 * 看门狗保证任何异常下动画都不会锁死界面；Esc/点击可跳过。
 */

import {
	BOOT_SPLASH_FADE_MS,
	type BootAnimationContext,
	type BootAnimationMode,
	type BootVideoAnimationContext,
	type BootVideoAnimationDefinition,
} from '../bootAnims/types';
import { findBootAnimation } from '../bootAnims/registry';

/** 启动偏好存储键（与设置持久化 ui.bootAnimation 同源） */
export const BOOT_ANIM_STORAGE_KEY = 'yuna:boot-anim-v1';

/** 开机动画放行参数名（主进程仅给本次应用运行首个 IDE 窗口下发 bootAnim=1） */
const BOOT_ANIM_URL_PARAM = 'bootAnim';

/** 开机动画已播放标记（sessionStorage：同窗口刷新不重播，新窗口独立） */
const BOOT_ANIM_PLAYED_KEY = 'yuna:boot-anim-played';

/**
 * 判定本次加载是否播放开机动画：
 * 仅主进程放行的首个 IDE 窗口（URL 携带 bootAnim=1）且本窗口尚未播放过才播。
 */
export function shouldPlayBootAnimationOnLaunch(): boolean {
  try {
    if (new URLSearchParams(window.location.search).get(BOOT_ANIM_URL_PARAM) !== '1') {
      return false;
    }
    if (window.sessionStorage.getItem(BOOT_ANIM_PLAYED_KEY) === '1') {
      return false;
    }
    window.sessionStorage.setItem(BOOT_ANIM_PLAYED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/** 启动偏好 */
export interface BootAnimPreference {
	/** 是否禁用（true = 不播动画） */
	disabled: boolean;
	/** 动画 id（注册表键） */
	animId: string;
	/** 运行模式 */
	mode: BootAnimationMode;
	/** 视频类动画的片源 id（canvas 类动画忽略） */
	clipId?: string;
	/** 视频类动画的贴合方式（cover 铺满裁边 / contain 完整显示留黑边） */
	fitMode?: 'cover' | 'contain';
}

/** 默认偏好：播 550C 简易模式 */
export const DEFAULT_BOOT_ANIM_PREFERENCE: BootAnimPreference = {
	disabled: false,
	animId: '550c',
	mode: 'simple',
};

/**
 * 读取启动偏好（localStorage；缺省/损坏回落默认值）
 */
export function readBootAnimPreference(): BootAnimPreference {
	try {
		const raw = window.localStorage.getItem(BOOT_ANIM_STORAGE_KEY);
		if (!raw) return DEFAULT_BOOT_ANIM_PREFERENCE;
		const parsed = JSON.parse(raw) as Partial<BootAnimPreference>;
		const mode: BootAnimationMode = parsed.mode === 'full' ? 'full' : 'simple';
		return {
			disabled: parsed.disabled === true,
			animId: typeof parsed.animId === 'string' && parsed.animId ? parsed.animId : DEFAULT_BOOT_ANIM_PREFERENCE.animId,
			mode,
			clipId: typeof parsed.clipId === 'string' && parsed.clipId ? parsed.clipId : undefined,
			fitMode: parsed.fitMode === 'contain' ? 'contain' : 'cover',
		};
	} catch {
		return DEFAULT_BOOT_ANIM_PREFERENCE;
	}
}

/**
 * 写入启动偏好（设置面板调用；幂等键校验在注册表完成）
 */
export function writeBootAnimPreference(pref: BootAnimPreference): void {
	try {
		window.localStorage.setItem(BOOT_ANIM_STORAGE_KEY, JSON.stringify(pref));
	} catch {
		/* 隐私模式：选择不持久化 */
	}
}

/** 运行中的动画记录 */
interface LiveBootAnim {
	host: HTMLDivElement;
	stop: () => void;
	watchdog: number;
	finished: boolean;
	fadeTimer: number | null;
}

/** 当前活动动画（全局唯一；预览与启动共用） */
let live: LiveBootAnim | null = null;

/** Esc 跳过监听是否已挂 */
let keyListenerInstalled = false;

/**
 * 淡出并移除活动动画（幂等；两段式：内容先淡、背景后淡）
 */
function finish(liveAnim: LiveBootAnim): void {
	if (liveAnim.finished) return;
	liveAnim.finished = true;
	if (liveAnim.watchdog) window.clearTimeout(liveAnim.watchdog);
	liveAnim.host.classList.add('yuna-boot-out');
	liveAnim.fadeTimer = window.setTimeout(() => {
		liveAnim.stop();
		liveAnim.host.remove();
		if (live === liveAnim) live = null;
	}, BOOT_SPLASH_FADE_MS + 40);
}
/**
 * 挂载并播放开机动画
 * @param preference 启动偏好（缺省读取 localStorage）
 * @returns disposer（立即移除动画，不等淡出；测试/热重载用）
 */
export function mountBootAnimation(preference?: BootAnimPreference): (() => void) | null {
	// info 已有活动动画时不重复挂载（防预览叠加）
	if (live !== null) return null;
	const pref = preference ?? readBootAnimPreference();
	if (pref.disabled) return null;
	const definition = findBootAnimation(pref.animId);
	if (definition === null) return null;

	const host = document.createElement('div');
	host.className = 'yuna-boot-host';
	host.setAttribute('data-yuna-boot', '');
	host.setAttribute('aria-hidden', 'true');
	const shadow = host.attachShadow({ mode: 'open' });
	const stage = document.createElement('div');
	document.body.appendChild(host);

	const record: LiveBootAnim = {
		host,
		stop: () => undefined,
		watchdog: 0,
		finished: false,
		fadeTimer: null,
	};

	/** 跳过（Esc/点击共用） */
	const skip = (): void => finish(record);
	const onKey = (event: KeyboardEvent): void => {
		if (event.key === 'Escape') skip();
	};
	if (!keyListenerInstalled) {
		window.addEventListener('keydown', onKey, true);
		keyListenerInstalled = true;
	}

	try {
		// info 视频类动画注入片源选择（clipId 缺失/未知由动画回落默认片源）
		const videoDef =
			definition.kind === 'video' ? (definition as BootVideoAnimationDefinition) : null;
		const ctx: BootAnimationContext & Partial<BootVideoAnimationContext> = {
			mode: pref.mode,
			host,
			shadow,
			stage,
			onDone: () => finish(record),
			...(videoDef
				? { clipId: pref.clipId ?? videoDef.defaultClipId, fitMode: pref.fitMode ?? 'cover' }
				: {}),
		};
		record.stop = definition.mount(ctx);
		host.addEventListener('click', skip);
		// info 绝对看门狗：演出异常/挂起时强制淡出，永不锁死用户
		record.watchdog = window.setTimeout(() => {
			console.error('[yuna-boot] watchdog fired; dismissing splash');
			finish(record);
		}, pref.mode === 'full' ? definition.fullWatchdogMs : definition.simpleWatchdogMs);
	} catch (error) {
		console.error('[yuna-boot] mount failed', error);
		finish(record);
	}

	live = record;
	return () => {
		if (record.fadeTimer) window.clearTimeout(record.fadeTimer);
		window.clearTimeout(record.watchdog);
		record.stop();
		host.remove();
		if (live === record) live = null;
	};
}
