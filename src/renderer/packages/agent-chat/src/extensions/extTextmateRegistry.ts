/**
 * extTextmateRegistry — 扩展语法（TextMate grammar）注册表与两侧 languageId 归一。
 *
 * 职责（design P4-1 ~ P4-3）：
 * - 登记扩展 `contributes.grammars` 声明的语法，按 languageId / scopeName 查询；
 * - 重复注册覆盖旧值（升级/重装同一扩展时以最新为准）；
 * - 扩展语法存在时优先，移除后回落（内置 Monarch 由 Monaco 自行处理，此处只做优先级裁决）；
 * - 统一 vscode 侧与 Monaco 侧的 languageId 口径（同一文件两侧取值不同，须归一后再做匹配）。
 */

/** 已注册语法项 */
export interface ExtGrammarEntry {
	/** 来源扩展 id */
	extensionId: string;
	/** 关联语言 id（Monaco 口径，已归一） */
	languageId: string;
	/** TextMate scope 名 */
	scopeName: string;
	/** 语法数据（原始 JSON，交由 textmate 服务消费） */
	grammar: unknown;
}

/** 语法注册表 */
export interface ExtTextmateRegistry {
	/** 登记（或覆盖）语法项 */
	register(entry: ExtGrammarEntry): void;
	/** 移除某扩展的全部语法项 */
	unregister(extensionId: string): void;
	/** 按语言 id 查询语法（未注册返回 null） */
	grammarForLanguage(languageId: string): ExtGrammarEntry | null;
	/** 按 scope 名查询语法（未注册返回 null） */
	grammarForScope(scopeName: string): ExtGrammarEntry | null;
	/** 当前全部语法项（按语言 id 升序） */
	list(): ExtGrammarEntry[];
	/** 是否存在指定语言的扩展语法（优先级裁决用） */
	hasGrammarForLanguage(languageId: string): boolean;
}

/**
 * vscode languageId → Monaco languageId 归一表。
 * 两侧命名不一致的常见项在此收敛，其余同名字符串原样通过。
 */
const VSCODE_TO_MONACO: Record<string, string> = {
	typescriptreact: 'typescript',
	javascriptreact: 'javascript',
	'scss': 'scss',
	'shellscript': 'shell',
	'diff': 'diff',
	// info vscode 未识别语言用 plaintext；Monaco 侧同为 plaintext，保持显式以便阅读
	plaintext: 'plaintext',
};

/** Monaco languageId → vscode languageId 归一表 */
const MONACO_TO_VSCODE: Record<string, string> = {
	typescript: 'typescript',
	javascript: 'javascript',
};

/** vscode 侧 languageId 归一为 Monaco 口径 */
export function toMonacoLanguageId(vscodeLanguageId: string): string {
	if (!vscodeLanguageId) {
		return 'plaintext';
	}
	return VSCODE_TO_MONACO[vscodeLanguageId] ?? vscodeLanguageId;
}

/** Monaco 侧 languageId 归一为 vscode 口径 */
export function toVscodeLanguageId(monacoLanguageId: string): string {
	if (!monacoLanguageId) {
		return 'plaintext';
	}
	return MONACO_TO_VSCODE[monacoLanguageId] ?? monacoLanguageId;
}

/** 判定两个 languageId 是否指向同一语言（跨侧口径归一后比较） */
export function isSameLanguage(left: string, right: string): boolean {
	return toMonacoLanguageId(left) === toMonacoLanguageId(right);
}

/** 创建语法注册表 */
export function createExtTextmateRegistry(): ExtTextmateRegistry {
	/** 语言 id → 语法项（同语言后注册覆盖先注册） */
	const byLanguage = new Map<string, ExtGrammarEntry>();

	return {
		register(entry: ExtGrammarEntry): void {
			byLanguage.set(toMonacoLanguageId(entry.languageId), { ...entry, languageId: toMonacoLanguageId(entry.languageId) });
		},
		unregister(extensionId: string): void {
			for (const [languageId, entry] of byLanguage) {
				if (entry.extensionId === extensionId) {
					byLanguage.delete(languageId);
				}
			}
		},
		grammarForLanguage(languageId: string): ExtGrammarEntry | null {
			return byLanguage.get(toMonacoLanguageId(languageId)) ?? null;
		},
		grammarForScope(scopeName: string): ExtGrammarEntry | null {
			for (const entry of byLanguage.values()) {
				if (entry.scopeName === scopeName) {
					return entry;
				}
			}
			return null;
		},
		list(): ExtGrammarEntry[] {
			return [...byLanguage.values()].sort((left, right) => left.languageId.localeCompare(right.languageId));
		},
		hasGrammarForLanguage(languageId: string): boolean {
			return byLanguage.has(toMonacoLanguageId(languageId));
		},
	};
}

/** 语法优先级裁决：扩展语法存在时返回扩展项，否则返回 null（由调用方回落内置） */
export function resolveGrammar(
	registry: ExtTextmateRegistry,
	languageId: string
): ExtGrammarEntry | null {
	return registry.grammarForLanguage(languageId);
}
