/**
 * extIconFontBridge — 扩展图标字体 URL 补链（豆腐块修复）。
 *
 * 官方 `iconExtensionPoint` 处理扩展 icons 贡献时，用 `joinPath(extensionLocation, fontPath)`
 * 生成字体地址并交 `asCSSUrl` → `FileAccess.uriToBrowserUri` 输出 CSS；Node 进程宿主的磁盘
 * 注册使 location 为 `file://…/installDir`，而 http 页面下 file:// 不在 `staticBrowserUris`
 * 映射中会被原样输出 → 浏览器按安全策略拒载 → 扩展图标字体全部渲染为豆腐块（□）。
 *
 * 官方现成缝：`IconRegistry.registerIconFont` 为「先注册者胜」（已存在同 id 时返回既有定义），
 * 而官方图标注册**使用该方法的返回值**作为字体定义（见官方 iconExtensionPoint）。故在扩展
 * 注册进宿主之前，用「浏览器可加载的 nodeServer 端点地址」预注册同 id 字体定义，官方随后
 * 处理 icons 贡献时取到的即本模块登记的 http 定义，样式表生成的 @font-face 即为 http 地址
 * （与官方 web 版扩展资源本就是 http URL 的口径同构）。
 */
import { getIconRegistry } from '@codingame/monaco-vscode-api/vscode/vs/platform/theme/common/iconRegistry';
import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';

/** 官方 formatMap：扩展名 → CSS format 值（非此三类官方同样告警跳过，此处同步过滤） */
const FONT_FORMAT_MAP: Record<string, string> = { ttf: 'truetype', woff: 'woff', woff2: 'woff2' };

/** 已预注册的字体 id（会话内幂等；重复注册同 id 官方直接返回既有定义） */
const preRegistered = new Set<string>();

/** posix 归一：统一分隔符并丢弃空段与 `.` 段（与官方 posix.join 对清单路径的处理一致） */
function normalizePosixPath(pathText: string): string {
	return pathText
		.replace(/\\/g, '/')
		.split('/')
		.filter((segment) => segment.length > 0 && segment !== '.')
		.join('/');
}

/** 官方 fontId 口径：`posix.join(扩展 id, 字体相对路径)`（见官方 getFontId） */
export function iconFontId(extensionId: string, fontPath: string): string {
	return `${extensionId}/${normalizePosixPath(fontPath)}`;
}

/**
 * 收集清单 `contributes.icons` 声明的字体（相对路径 + 官方 formatMap 归一后的 format）。
 *
 * 形态与官方一致：`contributes.icons` 是**对象**（`iconId → { description, default }`），
 * 官方以 `for (const id in extensionValue)` 遍历；数组形态一并兼容（真实扩展均为对象形态）。
 * 与官方同口径：只认 `default.fontPath` 字符串声明；扩展名不在官方 formatMap 内的跳过
 * （官方届时同样告警跳过，不会生成 @font-face）。
 */
export function collectIconFonts(manifest: Record<string, unknown>): Array<{ fontPath: string; format: string }> {
	const contributes = manifest.contributes;
	if (!contributes || typeof contributes !== 'object' || Array.isArray(contributes)) {
		return [];
	}
	const icons = (contributes as Record<string, unknown>).icons;
	if (!icons || typeof icons !== 'object') {
		return [];
	}
	// info 官方贡献点形态为对象；数组形态（历史写法）取值后与对象形态的条目结构一致
	const items: unknown[] = Array.isArray(icons) ? icons : Object.values(icons as Record<string, unknown>);
	const result: Array<{ fontPath: string; format: string }> = [];
	const seen = new Set<string>();
	for (const item of items) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) {
			continue;
		}
		const defaults = (item as Record<string, unknown>).default;
		if (!defaults || typeof defaults !== 'object' || Array.isArray(defaults)) {
			continue;
		}
		const fontPath = (defaults as Record<string, unknown>).fontPath;
		if (typeof fontPath !== 'string' || fontPath.length === 0) {
			continue;
		}
		const format = FONT_FORMAT_MAP[fontPath.toLowerCase().split('.').pop() ?? ''];
		if (!format) {
			continue;
		}
		const normalized = normalizePosixPath(fontPath);
		if (!normalized || seen.has(normalized)) {
			continue;
		}
		seen.add(normalized);
		result.push({ fontPath: normalized, format });
	}
	return result;
}

/** 预注册参数 */
export interface ExtIconFontPreloadOptions {
	/** 扩展 id（`publisher.name`，与官方 getFontId 的 identifier.value 同口径） */
	extensionId: string;
	/** 扩展清单（读取 contributes.icons） */
	manifest: Record<string, unknown>;
	/** 构造扩展文件的浏览器可加载地址（nodeServer 按需读取端点） */
	createFileUrl: (id: string, relative: string) => string | undefined;
}

/**
 * 预注册扩展图标字体（浏览器可加载地址），返回本次注册条数。
 *
 * 单字体失败只跳过该字体（官方届时仍注册 file:// 定义，维持原状），不抛出；
 * 无字体声明或扩展 id 缺失时不做任何事。
 */
export async function preloadExtensionIconFonts(options: ExtIconFontPreloadOptions): Promise<number> {
	const { extensionId, manifest, createFileUrl } = options;
	if (!extensionId) {
		return 0;
	}
	const fonts = collectIconFonts(manifest);
	if (fonts.length === 0) {
		return 0;
	}
	const registry = getIconRegistry();
	let registered = 0;
	for (const { fontPath, format } of fonts) {
		const fontId = iconFontId(extensionId, fontPath);
		if (preRegistered.has(fontId)) {
			continue;
		}
		try {
			const url = createFileUrl(extensionId, fontPath);
			if (!url || !/^https?:\/\//i.test(url)) {
				continue;
			}
			// info location 必须为 URI 实例：官方 asCSSUrl 走 uriToBrowserUri(uri).toString()
			registry.registerIconFont(fontId, { src: [{ location: URI.parse(url), format }] });
			preRegistered.add(fontId);
			registered += 1;
		} catch (error) {
			console.warn(`[ext-host] 扩展图标字体预注册失败：${fontId}`, error);
		}
	}
	return registered;
}

/** 会话内该字体是否已预注册（测试与验证用） */
export function isIconFontPreloaded(fontId: string): boolean {
	return preRegistered.has(fontId);
}

/** 供测试与重载场景复位内部状态（生产不调用） */
export function resetExtIconFontsForTest(): void {
	preRegistered.clear();
}
