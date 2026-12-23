/**
 * 平台供应商图标映射 — 与主应用 openclaw 的 model-icons 同口径
 * （@lobehub/icons 单色 SVG，深色主题下整体反色适配）
 *
 * 资产随 yuna feature 打包（import.meta.glob），dev/prod 均按打包 URL 解析，
 * 不依赖 public 目录相对路径。
 */

/** 打包图标模块（文件名 → URL） */
const iconModules = import.meta.glob('../assets/providers/*.svg', {
	eager: true,
	import: 'default',
}) as Record<string, string>;

/** 图标文件名 → 打包 URL 索引 */
const ICON_URL_BY_FILE = new Map<string, string>();
for (const [path, url] of Object.entries(iconModules)) {
	const fileName = path.split('/').pop() ?? '';
	if (fileName) {
		ICON_URL_BY_FILE.set(fileName, url);
	}
}

/** vendor id → 图标文件名（与主应用 PROVIDER_ICON_MAP 一致） */
const PROVIDER_ICON_FILE: Record<string, string> = {
	zai: 'zhipu.svg',
	'zai-global': 'zhipu.svg',
	zhipu: 'zhipu.svg',
	'minimax-portal-cn': 'minimax.svg',
	'minimax-portal': 'minimax.svg',
	moonshot: 'moonshot.svg',
	'moonshot-global': 'moonshot.svg',
	deepseek: 'deepseek.svg',
	siliconflow: 'siliconcloud.svg',
	ark: 'bytedance.svg',
	anthropic: 'anthropic.svg',
	openai: 'openai.svg',
	google: 'google.svg',
	openrouter: 'openrouter.svg',
	'qwen-portal': 'qwen.svg',
	ollama: 'ollama.svg',
	refuseless: 'custom.svg',
	arkanecloud: 'custom.svg',
};

/** 兜底图标文件名 */
const FALLBACK_ICON_FILE = 'custom.svg';

/**
 * 根据 vendor id 获取供应商图标 URL
 * @param vendorId - 提供商类型标识（如 'zai'、'deepseek'；账户 id 形态会走模糊匹配）
 * @returns 打包后的图标 URL，未匹配时返回 custom 兜底图标
 */
export function getProviderIconUrl(vendorId: string | undefined): string {
	const fallback = ICON_URL_BY_FILE.get(FALLBACK_ICON_FILE) ?? '';
	if (!vendorId) {
		return fallback;
	}
	const key = vendorId.toLowerCase();
	const direct = PROVIDER_ICON_FILE[key] ?? PROVIDER_ICON_FILE[vendorId];
	if (direct) {
		return ICON_URL_BY_FILE.get(direct) ?? fallback;
	}
	/* 模糊匹配：账户 id 形态（如 minimax-portal-cn-1a2b3c4d）按包含关系归并 */
	for (const [mapKey, file] of Object.entries(PROVIDER_ICON_FILE)) {
		if (key.includes(mapKey) || mapKey.includes(key)) {
			return ICON_URL_BY_FILE.get(file) ?? fallback;
		}
	}
	return fallback;
}
