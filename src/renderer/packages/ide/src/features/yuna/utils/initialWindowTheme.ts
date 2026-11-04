import {
	normalizeAppearanceSettings,
	type AppAppearanceSettings,
} from '../utils/appearanceSettings';
import {
	normalizeColorMode,
	readPrefersDark,
	resolveEffectiveScheme,
	type AppColorMode,
	type EffectiveColorScheme,
} from '../utils/colorMode';
import { readLocal, writeLocal } from './localStore';

export const INITIAL_WINDOW_THEME_QUERY_PARAM = 'initialWindowTheme';
export const INITIAL_WINDOW_THEME_STORAGE_KEY = 'yuna:initial-window-theme-v1';

/**
 * 读取当前窗口查询串：兼容 search 段（Electron 独立窗口）与
 * hash 段（HashRouter 场景 ide.html#/yuna?x=1）
 */
export function readWindowThemeSearchString(): string {
	try {
		if (typeof window === 'undefined') {
			return '';
		}
		if (window.location.search) {
			return window.location.search;
		}
		const hash = window.location.hash || '';
		const queryIdx = hash.indexOf('?');
		return queryIdx >= 0 ? hash.slice(queryIdx + 1) : '';
	} catch {
		return '';
	}
}

type InitialWindowThemePayload = {
	colorMode?: unknown;
	scheme?: unknown;
	ui?: Partial<Record<string, unknown>> | null;
};

export type InitialWindowThemeSnapshot = {
	colorMode: AppColorMode;
	effectiveScheme: EffectiveColorScheme;
	appearanceSettings: AppAppearanceSettings;
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** 主进程偏好存储适配为 StorageLike（保留原 JSON 文本契约） */
const preferenceStorage: StorageLike = {
	getItem(key: string): string | null {
		const value = readLocal<unknown>(key);
		return value === undefined ? null : JSON.stringify(value);
	},
	setItem(key: string, value: string): void {
		try {
			writeLocal(key, JSON.parse(value) as unknown);
		} catch {
			writeLocal(key, value);
		}
	},
};

export function serializeInitialWindowThemePayload(payload: InitialWindowThemePayload): string {
	return JSON.stringify({
		colorMode: payload.colorMode,
		scheme: payload.scheme,
		ui: payload.ui ?? null,
	});
}

function parseInitialWindowThemePayload(raw: string | null): InitialWindowThemePayload | null {
	if (!raw) {
		return null;
	}
	try {
		const parsed = JSON.parse(raw) as InitialWindowThemePayload;
		return parsed && typeof parsed === 'object' ? parsed : null;
	} catch {
		return null;
	}
}

function readInitialWindowThemePayloadFromStorage(storage: StorageLike | undefined): InitialWindowThemePayload | null {
	if (!storage) {
		return null;
	}
	try {
		return parseInitialWindowThemePayload(storage.getItem(INITIAL_WINDOW_THEME_STORAGE_KEY));
	} catch {
		return null;
	}
}

export function readInitialWindowThemeSnapshot(
	search: string,
	options?: { prefersDark?: boolean; storage?: StorageLike }
): InitialWindowThemeSnapshot | null {
	try {
		const params = new URLSearchParams(search);
		const payload =
			parseInitialWindowThemePayload(params.get(INITIAL_WINDOW_THEME_QUERY_PARAM)) ??
			readInitialWindowThemePayloadFromStorage(
				options?.storage ?? (typeof window !== 'undefined' ? preferenceStorage : undefined)
			);
		if (!payload) {
			return null;
		}
		const colorMode = normalizeColorMode(payload.colorMode);
		const prefersDark = options?.prefersDark ?? readPrefersDark();
		const effectiveScheme =
			payload.scheme === 'light' || payload.scheme === 'dark'
				? payload.scheme
				: resolveEffectiveScheme(colorMode, prefersDark);
		return {
			colorMode,
			effectiveScheme,
			appearanceSettings: normalizeAppearanceSettings(payload.ui, effectiveScheme),
		};
	} catch {
		return null;
	}
}

export function persistInitialWindowThemeSnapshot(
	snapshot: InitialWindowThemeSnapshot,
	storage: StorageLike | undefined = typeof window !== 'undefined' ? preferenceStorage : undefined
): void {
	if (!storage) {
		return;
	}
	try {
		storage.setItem(
			INITIAL_WINDOW_THEME_STORAGE_KEY,
			serializeInitialWindowThemePayload({
				colorMode: snapshot.colorMode,
				scheme: snapshot.effectiveScheme,
				ui: snapshot.appearanceSettings,
			})
		);
	} catch {
		/* ignore */
	}
}
