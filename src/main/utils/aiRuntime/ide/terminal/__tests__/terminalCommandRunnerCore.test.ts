/**
 * terminalCommandRunnerCore 单测 — shell 族识别、完成探针、目录探针、标记解析。
 *
 * 覆盖：shell 族按可执行文件名归类；三族探针语法分派；退出码解析；
 * 探针回显行不误判完成；退出码缺失单独成态；相似 token 不误判；
 * 目录标记解析（路径可含冒号）；含 token 的行剔除。
 */

import {
	buildCwdProbe,
	buildDoneProbe,
	buildExitCodeReset,
	detectShellFamily,
	parseCwdMarker,
	parseDoneMarker,
	stripTokenLines,
} from '../terminalCommandRunnerCore';
import { FIXTURE_TOKEN, POWERSHELL_SESSION_BUFFER } from '../testFixtures/powershellSessionBuffer';

describe('detectShellFamily', () => {
	it('识别 powershell 族', () => {
		expect(detectShellFamily('C:\\Program Files\\PowerShell\\7\\pwsh.exe')).toBe('powershell');
		expect(detectShellFamily('/usr/bin/powershell')).toBe('powershell');
	});

	it('识别 cmd 族', () => {
		expect(detectShellFamily('C:\\Windows\\System32\\cmd.exe')).toBe('cmd');
	});

	it('识别 posix 族', () => {
		expect(detectShellFamily('/bin/bash')).toBe('posix');
		expect(detectShellFamily('/usr/bin/zsh')).toBe('posix');
	});

	it('未知可执行文件归为 unknown', () => {
		expect(detectShellFamily('/opt/custom/weird-shell')).toBe('unknown');
	});
});

describe('done 探针', () => {
	it('posix 用 printf + $?', () => {
		const probe = buildDoneProbe('posix', 'tk1');
		expect(probe).toContain('printf');
		expect(probe).toContain('"$?"');
		expect(probe).toContain('tk1');
	});

	it('powershell 用 Write-Output + $LASTEXITCODE', () => {
		const probe = buildDoneProbe('powershell', 'tk1');
		expect(probe).toContain('Write-Output');
		expect(probe).toContain('$LASTEXITCODE');
		expect(probe).toContain('tk1');
	});

	it('cmd 用 echo + %ERRORLEVEL%', () => {
		const probe = buildDoneProbe('cmd', 'tk1');
		expect(probe).toContain('echo');
		expect(probe).toContain('%ERRORLEVEL%');
		expect(probe).toContain('tk1');
	});

	it('unknown 族降级为不支持', () => {
		expect(buildDoneProbe('unknown', 'tk1')).toBe('');
	});

	it('powershell 需要退出码重置行（清空 $LASTEXITCODE 残留）', () => {
		expect(buildExitCodeReset('powershell', 'tk1')).toContain('LASTEXITCODE = 0');
		expect(buildExitCodeReset('posix', 'tk1')).toBe('');
		expect(buildExitCodeReset('cmd', 'tk1')).toBe('');
	});

	it('解析出退出码', () => {
		expect(parseDoneMarker('noise\n__YUNA_DONE__:7:tk1__\nmore', 'tk1')).toEqual({
			state: 'completed',
			exitCode: 7,
		});
	});

	it('退出码为 0 也算完成', () => {
		expect(parseDoneMarker('__YUNA_DONE__:0:tk1__', 'tk1')).toEqual({ state: 'completed', exitCode: 0 });
	});

	it('相似 token 不误判', () => {
		expect(parseDoneMarker('__YUNA_DONE__:0:tk1x__', 'tk1').state).toBe('absent');
		expect(parseDoneMarker('__YUNA_DONE__:0:tk2__', 'tk1').state).toBe('absent');
	});

	it('命令回显行（printf 开头）不算完成也不算缺失', () => {
		expect(parseDoneMarker("printf '__YUNA_DONE__:%s:%s__\\n' \"$?\" \"tk1\"", 'tk1')).toEqual({
			state: 'absent',
			exitCode: null,
		});
	});

	it('cmd 探针回显行（echo 开头）不算完成也不算缺失', () => {
		expect(parseDoneMarker('echo __YUNA_DONE__:%ERRORLEVEL%:tk1__', 'tk1')).toEqual({
			state: 'absent',
			exitCode: null,
		});
	});

	it('标记存在但退出码字段无法解析时判为缺失退出码', () => {
		expect(parseDoneMarker('__YUNA_DONE__:?:tk1__', 'tk1')).toEqual({
			state: 'missingExitCode',
			exitCode: null,
		});
	});

	it('无标记时为 absent', () => {
		expect(parseDoneMarker('nothing here', 'tk1')).toEqual({ state: 'absent', exitCode: null });
	});

	it('回显行在先、真实输出在后时取真实输出', () => {
		const text = [
			'Write-Output ("__YUNA_DONE__:" + $LASTEXITCODE + ":tk1__")',
			'__YUNA_DONE__:7:tk1__',
		].join('\n');
		expect(parseDoneMarker(text, 'tk1')).toEqual({ state: 'completed', exitCode: 7 });
	});
});

