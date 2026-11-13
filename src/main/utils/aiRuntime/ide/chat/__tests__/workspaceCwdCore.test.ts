/**
 * workspaceCwdCore 单测 — 工作目录解析与前导 cd 归一化。
 *
 * 覆盖：缺省返回工作区根、相对路径解析、目录不存在、指向文件、逃逸工作区；
 * 前导 cd 提取（单 token / 引号路径 / 转义 / 顶层 &&）与各放弃条件；
 * 有效执行计划（显式 cwd 优先 / 归一化改写 / 目标无效时保持原样）。
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { extractLeadingCdCwd, resolveEffectiveCommand, resolveWorkspaceCwd } from '../workspaceCwdCore';

describe('resolveWorkspaceCwd', () => {
	let root: string;

	beforeAll(() => {
		root = mkdtempSync(path.join(tmpdir(), 'yuna-cwd-'));
		mkdirSync(path.join(root, 'src'));
		writeFileSync(path.join(root, 'file.txt'), 'x');
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	it('缺省返回工作区根', () => {
		expect(resolveWorkspaceCwd(undefined, root)).toBe(path.resolve(root));
		expect(resolveWorkspaceCwd('  ', root)).toBe(path.resolve(root));
	});

	it('相对路径基于工作区根解析', () => {
		expect(resolveWorkspaceCwd('src', root)).toBe(path.join(path.resolve(root), 'src'));
	});

	it('目录不存在时报错', () => {
		expect(() => resolveWorkspaceCwd('nope', root)).toThrow(/does not exist/);
	});

	it('指向文件时报错', () => {
		expect(() => resolveWorkspaceCwd('file.txt', root, { requireDirectory: true })).toThrow(/not a directory/);
	});

	it('逃逸工作区时报错', () => {
		expect(() => resolveWorkspaceCwd('../escape', root)).toThrow(/escapes workspace boundary/);
	});

	it('目录名以 .. 开头（形如 ..foo）不误判为逃逸', () => {
		mkdirSync(path.join(root, '..foo'));
		expect(resolveWorkspaceCwd('..foo', root)).toBe(path.join(path.resolve(root), '..foo'));
	});

	it('无工作区且未指定目录时返回 undefined（继承进程目录）', () => {
		expect(resolveWorkspaceCwd(undefined, undefined)).toBeUndefined();
	});
});

describe('extractLeadingCdCwd', () => {
	it('提取单路径 token 的前导 cd', () => {
		expect(extractLeadingCdCwd('cd src && npm test')).toEqual({ cwd: 'src', rest: 'npm test' });
	});

	it('引号路径解析为字面路径', () => {
		expect(extractLeadingCdCwd('cd "my dir" && ls')).toEqual({ cwd: 'my dir', rest: 'ls' });
		expect(extractLeadingCdCwd("cd 'my dir' && ls")).toEqual({ cwd: 'my dir', rest: 'ls' });
	});

	it('双引号内转义字符按 shell 规则解析', () => {
		expect(extractLeadingCdCwd('cd "a\\"b" && ls')).toEqual({ cwd: 'a"b', rest: 'ls' });
	});

	it('未加引号的反斜杠转义下一个字符', () => {
		expect(extractLeadingCdCwd('cd my\\ dir && ls')).toEqual({ cwd: 'my dir', rest: 'ls' });
	});

	it('遇路径与 && 之间的重定向放弃提取', () => {
		expect(extractLeadingCdCwd('cd src 2>/dev/null && npm test')).toBeNull();
	});

	it('&& 之后的重定向不影响提取', () => {
		expect(extractLeadingCdCwd('cd src && npm test 2>/dev/null')).toEqual({
			cwd: 'src',
			rest: 'npm test 2>/dev/null',
		});
	});

	it('多段 && 仍提取首个目录切换', () => {
		expect(extractLeadingCdCwd('cd a && cd b && ls')).toEqual({ cwd: 'a', rest: 'cd b && ls' });
	});

	it('保留 ~ 供下游展开', () => {
		expect(extractLeadingCdCwd('cd ~/proj && make')).toEqual({ cwd: '~/proj', rest: 'make' });
	});

	it('&& 前无空格也可提取', () => {
		expect(extractLeadingCdCwd('cd src&& ls')).toEqual({ cwd: 'src', rest: 'ls' });
	});

	it('遇 || | 放弃提取，接受分号连接', () => {
		expect(extractLeadingCdCwd('cd src || ls')).toBeNull();
		expect(extractLeadingCdCwd('cd src | ls')).toBeNull();
		expect(extractLeadingCdCwd('cd src ; ls')).toEqual({ cwd: 'src', rest: 'ls' });
		expect(extractLeadingCdCwd('cd src; ls')).toEqual({ cwd: 'src', rest: 'ls' });
	});

	it('仅切目录无后续命令时返回空命令体（由执行计划决定是否提升）', () => {
		expect(extractLeadingCdCwd('cd src;')).toEqual({ cwd: 'src', rest: '' });
	});

	it('拒 case 终结符与后台连接（;; / ;& / ;|）', () => {
		expect(extractLeadingCdCwd('cd src ;; ls')).toBeNull();
		expect(extractLeadingCdCwd('cd src ;& ls')).toBeNull();
		expect(extractLeadingCdCwd('cd src ;| ls')).toBeNull();
	});

	it('遇多参数放弃提取', () => {
		expect(extractLeadingCdCwd('cd src extra && ls')).toBeNull();
	});

	it('遇换行与 shell 展开放弃提取', () => {
		expect(extractLeadingCdCwd('cd src\nls')).toBeNull();
		expect(extractLeadingCdCwd('cd $HOME && ls')).toBeNull();
		expect(extractLeadingCdCwd('cd `pwd` && ls')).toBeNull();
	});

	it('引号未闭合时放弃提取', () => {
		expect(extractLeadingCdCwd('cd "src && ls')).toBeNull();
	});

	it('非前导 cd 不提取', () => {
		expect(extractLeadingCdCwd('npm test && cd src')).toBeNull();
		expect(extractLeadingCdCwd('cdx src && ls')).toBeNull();
	});
});

describe('resolveEffectiveCommand 有效执行计划', () => {
	let root: string;

	beforeAll(() => {
		root = mkdtempSync(path.join(tmpdir(), 'yuna-plan-'));
		mkdirSync(path.join(root, 'src'));
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	it('显式工作目录优先：前导 cd 不生效且命令体保持原样', () => {
		const plan = resolveEffectiveCommand({ command: 'cd src && ls', cwd: root, workspaceRoot: root });
		expect(plan.cwd).toBe(path.resolve(root));
		expect(plan.command).toBe('cd src && ls');
	});

	it('未给工作目录时前导 cd 归一化为目标目录并改写命令体', () => {
		const plan = resolveEffectiveCommand({ command: 'cd src && ls', workspaceRoot: root });
		expect(plan.cwd).toBe(path.join(path.resolve(root), 'src'));
		expect(plan.command).toBe('ls');
	});

	it('前导 cd 目标不存在时保持命令原样并落在工作区根', () => {
		const plan = resolveEffectiveCommand({ command: 'cd nope && ls', workspaceRoot: root });
		expect(plan.cwd).toBe(path.resolve(root));
		expect(plan.command).toBe('cd nope && ls');
	});

	it('分号前导 cd 在目标存在时提升为结构化工作目录', () => {
		const plan = resolveEffectiveCommand({ command: 'cd src; ls', workspaceRoot: root });
		expect(plan.cwd).toBe(path.join(path.resolve(root), 'src'));
		expect(plan.command).toBe('ls');
	});

	it('分号前导 cd 目标不存在时保持命令原样（保留 shell 失败后续跑语义）', () => {
		const plan = resolveEffectiveCommand({ command: 'cd nope; ls', workspaceRoot: root });
		expect(plan.cwd).toBe(path.resolve(root));
		expect(plan.command).toBe('cd nope; ls');
	});

	it('仅切目录无后续命令时保留原命令，不产生空命令体', () => {
		const plan = resolveEffectiveCommand({ command: 'cd src;', workspaceRoot: root });
		expect(plan.cwd).toBe(path.resolve(root));
		expect(plan.command).toBe('cd src;');
	});

	it('显式工作目录不存在时抛错', () => {
		expect(() => resolveEffectiveCommand({ command: 'ls', cwd: path.join(root, 'nope'), workspaceRoot: root })).toThrow(
			/does not exist/,
		);
	});
});
