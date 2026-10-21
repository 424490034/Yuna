/**
 * 真实 pty 会话缓冲区夹具 — PowerShell 族。
 *
 * 采集自运行中的 IDE 调试实例（Windows conpty + pwsh 7），
 * 覆盖：命令回显行（含 ANSI 着色）与真实输出行并存，完成标记与目录标记各一组。
 * 用途：验证解析函数在真实回显形态下不误判（回显行载荷含占位符）。
 */

/** 夹具中的探针 token */
export const FIXTURE_TOKEN = 'tkfix01';

/** 真实会话缓冲区原文（回显行 + 真实输出行，含 ANSI 着色） */
export const POWERSHELL_SESSION_BUFFER = [
	'\u001b[?25l\u001b[2J\u001b[m\u001b[HPS D:\\code\\me\\yuan-platform>\u001b[1C',
	'\u001b[92m$global:LASTEXITCODE \u001b[90m= \u001b[97m0 \u001b[32m# tkhh6adj\u001b[m\r\n',
	'PS D:\\code\\me\\yuan-platform> \u001b[?25l\u001b[4;10H> \u001b[93mcd \u001b[m/tmp\u001b[K\r\n',
	'\u001b[118XPS D:\\tmp> \u001b[?25l\u001b[4;10H> \u001b[93mWrite-Output \u001b[m( \u001b[36m"__YUNA_DONE__:" \u001b[90m+ \u001b[92m$(if ($LASTEXITCODE -ne 0) { $LASTEXITCODE } elseif ($?) { 0 } else { 1 }) \u001b[90m+ \u001b[36m":tkfix01__"\u001b[m)\r\n',
	'\u001b[?25h__YUNA_DONE__:0:tkfix01__\r\n',
	'PS D:\\tmp> \u001b[?25l\u001b[6;10H> \u001b[93mWrite-Output \u001b[m( \u001b[36m"__YUNA_CWD__:" \u001b[90m+ \u001b[92m$PWD\u001b[m.Path \u001b[90m+ \u001b[36m":tkfix01__"\u001b[m)\u001b[K\r\n',
	'\u001b[15X\u001b[?25h__YUNA_CWD__:D:\\tmp:tkfix01__\r\n',
	'PS D:\\tmp> ',
].join('');
