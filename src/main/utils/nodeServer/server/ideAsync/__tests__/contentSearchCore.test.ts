/**
 * contentSearchCore 单测：
 * - isPathInsideRoot 路径守卫（兄弟前缀/根内/等于根/../win32 大小写）
 * - resolveDirUnderRoot 目录范围解析（穿越/绝对路径/空串/正常子目录）
 * - buildReplacer 替换器（literal wholeWord / regex wholeWord / preserveCase 回归）
 */

import path from 'node:path';
import { buildReplacer, isPathInsideRoot, resolveDirUnderRoot } from '../contentSearchCore';

describe('isPathInsideRoot', () => {
	it('兄弟前缀目录不误判为根内（D:\\proj vs D:\\proj-evil）', () => {
		expect(isPathInsideRoot('D:\\proj', 'D:\\proj-evil\\x')).toBe(false);
	});

	it('根内子文件判定为 true', () => {
		expect(isPathInsideRoot('D:\\proj', 'D:\\proj\\src\\a.ts')).toBe(true);
	});

	it('恰好等于根判定为 true', () => {
		expect(isPathInsideRoot('D:\\proj', 'D:\\proj')).toBe(true);
	});

	it('.. 逃逸判定为 false', () => {
		expect(isPathInsideRoot('D:\\proj', 'D:\\proj\\..\\escape.txt')).toBe(false);
	});

	it('win32 大小写差异视为根内（D:\\PROJ\\x vs root d:\\proj）', () => {
		expect(isPathInsideRoot('d:\\proj', 'D:\\PROJ\\x')).toBe(true);
	});
});

describe('resolveDirUnderRoot', () => {
	const root = path.resolve('D:\\proj');

	it('正常子目录解析成功', () => {
		const r = resolveDirUnderRoot('D:\\proj', 'src');
		expect(r).not.toBeNull();
		expect(path.resolve(r!)).toBe(path.resolve(root, 'src'));
	});

	it('.. 段返回 null', () => {
		expect(resolveDirUnderRoot('D:\\proj', '..')).toBeNull();
	});

	it('a/../../b 穿越（含 .. 段）返回 null', () => {
		expect(resolveDirUnderRoot('D:\\proj', 'a/../../b')).toBeNull();
	});

	it('绝对路径 E:/evil 返回 null', () => {
		expect(resolveDirUnderRoot('D:\\proj', 'E:/evil')).toBeNull();
	});

	it('以 / 开头的绝对路径返回 null', () => {
		expect(resolveDirUnderRoot('D:\\proj', '/abs')).toBeNull();
	});

	it('空串返回根本身', () => {
		const r = resolveDirUnderRoot('D:\\proj', '');
		expect(r).not.toBeNull();
		expect(path.resolve(r!)).toBe(path.resolve('D:\\proj'));
	});

	it('src/components 多段 join 成功', () => {
		const r = resolveDirUnderRoot('D:\\proj', 'src/components');
		expect(r).not.toBeNull();
		expect(path.resolve(r!)).toBe(path.resolve(root, 'src', 'components'));
	});
});

describe('buildReplacer', () => {
	it('字面量 wholeWord=true 只替换独立词（含大小写变体）', () => {
		const r = buildReplacer('cat', { wholeWord: true, replacement: 'dog' })('category catalog cat Cat');
		expect(r.count).toBe(2);
		expect(r.text).toBe('category catalog dog dog');
	});

	it('字面量 wholeWord=false 替换全部 4 处', () => {
		const r = buildReplacer('cat', { wholeWord: false, replacement: 'dog' })('category catalog cat Cat');
		expect(r.count).toBe(4);
		expect(r.text).toBe('dogegory dogalog dog dog');
	});

	it('正则 wholeWord=true 只命中独立数字段', () => {
		const r = buildReplacer('\\d+', { wholeWord: true, isRegex: true, replacement: '#' })('abc123 456');
		expect(r.count).toBe(1);
		expect(r.text).toBe('abc123 #');
	});

	it('preserveCase 回归：全大写匹配套用首字母大写替换形态', () => {
		const r = buildReplacer('abc', { matchCase: false, preserveCase: true, replacement: 'x' })('ABC');
		expect(r.count).toBe(1);
		expect(r.text).toBe('X');
	});
});
