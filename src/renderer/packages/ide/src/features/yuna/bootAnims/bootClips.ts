/**
 * DeepSeek 开机动画片库清单
 *
 * 片源以构建期静态资产引入（vite 产出带 hash 的 assets URL，dev/prod 一致），
 * 文件位于仓库根 assets/boot-clips/（随 extraResources 分发约定同口径）。
 * 顺序即设置面板展示顺序；首项为默认片源。
 */

import type { BootClipInfo } from './types';
import clipBrandUrl from '../../../../../../../../assets/boot-clips/boot-clip-brand.mp4';
import clipCyberpunkUrl from '../../../../../../../../assets/boot-clips/boot-clip-cyberpunk.mp4';
import clipAwakeningUrl from '../../../../../../../../assets/boot-clips/boot-clip-awakening.mp4';
import clipStartupUrl from '../../../../../../../../assets/boot-clips/boot-clip-startup.mp4';
import clipMaidHologramUrl from '../../../../../../../../assets/boot-clips/boot-clip-maid-hologram.mp4';
import clipMaidAbyssUrl from '../../../../../../../../assets/boot-clips/boot-clip-maid-abyss.mp4';
import clipMaidGazeUrl from '../../../../../../../../assets/boot-clips/boot-clip-maid-gaze.mp4';

/** 片库（7 段内置片源；id 用于偏好持久化，不可变更） */
export const BOOT_CLIPS: readonly BootClipInfo[] = [
	{ id: 'brand', src: clipBrandUrl },
	{ id: 'cyberpunk', src: clipCyberpunkUrl },
	{ id: 'awakening', src: clipAwakeningUrl },
	{ id: 'startup', src: clipStartupUrl },
	{ id: 'maid-hologram', src: clipMaidHologramUrl },
	{ id: 'maid-abyss', src: clipMaidAbyssUrl },
	{ id: 'maid-gaze', src: clipMaidGazeUrl },
];

/** 默认片源 id（用户未选择时播放） */
export const DEFAULT_CLIP_ID = 'brand';
