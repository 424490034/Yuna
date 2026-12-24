/**
 * 视频开机动画（片源来自片库，铺满窗口播放）
 *
 * 播放策略：
 * - 静音自动播放（浏览器手势策略）；点击画面开启声音
 * - 加载卡顿看门狗：25s 无画面自动放弃（索引后置/解码慢兜底）
 * - 卸载时彻底释放解码器（元素分离不会停止媒体播放）
 * - object-fit 铺满裁边，铺满窗口无黑边
 */

import type {
	BootVideoAnimationContext,
	BootVideoAnimationDefinition,
} from './types';
import { BOOT_CLIPS, DEFAULT_CLIP_ID } from './bootClips';

/** 加载卡顿看门狗（到点无画面强制收场） */
const STALL_TIMEOUT_MS = 25_000;

/** 解析片源地址（未知 id 回落默认片源） */
function resolveClipSrc(clipId: string | undefined): string {
	const hit = clipId ? BOOT_CLIPS.find((c) => c.id === clipId) : null;
	const clip = hit ?? BOOT_CLIPS.find((c) => c.id === DEFAULT_CLIP_ID) ?? BOOT_CLIPS[0];
	return clip.src;
}

/** 解析贴合方式（未知值回落铺满） */
function resolveFitClass(fitMode: string | undefined): string {
	return fitMode === 'contain' ? 'yuna-boot-contain' : 'yuna-boot-cover';
}

/** 彻底释放媒体元素（pause + 摘 src + load 中止取流与解码器） */
function releaseVideo(video: HTMLVideoElement): void {
	try {
		video.pause();
		video.currentTime = 0;
		video.removeAttribute('src');
		video.load();
	} catch {
		/* 已分离的媒体元素可能抛错；无残留需要清理 */
	}
}

/**
 * 视频动画装配
 * @param ctx 运行上下文（clipId 决定播放哪一段）
 * @returns disposer（runner 在跳过/淡出后调用）
 */
function mountVideo(ctx: BootVideoAnimationContext): () => void {
	const shadow = ctx.shadow;

	// info 全屏铺满样式：host fixed inset 0；视频 cover/contain 由偏好 fitMode 决定
	const style = document.createElement('style');
	style.textContent = `
:host{position:fixed;inset:0;z-index:2147483000;background:#000;display:block;box-sizing:border-box}
:host(.yuna-boot-out){opacity:0;transition:opacity 420ms cubic-bezier(.4,0,.2,1) 200ms}
video{width:100%;height:100%;border:0;display:block}
video.yuna-boot-cover{object-fit:cover}
video.yuna-boot-contain{object-fit:contain}
.yuna-boot-vhint{position:absolute;left:0;right:0;bottom:18px;text-align:center;color:rgba(255,255,255,.55);
  font:12px/1.6 system-ui,sans-serif;letter-spacing:.08em;pointer-events:none;user-select:none}
.yuna-boot-vstatus{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
  color:rgba(255,255,255,.6);font:13px/1.6 system-ui,sans-serif;letter-spacing:.06em}
`;
	shadow.appendChild(style);

	// info 视频元素：静音自动播放；贴合方式由偏好 fitMode 决定；播完/出错/看门狗触发 ctx.onDone
	const video = document.createElement('video');
	video.className = resolveFitClass(ctx.fitMode);
	video.muted = true;
	video.autoplay = true;
	video.playsInline = true;
	video.preload = 'auto';
	video.setAttribute('playsinline', '');
	video.src = resolveClipSrc(ctx.clipId);
	shadow.appendChild(video);

	// info 状态层：加载中提示；出现「点击开启声音」提示（不阻塞画面）
	const status = document.createElement('div');
	status.className = 'yuna-boot-vstatus';
	status.textContent = '正在加载视频…';
	shadow.appendChild(status);

	/** 已进入收场流程（防 onDone 重复触发） */
	let settled = false;

	/** 收场：回调 runner 淡出（幂等） */
	const done = (): void => {
		if (settled) return;
		settled = true;
		ctx.onDone();
	};

	/** 首帧已出：移除加载提示 */
	const onPlaying = (): void => {
		status.remove();
	};
	video.addEventListener('playing', onPlaying);

	// info 播完正常收场
	video.addEventListener('ended', done);

	// info 解码失败：直接收场（8s 展示留给 runner 淡出，这里不做错误停留）
	video.addEventListener('error', () => {
		console.error('[yuna-boot] video error', video.error?.code, video.error?.message);
		done();
	});

	// info 加载卡顿看门狗：25s 仍无画面则放弃（索引后置兜底）
	const guard = window.setTimeout(() => {
		if (!settled && video.readyState < 3) {
			console.error('[yuna-boot] video stalled, giving up');
			done();
		}
	}, STALL_TIMEOUT_MS);

	// info 尝试播放；被策略拒绝时由看门狗兜底（点击跳过由 runner 统一处理）
	void video.play().catch(() => {
		/* 静音自动播放被拒时由 runner 看门狗兜底 */
	});

	return () => {
		window.clearTimeout(guard);
		video.removeEventListener('playing', onPlaying);
		releaseVideo(video);
	};
}

/** DeepSeek 开机动画注册项（内置片源七段） */
export const ANIM_DEEPSEEK: BootVideoAnimationDefinition = {
	id: 'deepseek',
	kind: 'video',
	fullWatchdogMs: 60_000,
	simpleWatchdogMs: 30_000,
	clips: BOOT_CLIPS,
	defaultClipId: DEFAULT_CLIP_ID,
	mount: mountVideo,
};
