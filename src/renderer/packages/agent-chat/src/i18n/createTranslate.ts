import type { AppLocale, TFunction, TParams } from './types';
import { messagesZhCN } from './messages.zh-CN';

/** 次语言包（英文）：默认语言内联，英文按需动态加载后回填 */
let messagesEn: Record<string, string> | null = null;
/** 英文语言包加载中的单例，避免并发切换重复触发动态 import */
let messagesEnPromise: Promise<Record<string, string>> | null = null;

export function interpolate(template: string, params?: TParams): string {
	if (!params) {
		return template;
	}
	return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
		const v = params[key];
		return v === undefined || v === null ? '' : String(v);
	});
}

/** 动态加载英文语言包（仅首次触发真实 import，后续复用缓存 Promise/结果） */
export function loadMessagesEn(): Promise<Record<string, string>> {
	if (messagesEn) {
		return Promise.resolve(messagesEn);
	}
	if (!messagesEnPromise) {
		messagesEnPromise = import('./messages.en')
			.then((module) => {
				messagesEn = module.messagesEn;
				return module.messagesEn;
			})
			.catch((error: unknown) => {
				// 加载失败时清空单例，允许后续语言切换重试
				messagesEnPromise = null;
				throw error;
			});
	}
	return messagesEnPromise;
}

/** 英文语言包是否已就绪（未就绪时翻译回退默认语言） */
export function isMessagesEnLoaded(): boolean {
	return messagesEn !== null;
}

export function createTranslate(locale: AppLocale): TFunction {
	return (key: string, params?: TParams): string => {
		// info 调用时读取最新加载态：英文未就绪前回退默认语言包，就绪后同一翻译函数自动生效
		const primary = locale === 'en' ? messagesEn ?? messagesZhCN : messagesZhCN;
		const secondary = locale === 'en' ? messagesZhCN : messagesEn ?? messagesZhCN;
		const raw = primary[key] ?? secondary[key] ?? key;
		return interpolate(raw, params);
	};
}

/** 无 Context 时的回退（与默认语言一致） */
export const defaultT = createTranslate('zh-CN');

export function normalizeLocale(raw: unknown): AppLocale {
	if (raw === 'en') {
		return 'en';
	}
	return 'zh-CN';
}
