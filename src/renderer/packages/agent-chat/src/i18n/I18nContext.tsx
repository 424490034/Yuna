import { createContext, useContext, useEffect, useMemo, useState, type Context, type ReactNode } from 'react';
import type { AppLocale, TFunction } from './types';
import { createTranslate, isMessagesEnLoaded, loadMessagesEn, normalizeLocale } from './createTranslate';
import { dispatchAntdLocaleChange } from '../utils/antdLocale';
import { registerDshHostLocaleChangeHandler, setDshHostLocale } from '../extensions/dshRuntime/dshLocaleBridge';

type I18nContextValue = {
	locale: AppLocale;
	setLocale: (locale: AppLocale) => void;
	t: TFunction;
};

// info HMR 安全单例：编辑 messages/createTranslate 等文件会沿引用链重新执行本模块，
// info 模块级 createContext 随之产生新 Context 对象；Fast Refresh 保留的已挂载消费者
// info 仍持旧 Context 引用，与 Provider 身份错位后 useContext 取到 null，
// info 抛「useI18n must be used within I18nProvider」。
// info 将 Context 实例挂到 globalThis 跨热更新复用同一身份：生产每渲染进程仅执行一次模块、
// info 挂载无副作用；Electron 多渲染窗口各自独立 global 互不污染；jest 每测试文件独立 global 不串扰。
// info 注意：不可用 import.meta.env 判定环境——ts-jest/CJS 编译产物保留 import.meta 会直接 SyntaxError。
const globalForI18nContext = globalThis as typeof globalThis & {
	__yunaI18nContext?: Context<I18nContextValue | null>;
};
const I18nContext =
	globalForI18nContext.__yunaI18nContext ?? createContext<I18nContextValue | null>(null);
globalForI18nContext.__yunaI18nContext = I18nContext;

export function I18nProvider({ children }: { children: ReactNode }) {
	const [locale, setLocaleState] = useState<AppLocale>('zh-CN');
	// info 次语言包加载版本：英文语言包异步到达后递增，驱动翻译函数重建与文案刷新
	const [messagesVersion, setMessagesVersion] = useState(0);
	// info 语言 + 语言包版本组成翻译失效键，英文包到达后重建翻译函数
	const translateKey = useMemo(() => ({ locale, messagesVersion }), [locale, messagesVersion]);
	const t = useMemo(() => createTranslate(translateKey.locale), [translateKey]);

	// info 切换英文时按需加载语言包；加载期间保持默认语言回退，失败不阻塞界面
	useEffect(() => {
		if (locale !== 'en' || isMessagesEnLoaded()) {
			return;
		}
		let cancelled = false;
		void loadMessagesEn()
			.then(() => {
				if (!cancelled) {
					setMessagesVersion((current) => current + 1);
				}
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [locale]);

	// info 同步宿主界面语言到 dsh 插件 locale 桥（插件文案按当前语言解析，而非固定中文）。
	//      必须在渲染期同步：插件标题/文案在本次提交的子组件渲染中读取桥值，
	//      放到 effect 里会晚于子组件渲染，切换语言后首帧仍显示旧语言。
	setDshHostLocale(locale);

	// info 语言切换同步派发 antd locale 事件：App 层 ConfigProvider 监听后切语言包（组件内置文案/静态 Modal.confirm）
	const setLocale = useMemo(
		() =>
			(next: AppLocale): void => {
				setLocaleState(next);
				dispatchAntdLocaleChange(next);
			},
		[],
	);
	// 注册宿主语言切换执行器：插件经 ctx.locale.setLocale 请求切换时委托宿主状态
	useEffect(
		() =>
			registerDshHostLocaleChangeHandler((next) => {
				if (next !== 'zh' && next !== 'en') {
					return false;
				}
				setLocale(next === 'en' ? 'en' : 'zh-CN');
				return true;
			}),
		[setLocale],
	);
	const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
	return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
	const ctx = useContext(I18nContext);
	if (!ctx) {
		throw new Error('useI18n must be used within I18nProvider');
	}
	return ctx;
}

/** 供极少数无法在 Provider 内的场景（测试等） */
export function useI18nOptional(): I18nContextValue | null {
	return useContext(I18nContext);
}

export { normalizeLocale };
