/**
 * persistentShellCdCore 单测 — 纯目录切换命令识别。
 *
 * 覆盖：裸 cd、带路径、引号形态、选项终止形态；拒绝复合连接、多参数、
 * 选项形态、shell 展开、家目录缩写、换行与前缀相似命令。
 */

import { isPureCdCommand } from '../persistentShellCdCore';

describe('isPureCdCommand', () => {
	it('识别裸 cd', () => {
		expect(isPureCdCommand('cd')).toBe(true);
		expect(isPureCdCommand('  cd  ')).toBe(true);
	});

	it('识别带路径的 cd', () => {
		expect(isPureCdCommand('cd src')).toBe(true);
		expect(isPureCdCommand('cd "my dir"')).toBe(true);
		expect(isPureCdCommand("cd 'my dir'")).toBe(true);
	});

	it('识别选项终止形态', () => {
		expect(isPureCdCommand('cd -- src')).toBe(true);
	});

	it('拒绝复合命令', () => {
		expect(isPureCdCommand('cd src && npm test')).toBe(false);
		expect(isPureCdCommand('cd src; ls')).toBe(false);
		expect(isPureCdCommand('cd src | cat')).toBe(false);
	});

	it('拒绝多参数与选项形态', () => {
		expect(isPureCdCommand('cd src extra')).toBe(false);
		expect(isPureCdCommand('cd -P src')).toBe(false);
	});

	it('拒绝 shell 展开与家目录缩写', () => {
		expect(isPureCdCommand('cd $HOME/x')).toBe(false);
		expect(isPureCdCommand('cd ~/x')).toBe(false);
		expect(isPureCdCommand('cd ~user/x')).toBe(false);
		expect(isPureCdCommand('cd src*')).toBe(false);
	});

	it('拒绝换行与前缀相似命令', () => {
		expect(isPureCdCommand('cd src\nls')).toBe(false);
		expect(isPureCdCommand('cdx src')).toBe(false);
	});
});
