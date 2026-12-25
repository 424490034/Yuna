/** dsh 客户端 ctx 垫片补齐用例：locale 快照/切换与 remoteAccess 服务键。 */
import { createDshPluginContext } from '../dshContextShim';
import {
	getDshHostLocaleSnapshot,
	registerDshHostLocaleChangeHandler,
	setDshHostLocale,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshLocaleBridge';

/** 被测 locale 服务的最小类型面 */
interface LocaleFaceTest {
	getLocale: () => {
		active: string;
		locales: readonly { id: string; label: string; fallback?: string }[];
		revision: number;
	};
	setLocale: (locale: string) => void;
}

afterEach(() => {
	setDshHostLocale('zh-CN');
});

describe('dshContextShim locale 与 remoteAccess 补齐', () => {
	it('getLocale 返回完整快照且 active 跟随宿主语言', () => {
		setDshHostLocale('en-US');
		const bundle = createDshPluginContext('user:locale-1');
		const locale = bundle.ctx.locale as unknown as LocaleFaceTest;
		const snapshot = locale.getLocale();
		expect(snapshot.active).toBe('en');
		expect(snapshot.revision).toBe(getDshHostLocaleSnapshot().revision);
		expect(snapshot.locales.map((entry) => entry.id)).toEqual(expect.arrayContaining(['zh', 'en']));
		expect(snapshot.locales.find((entry) => entry.id === 'zh')?.fallback).toBe('en');
	});

	it('setLocale 委托已登记的宿主切换器并拒绝未知或未登记切换', () => {
		const dispose = registerDshHostLocaleChangeHandler((next) => next === 'en');
		const bundle = createDshPluginContext('user:locale-2');
		const locale = bundle.ctx.locale as unknown as LocaleFaceTest;
		expect(() => locale.setLocale('fr')).toThrow('Unsupported locale');
		expect(() => locale.setLocale('en-US')).not.toThrow();
		dispose();
		expect(() => locale.setLocale('en')).toThrow('Unsupported locale');
	});

	it('ctx.get("remoteAccess") 返回与 ctx.remoteAccess 同一服务', () => {
		const bundle = createDshPluginContext('user:ra-1');
		const ctx = bundle.ctx as unknown as { get: (name: string) => unknown; remoteAccess?: unknown };
		const service = ctx.get('remoteAccess') as { whenAccess?: unknown; whenResourceAccess?: unknown } | undefined;
		expect(service).toBeDefined();
		expect(service).toBe(ctx.remoteAccess);
		expect(typeof service?.whenAccess).toBe('function');
		expect(typeof service?.whenResourceAccess).toBe('function');
	});
});
