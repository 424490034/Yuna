/**
 * extMarketSettings — 扩展市场源设置的读写落点。
 *
 * 存储位置：IDE Yuna 设置快照（electron-store `ide-yuna-settings`）的
 * `editor.extensions.marketplaceUrl`，与语言服务面板的设置归口保持一致。
 *
 * 读写规则：写入前一律归一（尾部斜杠去除、非 https 回落默认源），
 * 读取时对存量脏数据（非字符串 / 非 https / 中间层类型异常）同样回落默认源，
 * 保证任何路径下取到的都是可直接用于请求的合法 https 地址。
 */
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import { normalizeMarketplaceUrl } from './extMarketClient';

/** 市场源在设置快照中的路径（供 UI 归口与断言引用） */
export const MARKETPLACE_URL_SETTING_PATH = ['editor', 'extensions', 'marketplaceUrl'] as const;

/** 判定是否为普通对象（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取设置快照（未保存过时返回空对象） */
function readSnapshot(): Record<string, unknown> {
	const raw = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore);
	return isRecord(raw) ? raw : {};
}

/** 按固定路径取出原始配置值（中间层缺失或类型异常时返回 undefined） */
function readRawSetting(): unknown {
	const editor = readSnapshot().editor;
	if (!isRecord(editor)) {
		return undefined;
	}
	const extensions = editor.extensions;
	if (!isRecord(extensions)) {
		return undefined;
	}
	return extensions.marketplaceUrl;
}

/** 读取生效的市场源地址（未配置或存量值非法时返回默认源） */
export function getMarketplaceUrl(): string {
	const raw = readRawSetting();
	return normalizeMarketplaceUrl(typeof raw === 'string' ? raw : undefined);
}

/** 写入市场源地址：归一后落盘并返回生效值（非法输入回落默认源） */
export function setMarketplaceUrl(raw: string): string {
	const normalized = normalizeMarketplaceUrl(raw);
	const snapshot = readSnapshot();
	const editor = isRecord(snapshot.editor) ? snapshot.editor : {};
	const extensions = isRecord(editor.extensions) ? editor.extensions : {};
	getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
		...snapshot,
		editor: {
			...editor,
			extensions: {
				...extensions,
				marketplaceUrl: normalized,
			},
		},
	});
	return normalized;
}
