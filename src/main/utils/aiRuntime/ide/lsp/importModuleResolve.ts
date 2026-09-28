/**
 * importModuleResolve — import/export/require 模块说明符快速解析（LSP definition 快速路径）
 *
 * 背景：TS LanguageService 首次查询需同步构建整个 program（加载全部 import 闭包类型），
 * 大项目冷启动可达数十秒，触发 LSP 请求超时自愈（worker 被杀重启），表现为 Ctrl+点击
 * import 路径永远无响应。本模块提供不依赖 program 构建的快速路径：
 *   1) extractModuleSpecifierAt      — 判定光标是否命中模块说明符字符串并提取文本（纯语法解析）
 *   2) importedBindingSpecifierAt    — 判定光标是否命中 import 语句内的绑定名并提取其说明符
 *   3) resolveModuleSpecifier        — 说明符 → 工作区相对路径（仅工作区内文件可跳转）
 *
 * worker（lspWorkerSource.ts，eval 自包含模式无法 import 模块）内嵌同语义实现，
 * 修改本文件逻辑时必须同步修改 worker 源码内 `importSpecifierAt` / `resolveSpecifierFast`。
 */

import * as ts from 'typescript';
import * as path from 'node:path';

/** 模块说明符解析入参 */
export type ResolveSpecifierParams = {
	/** 模块说明符文本（引号内内容） */
	spec: string;
	/** 发起跳转的文件绝对路径 */
	fromAbs: string;
	/** 工作区根绝对路径 */
	root: string;
	/** tsconfig paths 映射（键为模式如 '@/*'，值为目标前缀数组） */
	paths: Record<string, readonly string[]>;
	/** 文件存在性探测（目录不算存在：existsSync 对目录返回 true，会让目录导入误命中目录本身而非 index；实现传 statSync().isFile() 语义） */
	exists: (abs: string) => boolean;
};

/**
 * 判定光标（0 起始线性偏移）是否位于 import/export-from/动态 import/require 的
 * 模块说明符字符串内；命中返回说明符文本，未命中返回 null
 */
export function extractModuleSpecifierAt(content: string, offset: number): string | null {
	if (!content || offset < 0 || offset >= content.length) {
		return null;
	}
	const sf = ts.createSourceFile('query.ts', content, ts.ScriptTarget.ESNext, true);
	let found: string | null = null;
	// 命中区放宽引号字符本身：点击引号也应触发跳转
	const hit = (node: ts.StringLiteral): boolean => {
		const start = node.getStart(sf);
		const end = node.getEnd();
		return offset >= start && offset <= end;
	};
	const walk = (node: ts.Node): void => {
		if (found !== null) {
			return;
		}
		if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && hit(node.moduleSpecifier)) {
			found = node.moduleSpecifier.text;
			return;
		}
		if (
			ts.isExportDeclaration(node) &&
			node.moduleSpecifier &&
			ts.isStringLiteral(node.moduleSpecifier) &&
			hit(node.moduleSpecifier)
		) {
			found = node.moduleSpecifier.text;
			return;
		}
		if (
			ts.isCallExpression(node) &&
			ts.isIdentifier(node.expression) &&
			node.expression.text === 'require' &&
			node.arguments.length === 1 &&
			ts.isStringLiteral(node.arguments[0]) &&
			hit(node.arguments[0])
		) {
			found = (node.arguments[0] as ts.StringLiteral).text;
			return;
		}
		if (
			ts.isCallExpression(node) &&
			node.expression.kind === ts.SyntaxKind.ImportKeyword &&
			node.arguments.length === 1 &&
			ts.isStringLiteral(node.arguments[0]) &&
			hit(node.arguments[0])
		) {
			found = (node.arguments[0] as ts.StringLiteral).text;
			return;
		}
		ts.forEachChild(node, walk);
	};
	walk(sf);
	return found;
}

/**
 * 判定光标（0 起始线性偏移）是否命中 import 语句内的绑定名（默认/具名/命名空间，
 * 含 as 别名两侧）；命中返回该语句的模块说明符文本，未命中返回 null。
 * 点击导入符号名即可跳目标文件（无需落回慢速 program 查询）。
 */
