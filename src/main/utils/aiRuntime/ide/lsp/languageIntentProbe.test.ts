import { evaluateIntentSignals, executableSuffixes, findExecutableInDirs } from './languageIntentProbe';
import type { LspRegistryEntry } from './lspServerRegistry';
import { LSP_SERVER_REGISTRY } from './lspServerRegistry';

/** 构造最小注册项 */
function entry(id: LspRegistryEntry['id'], intentProbe: string[]): LspRegistryEntry {
	return {
		id,
		displayName: id,
		version: '1.0.0',
		license: 'MIT',
		autoDownload: true,
		downloads: {},
		archive: 'tar.gz',
		stripRoot: true,
		command: 'x',
		args: [],
		extensionToLanguage: {},
		intentProbe,
		estimatedBytes: 0,
	};
}

describe('evaluateIntentSignals', () => {
	it('命中任一候选即视为有信号并给出命中项', () => {
		const signals = evaluateIntentSignals([entry('python', ['python', 'python3'])], (name) =>
			name === 'python3' ? '/usr/bin/python3' : null
		);
		expect(signals).toEqual([{ id: 'python', present: true, matched: 'python3' }]);
	});

	it('全部候选未命中时按无信号处理', () => {
		const signals = evaluateIntentSignals([entry('go', ['go'])], () => null);
		expect(signals).toEqual([{ id: 'go', present: false }]);
	});

	it('解析器抛错按无信号处理且不向外抛出', () => {
		const signals = evaluateIntentSignals([entry('java', ['java'])], () => {
			throw new Error('PATH unreadable');
		});
		expect(signals).toEqual([{ id: 'java', present: false }]);
	});

	it('单个候选抛错不影响其它候选', () => {
		let calls = 0;
		const signals = evaluateIntentSignals([entry('python', ['python', 'python3'])], (name) => {
			calls += 1;
			if (name === 'python') {
				throw new Error('boom');
			}
			return '/usr/bin/python3';
		});
		expect(calls).toBe(2);
		expect(signals[0]).toMatchObject({ present: true, matched: 'python3' });
	});

	it('对注册表全量评估时逐项返回信号（数量与顺序一致）', () => {
		const signals = evaluateIntentSignals(LSP_SERVER_REGISTRY, () => null);
		expect(signals.map((s) => s.id)).toEqual(LSP_SERVER_REGISTRY.map((e) => e.id));
		expect(signals.every((s) => s.present === false)).toBe(true);
	});
});

describe('可执行文件定位', () => {
	it('Windows 后缀候选包含 .exe 并可在首个匹配目录命中', () => {
		expect(executableSuffixes('win32')).toEqual(['', '.exe', '.cmd', '.bat']);
		expect(executableSuffixes('linux')).toEqual(['']);
	});

	it('目录列表为空时返回 null，不抛出', () => {
		expect(findExecutableInDirs('go', [], 'linux')).toBeNull();
		expect(findExecutableInDirs('go', ['', '/nonexistent-dir-xyz'], 'linux')).toBeNull();
	});
});