describe('cwd 探针', () => {
	it('posix 打印 $PWD', () => {
		expect(buildCwdProbe('posix', 'tk1')).toContain('$PWD');
	});

	it('powershell 打印 $PWD.Path', () => {
		expect(buildCwdProbe('powershell', 'tk1')).toContain('$PWD.Path');
	});

	it('cmd 打印 %CD%', () => {
		expect(buildCwdProbe('cmd', 'tk1')).toContain('%CD%');
	});

	it('解析工作目录', () => {
		expect(parseCwdMarker('x\n__YUNA_CWD__:/home/me:tk1__\n', 'tk1')).toEqual({ found: true, cwd: '/home/me' });
	});

	it('路径含冒号时整体解析', () => {
		expect(parseCwdMarker('__YUNA_CWD__:C:\\work:tk1__', 'tk1')).toEqual({
			found: true,
			cwd: 'C:\\work',
		});
	});

	it('相似 token 不误判', () => {
		expect(parseCwdMarker('__YUNA_CWD__:/home/me:tk1x__', 'tk1').found).toBe(false);
	});

	it('回显行在先、真实输出在后时取真实输出', () => {
		const text = [
			'Write-Output ("__YUNA_CWD__:" + $PWD.Path + ":tk1__")',
			'__YUNA_CWD__:D:\\tmp:tk1__',
		].join('\n');
		expect(parseCwdMarker(text, 'tk1')).toEqual({ found: true, cwd: 'D:\\tmp' });
	});

	it('仅有回显行时判定未找到（回显载荷含占位符）', () => {
		const text = 'Write-Output ("__YUNA_CWD__:" + $PWD.Path + ":tk1__")';
		expect(parseCwdMarker(text, 'tk1').found).toBe(false);
	});
});

/** 真实 pty 会话缓冲区（回显行 + 真实输出行）下的解析 */
describe('真实 PowerShell 会话缓冲区解析', () => {
	it('完成标记解析出退出码 0（不受回显行影响）', () => {
		expect(parseDoneMarker(POWERSHELL_SESSION_BUFFER, FIXTURE_TOKEN)).toEqual({
			state: 'completed',
			exitCode: 0,
		});
	});

	it('目录标记解析出真实工作目录（回显行不被误当路径）', () => {
		expect(parseCwdMarker(POWERSHELL_SESSION_BUFFER, FIXTURE_TOKEN)).toEqual({
			found: true,
			cwd: 'D:\\tmp',
		});
	});
});

describe('stripTokenLines', () => {
	it('剔除含 token 的行并保留其余内容', () => {
		const raw = [
			'before',
			"printf '__YUNA_DONE__:%s:%s__\\n' \"$?\" \"tk1\"",
			'__YUNA_DONE__:0:tk1__',
			'after',
		].join('\n');
		expect(stripTokenLines(raw, 'tk1')).toBe('before\nafter');
	});

	it('无 token 时原样返回', () => {
		expect(stripTokenLines('a\nb', 'tk1')).toBe('a\nb');
	});
});
