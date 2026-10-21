/**
 * terminalCommandRunnerCore 单测 — shell 族识别、完成/目录探针、标记解析。
 *
 * 覆盖：shell 族识别；三族探针语法；退出码重置行；数字退出码解析（取最后一个匹配）；
 * 命令回显行不误判；退出码缺失态；相似 token 不误判；目录标记解析；
 * 探针痕迹剔除（只剔片段不剔整行，保住无换行结尾的用户输出）。
 */

import {
	buildCwdProbe,
	buildDoneProbe,
	buildExitCodeReset,
	detectShellFamily,
	parseCwdMarker,
	parseDoneMarker,
	stripProbeArtifacts,
} from '../terminalCommandRunnerCore';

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

	it('多个匹配取最后一个（真实输出在回显之后）', () => {
		const text = ['__YUNA_DONE__:5:tk1__', 'user output', '__YUNA_DONE__:0:tk1__'].join('\n');
		expect(parseDoneMarker(text, 'tk1')).toEqual({ state: 'completed', exitCode: 0 });
	});

	it('相似 token 不误判', () => {
		expect(parseDoneMarker('__YUNA_DONE__:0:tk1x__', 'tk1').state).toBe('absent');
		expect(parseDoneMarker('__YUNA_DONE__:0:tk2__', 'tk1').state).toBe('absent');
	});

	it('命令回显行（printf 开头）不算完成也不算缺失', () => {
		const echo = buildDoneProbe('posix', 'tk1');
		expect(parseDoneMarker(echo, 'tk1').state).toBe('absent');
	});

	it('powershell 回显行不算完成也不算缺失', () => {
		const echo = buildDoneProbe('powershell', 'tk1');
		expect(parseDoneMarker(echo, 'tk1').state).toBe('absent');
	});

	it('cmd 回显行不算完成也不算缺失', () => {
		const echo = buildDoneProbe('cmd', 'tk1');
		expect(parseDoneMarker(echo, 'tk1').state).toBe('absent');
	});

	it('行首标记但退出码无法解析时判为缺失退出码', () => {
		expect(parseDoneMarker('__YUNA_DONE__:?:tk1__', 'tk1')).toEqual({
			state: 'missingExitCode',
			exitCode: null,
		});
	});

	it('无标记时为 absent', () => {
		expect(parseDoneMarker('nothing here', 'tk1')).toEqual({ state: 'absent', exitCode: null });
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
		expect(parseCwdMarker('x\n__YUNA_CWD__:/home/me:tk1__\n', 'tk1')).toEqual({
			found: true,
			cwd: '/home/me',
		});
	});

	it('路径含冒号时整体解析', () => {
		expect(parseCwdMarker('__YUNA_CWD__:D:\\work:tk1__', 'tk1')).toEqual({
			found: true,
			cwd: 'D:\\work',
		});
	});

	it('相似 token 不误判', () => {
		expect(parseCwdMarker('__YUNA_CWD__:/home/me:tk1x__', 'tk1').found).toBe(false);
	});

	it('回显行在先、真实输出在后时取真实输出', () => {
		const echo = buildCwdProbe('powershell', 'tk1');
		const text = [echo, '__YUNA_CWD__:D:\\tmp:tk1__'].join('\n');
		expect(parseCwdMarker(text, 'tk1')).toEqual({ found: true, cwd: 'D:\\tmp' });
	});

	it('仅有回显行时判定未找到（回显载荷含占位符）', () => {
		const echo = buildCwdProbe('powershell', 'tk1');
		expect(parseCwdMarker(echo, 'tk1').found).toBe(false);
	});

	it('目录名含括号时仍被接受', () => {
		expect(parseCwdMarker('__YUNA_CWD__:/home/me/proj (v2):tk1__', 'tk1')).toEqual({
			found: true,
			cwd: '/home/me/proj (v2)',
		});
	});
});

describe('stripProbeArtifacts', () => {
	it('剔除探针回显与标记，保留其余内容', () => {
		const probe = buildDoneProbe('posix', 'tk1');
		const raw = ['before', probe, '__YUNA_DONE__:0:tk1__', 'after'].join('\n');
		expect(stripProbeArtifacts(raw, 'tk1', [probe])).toContain('before');
		expect(stripProbeArtifacts(raw, 'tk1', [probe])).toContain('after');
		expect(stripProbeArtifacts(raw, 'tk1', [probe])).not.toContain('__YUNA_DONE__');
	});

	it('用户输出无结尾换行时不被连带剔除', () => {
		const probe = buildDoneProbe('posix', 'tk1');
		const raw = `userOutput${probe}__YUNA_DONE__:0:tk1__`;
		const cleaned = stripProbeArtifacts(raw, 'tk1', [probe]);
		expect(cleaned).toContain('userOutput');
	});
});
