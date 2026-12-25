/**
 * 用 Monaco 的 colorize 为 Agent 结果卡片生成行级 HTML（与主编辑器主题一致）。
 *
 * 全局最多并发 2 次 Monaco colorize，避免多卡片同时抢主线程 / worker。
 *
 * Monaco 通过动态 import() 延迟加载：只有当卡片首次需要语法着色时才拉取 monaco chunk，
 * 避免 Agent 窗口在首屏就同步加载 3MB+ 的 monaco-editor 包。
 */
import { languageFromPath } from '../vendor/renderer/packages/ide/src/utils/languageFromExt';
import { readDomColorScheme } from './colorMode';
import {
	readInitialWindowThemeSnapshot,
	readWindowThemeSearchString,
} from './initialWindowTheme';
import { resolveEditorThemeForAppearance } from './editorThemeData';

let _monacoModule: typeof import('monaco-editor') | null = null;

async function getMonaco(): Promise<typeof import('monaco-editor')> {
	if (_monacoModule) return _monacoModule;
	// info Monaco 初始化必须晚于官方服务图终态：先等引导 ready 或官方 initialize
	// info 真正落定（failed 只是包装超时，编辑器创建仍需等服务集合就绪防桩冻结）。
	// info 引导模块必须动态加载：若静态 import 会把扩展宿主运行时链路（extHostRuntime →
	// info monaco 全家桶）带进轻量入口的静态闭包，桌宠任务详情预取表将连带重包
	const { ensureMonacoServiceGraphReady } = await import(
		'../../../ide/src/features/yuna/extensions/monacoServiceGraphReady'
	);
	// info 守卫超限 false：服务图未落定，创建着色会把服务集合冻结在桩上——按失败放行给上层降级
	if (!(await ensureMonacoServiceGraphReady())) {
		throw new Error('monaco service graph settle timeout');
	}
	// 动态加载时先确保主题已注册（monacoSetup 是幂等的，多次 import 安全）
	const [monacoMod] = await Promise.all([
		import('monaco-editor'),
		import('./monacoSetup'),
	]);
	_monacoModule = monacoMod;
	return monacoMod;
}

/**
 * 解析当前窗口外观对应的编辑器主题名（与主编辑器同口径，避免全局 setTheme 相互覆盖）：
 * 优先窗口查询串快照，回退 localStorage 快照；无快照时回退出厂主题。
 */
function resolveCurrentEditorThemeName(): string {
	const snapshot = readInitialWindowThemeSnapshot(readWindowThemeSearchString());
	if (!snapshot) {
		return readDomColorScheme() === 'light' ? 'void-light' : 'void-dark';
	}
	return (
		resolveEditorThemeForAppearance(snapshot.appearanceSettings, snapshot.effectiveScheme)?.name ??
		(snapshot.effectiveScheme === 'light' ? 'void-light' : 'void-dark')
	);
}

const COLORIZE_MAX_PARALLEL = 2;
let colorizeActive = 0;
const colorizeWaitQueue: Array<() => void> = [];

function acquireColorizeSlot(): Promise<void> {
	if (colorizeActive < COLORIZE_MAX_PARALLEL) {
		colorizeActive++;
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		colorizeWaitQueue.push(() => {
			colorizeActive++;
			resolve();
		});
	});
}

function releaseColorizeSlot(): void {
	colorizeActive--;
	const next = colorizeWaitQueue.shift();
	if (next) next();
}

/** 将单次 Monaco 着色包进全局并发池（卡片侧应通过此路径调用，避免嵌套死锁请用 *Direct）。 */
export async function runMonacoColorizeTask<T>(fn: () => Promise<T>): Promise<T> {
	await acquireColorizeSlot();
	try {
		return await fn();
	} finally {
		releaseColorizeSlot();
	}
}

/** Agent 结果卡片着色用的 language id 推断（统一委托语言映射模块，保证与编辑器口径一致） */
export function languageIdFromPath(filePath: string): string {
	return languageFromPath(filePath);
}

function splitMonacoColorizedHtml(html: string): string[] {
	const parts = html.split(/<br\s*\/?>/i);
	while (parts.length && parts[parts.length - 1]!.trim() === '') {
		parts.pop();
	}
	return parts;
}

/** 将多行文本一次性着色，再按行拆开（保留跨行 token 状态）；不经并发池，仅供池内或批处理调用。 */
async function colorizeJoinedLinesDirect(
	lines: string[],
	languageId: string
): Promise<string[] | null> {
	if (lines.length === 0) return [];
	const text = lines.join('\n');
	try {
		const monaco = await getMonaco();
		monaco.editor.setTheme(resolveCurrentEditorThemeName());
		// 确保语言已被 Monaco 识别
		const html = await monaco.editor.colorize(text, languageId, {});
		let out = splitMonacoColorizedHtml(html);
		if (out.length < lines.length) {
			while (out.length < lines.length) out.push('');
		} else if (out.length > lines.length) {
			out = out.slice(0, lines.length);
		}
		return out;
	} catch {
		return null;
	}
}

/** 将多行文本一次性着色（占一个全局并发槽位） */
export async function colorizeJoinedLines(lines: string[], languageId: string): Promise<string[] | null> {
	return runMonacoColorizeTask(() => colorizeJoinedLinesDirect(lines, languageId));
}

/**
 * search 结果按语言分组后分批 colorize（每语言一次 join），避免 N 路 Promise.all 打爆 Monaco。
 * 不经并发池的内部调用使用 Direct。
 */
async function colorizeSearchMatchLinesDirect(
	lines: readonly { matchText?: string; filePath?: string }[]
): Promise<(string | null)[] | null> {
	if (lines.length === 0) return [];
	try {
		const monaco = await getMonaco();
		monaco.editor.setTheme(resolveCurrentEditorThemeName());
		type Bucket = { indices: number[]; texts: string[] };
		const buckets = new Map<string, Bucket>();
		for (let i = 0; i < lines.length; i++) {
			const l = lines[i]!;
			const text = l.matchText ?? '';
			if (!text) continue;
			const lang = l.filePath ? languageIdFromPath(l.filePath) : 'plaintext';
			let b = buckets.get(lang);
			if (!b) {
				b = { indices: [], texts: [] };
				buckets.set(lang, b);
			}
			b.indices.push(i);
			b.texts.push(text);
		}
		const out: (string | null)[] = new Array(lines.length).fill(null);
		for (let i = 0; i < lines.length; i++) {
			if (!(lines[i]!.matchText ?? '')) out[i] = '';
		}
		for (const [lang, bucket] of buckets) {
			const parts = await colorizeJoinedLinesDirect(bucket.texts, lang);
			if (!parts) continue;
			for (let j = 0; j < bucket.indices.length; j++) {
				out[bucket.indices[j]!] = parts[j] ?? '';
			}
		}
		return out;
	} catch {
		return null;
	}
}

/** search 每行可能来自不同扩展名：对 match 片段按行文件路径着色（单槽内批处理） */
export async function colorizeSearchMatchLines(
	lines: readonly { matchText?: string; filePath?: string }[]
): Promise<(string | null)[] | null> {
	return runMonacoColorizeTask(() => colorizeSearchMatchLinesDirect(lines));
}
