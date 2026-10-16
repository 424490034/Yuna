/**
 * extCompatStatus 纯核单测：宿主类型推断与单条兼容状态构建（清单 IO 不在本单测覆盖）。
 */
import {
	buildCompatStatus,
	deriveHostKind,
	type ExtManifestCompat,
} from './extCompatStatus';
import type { ExtRegistryEntry } from './extRegistry';

/** 构造注册表条目样例 */
function entry(overrides: Partial<ExtRegistryEntry> = {}): ExtRegistryEntry {
	return {
		id: 'demo.demo-ext',
		version: '1.0.0',
		source: 'open-vsx',
		enabled: true,
		status: 'installed',
		installPath: 'C:/tmp/demo',
		installedAt: 0,
		...overrides,
	};
}

describe('deriveHostKind', () => {
	it('声明 main 优先判为本地进程宿主', () => {
		expect(deriveHostKind(true, true)).toBe('local-process');
		expect(deriveHostKind(true, false)).toBe('local-process');
	});

	it('仅声明 browser 判为浏览器宿主', () => {
		expect(deriveHostKind(false, true)).toBe('web-worker');
	});

	it('两者皆无判为无可用宿主', () => {
		expect(deriveHostKind(false, false)).toBe('unavailable');
		expect(deriveHostKind(undefined, undefined)).toBe('unavailable');
	});
});

describe('buildCompatStatus', () => {
	const compatible: ExtManifestCompat = {
		engine: '^1.80.0',
		proposals: ['inlineCompletionsAdditions'],
		hasMainEntry: true,
		hasBrowserEntry: false,
	};

	it('引擎满足时 engineCompatible 为真', () => {
		expect(buildCompatStatus(entry(), compatible, 'off', '1.138.0').engineCompatible).toBe(true);
	});

	it('引擎要求高于宿主时 engineCompatible 为假', () => {
		const manifest: ExtManifestCompat = { ...compatible, engine: '^1.200.0' };
		expect(buildCompatStatus(entry(), manifest, 'off', '1.138.0').engineCompatible).toBe(false);
	});

	it('策略 off 时提案全部未放行', () => {
		const status = buildCompatStatus(entry(), compatible, 'off', '1.138.0');
		expect(status.proposedApisRequired).toEqual(['inlineCompletionsAdditions']);
		expect(status.proposedApisGranted).toEqual([]);
	});

	it('策略 all 时放行清单声明的提案', () => {
		const status = buildCompatStatus(entry(), compatible, 'all', '1.138.0');
		expect(status.proposedApisGranted).toEqual(['inlineCompletionsAdditions']);
	});

	it('宿主类型由清单入口点推断', () => {
		expect(buildCompatStatus(entry(), compatible, 'off', '1.138.0').hostKind).toBe('local-process');
		const webManifest: ExtManifestCompat = { ...compatible, hasMainEntry: false, hasBrowserEntry: true };
		expect(buildCompatStatus(entry(), webManifest, 'off', '1.138.0').hostKind).toBe('web-worker');
	});

	it('熔断状态带失败原因', () => {
		expect(buildCompatStatus(entry({ status: 'crashed' }), compatible, 'off', '1.138.0').lastError).not.toBeNull();
		expect(buildCompatStatus(entry(), compatible, 'off', '1.138.0').lastError).toBeNull();
	});

	it('清单读不到时引擎放行、提案为空、宿主回落注册表标记', () => {
		const status = buildCompatStatus(entry({ hasMainEntry: true }), null, 'all', '1.138.0');
		expect(status.engineCompatible).toBe(true);
		expect(status.proposedApisRequired).toEqual([]);
		expect(status.hostKind).toBe('local-process');
	});
});
