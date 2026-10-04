/**
 * 550C 开机动画内容增强层（enhance）
 *
 * 增强策略（终端质感 + 数据自洽）逐字收录；版权与署名见 docs/THIRD-PARTY-NOTICES.md。
 * 独立于动画脚本之外：只追加样式表并观察舞台节点，动画资源更新不会丢失增强。
 */

/** 终端质感与配色变量样式（增强层核心子集） */
const ENHANCE_CSS = `
/* ── 终端质感 ── */
:host{font-family:"Cascadia Mono",Consolas,NSimSun,"新宋体","Microsoft YaHei UI",monospace}
#mainBody .ln[data-ts]::before{content:attr(data-ts);color:var(--text-dim);margin-right:1ch}
#mainBody::after{content:"▊";display:block;color:var(--amber);animation:blink 1.06s steps(1) infinite}
#hud-bot .prog{background-image:repeating-linear-gradient(90deg,var(--text-faint) 0 4px,transparent 4px 7px)}
#hud-bot .prog .fill{background-image:repeating-linear-gradient(90deg,var(--amber) 0 4px,transparent 4px 7px);box-shadow:none}
.wp-prog{background-image:repeating-linear-gradient(90deg,var(--text-faint) 0 4px,transparent 4px 7px)}
.wp-prog .f{background-image:repeating-linear-gradient(90deg,var(--amber) 0 4px,transparent 4px 7px);box-shadow:none}
.win-popup.danger .wp-prog .f{background-image:repeating-linear-gradient(90deg,var(--red-b) 0 4px,transparent 4px 7px)}
`;

/** 两位补零 */
const pad2 = (value: number): string => String(value).padStart(2, '0');

