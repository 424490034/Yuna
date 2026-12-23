import {
	createExtTextmateRegistry,
	isSameLanguage,
	resolveGrammar,
	toMonacoLanguageId,
	toVscodeLanguageId,
} from '../../../../../../agent-chat/src/extensions/extTextmateRegistry';
import type { ExtGrammarEntry } from '../../../../../../agent-chat/src/extensions/extTextmateRegistry';

/** 构造语法项 */
function entryOf(overrides: Partial<ExtGrammarEntry> = {}): ExtGrammarEntry {
	return {
		extensionId: 'demo.demo-ext',
		languageId: 'python',
		scopeName: 'source.python',
		grammar: { scopeName: 'source.python' },
		...overrides,
	};
}

describe('语法注册表', () => {
	it('登记后可按语言 id 与 scope 查询命中', () => {
		const registry = createExtTextmateRegistry();
		registry.register(entryOf());

		expect(registry.grammarForLanguage('python')).toMatchObject({ scopeName: 'source.python' });
		expect(registry.grammarForScope('source.python')).toMatchObject({ languageId: 'python' });
		expect(registry.hasGrammarForLanguage('python')).toBe(true);
	});

	it('未登记的语言/scope 返回 null', () => {
		const registry = createExtTextmateRegistry();
		expect(registry.grammarForLanguage('go')).toBeNull();
		expect(registry.grammarForScope('source.go')).toBeNull();
		expect(registry.hasGrammarForLanguage('go')).toBe(false);
	});

	it('同一语言重复注册时后注册覆盖先注册', () => {
		const registry = createExtTextmateRegistry();
		registry.register(entryOf({ extensionId: 'a.one', scopeName: 'source.python.one' }));
		registry.register(entryOf({ extensionId: 'b.two', scopeName: 'source.python.two' }));

		expect(registry.grammarForLanguage('python')).toMatchObject({ extensionId: 'b.two' });
		expect(registry.list()).toHaveLength(1);
	});

	it('unregister 移除该扩展的全部语法项', () => {
		const registry = createExtTextmateRegistry();
		registry.register(entryOf({ extensionId: 'a.one', languageId: 'python' }));
		registry.register(entryOf({ extensionId: 'a.one', languageId: 'rust', scopeName: 'source.rust' }));
		registry.register(entryOf({ extensionId: 'b.two', languageId: 'go', scopeName: 'source.go' }));

		registry.unregister('a.one');

		expect(registry.list().map((item) => item.extensionId)).toEqual(['b.two']);
	});

	it('list 按语言 id 升序返回', () => {
		const registry = createExtTextmateRegistry();
		registry.register(entryOf({ languageId: 'rust', scopeName: 'source.rust' }));
		registry.register(entryOf({ languageId: 'go', scopeName: 'source.go' }));
		expect(registry.list().map((item) => item.languageId)).toEqual(['go', 'rust']);
	});
});

describe('语法优先级裁决（P4-3）', () => {
	it('扩展语法存在时优先返回扩展项', () => {
		const registry = createExtTextmateRegistry();
		registry.register(entryOf());
		expect(resolveGrammar(registry, 'python')).toMatchObject({ extensionId: 'demo.demo-ext' });
	});

	it('移除扩展语法后裁决回退为 null（交由调用方回落内置 Monarch）', () => {
		const registry = createExtTextmateRegistry();
		registry.register(entryOf());
		registry.unregister('demo.demo-ext');
		expect(resolveGrammar(registry, 'python')).toBeNull();
	});
});

describe('两侧 languageId 口径统一（P4-3）', () => {
	it('vscode 侧 react 变体归一到 Monaco 口径', () => {
		expect(toMonacoLanguageId('typescriptreact')).toBe('typescript');
		expect(toMonacoLanguageId('javascriptreact')).toBe('javascript');
		expect(toMonacoLanguageId('shellscript')).toBe('shell');
	});

	it('空值归一为 plaintext', () => {
		expect(toMonacoLanguageId('')).toBe('plaintext');
		expect(toVscodeLanguageId('')).toBe('plaintext');
	});

	it('同名字符串原样通过', () => {
		expect(toMonacoLanguageId('python')).toBe('python');
		expect(toVscodeLanguageId('rust')).toBe('rust');
	});

	it('isSameLanguage 跨侧口径比较一致', () => {
		expect(isSameLanguage('typescriptreact', 'typescript')).toBe(true);
		expect(isSameLanguage('typescript', 'javascript')).toBe(false);
	});

	it('按 vscode 口径注册的语法可用 Monaco 口径查询命中', () => {
		const registry = createExtTextmateRegistry();
		registry.register(entryOf({ languageId: 'typescriptreact', scopeName: 'source.tsx' }));
		expect(registry.grammarForLanguage('typescript')).toMatchObject({ scopeName: 'source.tsx' });
	});
});
