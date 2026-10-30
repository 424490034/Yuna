import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';

/** 深链扫描目录（相对项目根） */
const SCAN_DIR = path.join('src', 'renderer', 'src');

/** Yuna 面板目录标记 */
const DEEP_MARKER = 'packages/ide/src/features/yuna/';

/** 允许暴露的唯一入口后缀 */
const PANEL_ENTRY_SUFFIX = 'features/yuna/panelEntry';

/** 需要忽略的目录名 */
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'coverage']);

/** 单条深链违规记录 */
export interface YunaDeepImportViolation {
	/** 违规文件相对路径 */
	file: string;
	/** 违规行号（1 起） */
	line: number;
	/** 原始模块说明符 */
	specifier: string;
}

/** 递归收集 TypeScript 源文件 */
function collectSourceFiles(dir: string): string[] {
	const files: string[] = [];
	let entries: string[];
	try {
		entries = readdirSync(dir);
	} catch {
		return files;
	}
	for (const name of entries) {
		const full = path.join(dir, name);
		let stats: ReturnType<typeof statSync>;
		try {
			stats = statSync(full);
		} catch {
			continue;
		}
		if (stats.isDirectory()) {
			if (IGNORED_DIRS.has(name)) continue;
			files.push(...collectSourceFiles(full));
			continue;
		}
		if (/\.tsx?$/.test(name)) {
			files.push(full);
		}
	}
	return files;
}

/** 规范化说明符，便于跨平台与入口判定 */
function normalizeSpecifier(specifier: string): string {
	const withoutQuery = specifier.split('?')[0].split('#')[0];
	return withoutQuery.replace(/\\/g, '/').replace(/\.(tsx?|jsx?)$/, '');
}

/** 判断说明符是否指向唯一合法入口 panelEntry */
function isPanelEntry(specifier: string): boolean {
	return (
		specifier === PANEL_ENTRY_SUFFIX || specifier.endsWith(`/${PANEL_ENTRY_SUFFIX}`)
	);
}

/** 读取字符串字面量并记录行号 */
function pushSpecifier(
	result: Array<{ specifier: string; line: number }>,
	sourceFile: ts.SourceFile,
	expression: ts.Expression | undefined
): void {
	if (!expression) return;
	if (!ts.isStringLiteral(expression) && !ts.isNoSubstitutionTemplateLiteral(expression)) {
		return;
	}
	const { line } = sourceFile.getLineAndCharacterOfPosition(expression.getStart(sourceFile));
	result.push({ specifier: expression.text, line: line + 1 });
}

/** 基于 TypeScript AST 收集 import/export/require/动态 import 说明符 */
export function collectSpecifiers(sourceFile: ts.SourceFile): Array<{ specifier: string; line: number }> {
	const result: Array<{ specifier: string; line: number }> = [];
	/* 递归遍历 AST，只处理模块说明符节点，避免注释与字符串误伤 */
	const visit = (node: ts.Node): void => {
		if (ts.isImportDeclaration(node)) {
			pushSpecifier(result, sourceFile, node.moduleSpecifier);
		} else if (ts.isExportDeclaration(node)) {
			pushSpecifier(result, sourceFile, node.moduleSpecifier);
		} else if (ts.isImportEqualsDeclaration(node)) {
			const reference = node.moduleReference;
			if (ts.isExternalModuleReference(reference)) {
				pushSpecifier(result, sourceFile, reference.expression);
			}
		} else if (ts.isCallExpression(node)) {
			const callee = node.expression;
			if (callee.kind === ts.SyntaxKind.ImportKeyword) {
				pushSpecifier(result, sourceFile, node.arguments[0]);
			} else if (ts.isIdentifier(callee) && callee.text === 'require') {
				pushSpecifier(result, sourceFile, node.arguments[0]);
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(sourceFile);
	return result;
}

/** 按文件扩展名选择解析模式 */
function scriptKindFor(file: string): ts.ScriptKind {
	return file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
}

/** 扫描指定项目根目录下的 Yuna 深链引用 */
export function findYunaDeepImports(rootDir: string): YunaDeepImportViolation[] {
	const violations: YunaDeepImportViolation[] = [];
	const scanRoot = path.join(rootDir, SCAN_DIR);
	for (const file of collectSourceFiles(scanRoot)) {
		const content = readFileSync(file, 'utf8');
		const sourceFile = ts.createSourceFile(
			file,
			content,
			ts.ScriptTarget.Latest,
			true,
			scriptKindFor(file)
		);
		for (const item of collectSpecifiers(sourceFile)) {
			const normalized = normalizeSpecifier(item.specifier);
			if (!normalized.includes(DEEP_MARKER)) continue;
			if (isPanelEntry(normalized)) continue;
			violations.push({
				file: path.relative(rootDir, file),
				line: item.line,
				specifier: item.specifier,
			});
		}
	}
	return violations;
}

/** 格式化单条违规为可读文本 */
export function formatYunaDeepImportViolation(violation: YunaDeepImportViolation): string {
	return `${violation.file}:${violation.line}  ${violation.specifier}`;
}

/** CLI 入口：输出违规并以退出码表达结果 */
function main(): void {
	const rootIndex = process.argv.indexOf('--root');
	let rootDir = process.cwd();
	if (rootIndex >= 0) {
		const value = process.argv[rootIndex + 1];
		/* --root 后缺少目录参数时明确报错并以 2 退出 */
		if (!value || value.startsWith('--')) {
			console.error('[check-yuna-deep-import] 错误：--root 后必须提供项目根目录');
			process.exitCode = 2;
			return;
		}
		rootDir = value;
	}
	const violations = findYunaDeepImports(rootDir);
	if (violations.length === 0) {
		console.log('[check-yuna-deep-import] PASS：未发现 Yuna 面板深链引用');
		return;
	}
	console.error(`[check-yuna-deep-import] FAIL：${violations.length} 处深链引用`);
	for (const violation of violations) {
		console.error(`  - ${formatYunaDeepImportViolation(violation)}`);
	}
	console.error('修复建议：主应用统一从 features/yuna/panelEntry 引入面板导出');
	process.exitCode = 1;
}

/* 通过入口文件名判定直接运行，兼容 tsx / node / jest 环境（不依赖 CJS 的 require.main） */
const invokedName = path.basename(process.argv[1] ?? '');
if (invokedName.startsWith('check-yuna-deep-import.')) {
	main();
}
