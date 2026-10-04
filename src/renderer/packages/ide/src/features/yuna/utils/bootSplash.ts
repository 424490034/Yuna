/**
 * 等待 IPC 首屏就绪后再隐藏启动页，避免界面已显示但主线程仍长时间卡顿的错觉。
 *
 * 开机动画衔接：#boot-splash 是历史遗留 id（现无对应 DOM），此处保留调用点兼容；
 * 开机动画的淡出由 runner 看门狗/演出结束自行管理，不在此强行打断。
 */
export function hideBootSplash(): void {
	const el = document.getElementById('boot-splash');
	if (!el || el.dataset.dismissed === '1') {
		return;
	}
	el.dataset.dismissed = '1';
	el.classList.add('is-hidden');
	window.setTimeout(() => el.remove(), 320);
}