export function importedBindingSpecifierAt(content: string, offset: number): string | null {
	if (!content || offset < 0 || offset >= content.length) {
		return null;
	}
	const sf = ts.createSourceFile('query.ts', content, ts.ScriptTarget.ESNext, true);
	let found: string | null = null;
	const hit = (node: ts.Node): boolean => offset >= node.getStart(sf) && offset <= node.getEnd();
	const walk = (node: ts.Node): void => {
		if (found !== null) {
			return;
		}
		if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
			const clause = node.importClause;
			if (clause) {
				// 默认导入名（import Foo from '...'）
				if (clause.name && hit(clause.name)) {
					found = node.moduleSpecifier.text;
					return;
				}
				const bindings = clause.namedBindings;
				// 具名导入（含 as 别名两侧：点击 A 或 B 均跳说明符）
				if (bindings && ts.isNamedImports(bindings)) {
					for (const el of bindings.elements) {
						if ((el.propertyName && hit(el.propertyName)) || hit(el.name)) {
							found = node.moduleSpecifier.text;
							return;
						}
					}
				}
				// 命名空间导入（import * as NS from '...'）
				if (bindings && ts.isNamespaceImport(bindings) && hit(bindings.name)) {
					found = node.moduleSpecifier.text;
					return;
				}
			}
			return;
		}
		ts.forEachChild(node, walk);
	};
	walk(sf);
	return found;
}

/** 说明符候选扩展名与目录索引（覆盖常用模块解析子集） */
const SPEC_EXTS = ['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css', '.scss', '.less'];
const SPEC_INDEXES = ['/index.ts', '/index.tsx', '/index.js', '/index.jsx'];

/** 相对路径/别名 → 工作区相对路径（工作区外或不存在返回 null；裸包名返回 null） */
export function resolveModuleSpecifier(params: ResolveSpecifierParams): string | null {
	const { spec, fromAbs, root, paths, exists } = params;
	// 裸包名（非相对/非绝对/非别名）走 node_modules，编辑器仅支持工作区内跳转
	const isRelative = spec.startsWith('./') || spec.startsWith('../');
	const isAbsoluteFs = path.isAbsolute(spec);
	const matchedPrefix = Object.keys(paths || {}).find((pattern) => {
		const star = pattern.indexOf('/*');
		return star >= 0 ? spec.startsWith(pattern.slice(0, star + 1)) : spec === pattern;
	});
	if (!isRelative && !isAbsoluteFs && !matchedPrefix) {
		return null;
	}

	/** 单一路径候选探测：显式文件直取或目录索引补全（exists 为文件级语义，目录候选天然被排除），命中返回工作区相对路径（保留扩展名） */
	const tryTarget = (absPath: string): string | null => {
		const normalized = path.normalize(absPath);
		// 越界（root 外）一律拒绝
		const rel = path.relative(root, normalized);
		if (!rel || rel.startsWith('..')) {
			return null;
		}
		const toRelPosix = (candidate: string): string =>
			path.relative(root, candidate).split(path.sep).join('/');
		const direct = [
			normalized,
			...SPEC_EXTS.map((ext) => normalized + ext),
			...SPEC_INDEXES.map((idx) => normalized + idx),
		];
		for (const candidate of direct) {
			if (exists(candidate)) {
				// info 返回命中候选（含补全扩展名/index）的相对路径，跳转落点与真实文件一致
				return toRelPosix(candidate);
			}
		}
		return null;
	};

	if (isRelative || isAbsoluteFs) {
		const base = isAbsoluteFs ? spec : path.resolve(path.dirname(fromAbs), spec);
		return tryTarget(base);
	}

	// paths 别名：逐模式逐前缀尝试（'@/x' → prefix + 'x'）
	for (const pattern of Object.keys(paths || {})) {
		const star = pattern.indexOf('/*');
		const prefixes = paths[pattern] ?? [];
		for (const prefix of prefixes) {
			const targetBase =
				star >= 0 ? prefix.replace(/\*$/, '') + spec.slice(pattern.slice(0, star).length + 1) : prefix;
			const hitPath = tryTarget(path.resolve(root, targetBase));
			if (hitPath) {
				return hitPath;
			}
		}
	}
	return null;
}