/** 时刻 → HH:MM:SS 文本 */
function clockText(date: Date): string {
	return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

/** HH:MM:SS → 秒数 */
function secondsOf(stamp: string): number {
	const [h, m, s] = stamp.split(':').map(Number);
	return h * 3600 + m * 60 + s;
}

/** 秒数 → T-HH:MM:SS 文本 */
function elapsedText(seconds: number): string {
	const clamped = Math.max(0, Math.floor(seconds));
	return `${pad2(Math.floor(clamped / 3600))}:${pad2(Math.floor((clamped % 3600) / 60))}:${pad2(clamped % 60)}`;
}

/** 剧情截止期限正则（T-00:03:41） */
const DEADLINE = /T-00:03:41/g;

/** 冻结时间戳正则（[HH:MM:SS] 开头） */
const STAMP = /^\[(\d{2}:\d{2}:\d{2})\]/;

/**
 * 为一场演出安装增强层
 * @param stage 舞台容器
 * @param options.mode 运行模式（simple 无 HUD，跳过面板装饰）
 * @returns disposer：断开观察器
 */
export function enhanceShow(stage: HTMLElement, options: { mode: BootAnimationModeLike }): () => void {
	const startedAt = Date.now();
	const full = options.mode === 'full';
	const root = stage.getRootNode();

	/** 追加增强样式到 shadow root */
	const style = document.createElement('style');
	style.textContent = ENHANCE_CSS;
	root.appendChild(style);

	/* ── 数据自洽：弹窗日志时间戳按容器重映射到真实时钟 ── */
	const timelines = new WeakMap<Element, { originSeconds: number | null; originRealMs: number; map: Map<string, string> }>();

	/** 取或建一条时间线（每个日志容器独立起点，保持相对间隔） */
	function timelineOf(container: Element): { originSeconds: number | null; originRealMs: number; map: Map<string, string> } {
		let timeline = timelines.get(container);
		if (timeline === undefined) {
			timeline = { originSeconds: null, originRealMs: Date.now(), map: new Map() };
			timelines.set(container, timeline);
		}
		return timeline;
	}

	/** 重映射单个冻结时间戳 */
	function remapStamp(container: Element, original: string): string {
		const timeline = timelineOf(container);
		const existing = timeline.map.get(original);
		if (existing !== undefined) return existing;
		const seconds = secondsOf(original);
		if (timeline.originSeconds === null) timeline.originSeconds = seconds;
		const mapped = clockText(new Date(timeline.originRealMs + (seconds - timeline.originSeconds) * 1000));
		timeline.map.set(original, mapped);
		return mapped;
	}

	/** 装饰单行：主日志加时间戳、弹窗日志重映射时间 */
	function stampLine(el: HTMLElement): void {
		if (el.dataset.ts !== undefined) return;
		el.dataset.ts = clockText(new Date());
	}

	/** 重映射弹窗迷你日志行 */
	function remapLogLine(el: HTMLElement): void {
		if (el.dataset.remapped !== undefined) return;
		const container = el.parentElement;
		if (container === null) return;
		el.dataset.remapped = '1';
		el.textContent = (el.textContent ?? '').replace(STAMP, (_match, stamp: string) => `[${remapStamp(container, stamp)}]`);
	}

	/** 修正 ELAPSED 行为真实经过时间 */
	function fixRow(el: HTMLElement): void {
		if (el.dataset.fixed !== undefined) return;
		const key = el.querySelector('.k');
		const value = el.querySelector('.v');
		if (key === null || value === null) return;
		if (key.textContent?.trim() !== 'ELAPSED') return;
		el.dataset.fixed = '1';
		value.textContent = `T-${elapsedText((Date.now() - startedAt) / 1000)}`;
	}

	/** 重写倒计时截止期限为真实剩余时间（仅在终幕类型行触发一次语义） */
	function tickDeadline(el: HTMLElement): void {
		if (el.dataset.deadline !== undefined) return;
		const text = el.textContent ?? '';
		DEADLINE.lastIndex = 0;
		if (!DEADLINE.test(text)) {
			DEADLINE.lastIndex = 0;
			return;
		}
		DEADLINE.lastIndex = 0;
		el.dataset.deadline = '1';
		const remaining = Math.max(0, 221 - (Date.now() - startedAt) / 1000);
		el.textContent = text.replace(DEADLINE, `T-${elapsedText(remaining)}`);
	}

	/** 递归装饰节点与其子树 */
	function decorate(node: Node): void {
		if (node.nodeType !== 1) return;
		const el = node as HTMLElement;
		const cls = el.classList;
		if (cls.contains('ln')) stampLine(el);
		else if (cls.contains('ll')) remapLogLine(el);
		else if (cls.contains('wp-row')) fixRow(el);
		for (const child of Array.from(el.children)) decorate(child);
	}

	/* ── 观察器：type() 以 textContent 赋值产生 childList 突变，两类都处理 ── */
	const observer = new MutationObserver((records) => {
		for (const record of records) {
			if (record.type === 'characterData') {
				const parent = record.target.parentElement;
				if (parent !== null && parent.classList.contains('ln')) tickDeadline(parent);
				continue;
			}
			for (const added of Array.from(record.addedNodes)) {
				if (added.nodeType === 1) {
					decorate(added);
				} else if (added.nodeType === 3) {
					const parent = added.parentElement;
					if (parent !== null && parent.classList.contains('ln')) tickDeadline(parent);
				}
			}
		}
	});
	observer.observe(stage, { childList: true, subtree: true, characterData: true });

	// info 静态标记已挂载：先装饰一遍存量节点
	decorate(stage);
	if (full) {
		const hint = document.createElement('div');
		hint.id = 'hint';
		hint.textContent = 'CLICK OR ESC TO SKIP';
		stage.appendChild(hint);
		window.setTimeout(() => hint.classList.add('show'), 4000);
	}

	return function stop(): void {
		observer.disconnect();
	};
}

/** 模式类型（避免与 types.ts 循环依赖的本地别名） */
type BootAnimationModeLike = 'simple' | 'full';
