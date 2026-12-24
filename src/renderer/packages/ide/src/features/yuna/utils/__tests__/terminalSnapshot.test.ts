/**
 * 终端快照构造测试：路径生成、正文头部与输出保真。
 */
import {
	buildCommandSnapshot,
	buildTerminalSnapshotContent,
	buildTerminalSnapshotRelPath,
	formatSnapshotTime,
	TERMINAL_SNAPSHOT_REL_DIR,
} from '../../../../../../agent-chat/src/utils/terminalSnapshot';

describe('buildTerminalSnapshotRelPath', () => {
	it('落在工作区元数据目录并带时间戳与随机后缀', () => {
		const rel = buildTerminalSnapshotRelPath(1700000000000, 'a1b2c3d4');
		expect(rel).toBe(`${TERMINAL_SNAPSHOT_REL_DIR}/term-1700000000000-a1b2c3d4.log`);
	});

	it('随机后缀含非法字符时被清洗，空后缀回落 snap', () => {
		expect(buildTerminalSnapshotRelPath(1, '!!')).toContain('-snap.log');
	});
});

describe('buildCommandSnapshot', () => {
	it('命令级快照：行数按有效行计，退出码可选携带', () => {
		const s = buildCommandSnapshot({ command: 'git status', cwd: 'd:/repo', exitCode: 0, output: 'a\nb\n\n' });
		expect(s.command).toBe('git status');
		expect(s.exitCode).toBe(0);
		// info 末尾空行不计入行数
		expect(s.lineCount).toBe(2);
		const noCode = buildCommandSnapshot({ command: 'ls', cwd: '', output: 'x' });
		expect(noCode.exitCode).toBeUndefined();
		expect(noCode.lineCount).toBe(1);
	});
});

describe('formatSnapshotTime', () => {
	it('补零到 YYYY-MM-DD HH:mm:ss', () => {
		expect(formatSnapshotTime(new Date(2026, 9, 8, 9, 5, 3))).toBe('2026-10-08 09:05:03');
	});
});

describe('buildTerminalSnapshotContent', () => {
	it('头部包含命令、目录、时间与行数，正文保留选中输出', () => {
		const content = buildTerminalSnapshotContent(
			{ command: 'npm test', cwd: 'd:/repo', output: 'PASS\nFAIL', lineCount: 2 },
			new Date(2026, 9, 8, 12, 34, 56),
		);
		expect(content).toContain('# 命令: npm test');
		expect(content).toContain('# 目录: d:/repo');
		expect(content).toContain('# 捕获时间: 2026-10-08 12:34:56');
		expect(content).toContain('# 以下为用户选中输出（共 2 行）');
		expect(content.endsWith('PASS\nFAIL\n')).toBe(true);
	});

	it('命令/目录缺失时给出占位文案', () => {
		const content = buildTerminalSnapshotContent({ command: '  ', cwd: '', output: 'x', lineCount: 1 });
		expect(content).toContain('# 命令: (未捕获)');
		expect(content).toContain('# 目录: (未知)');
	});

	it('CRLF 归一为 LF', () => {
		const content = buildTerminalSnapshotContent({ command: 'c', cwd: '', output: 'a\r\nb', lineCount: 2 });
		expect(content.endsWith('a\nb\n')).toBe(true);
	});

	it('退出码捕获时写入头部，未捕获时不写退出码行', () => {
		// info OSC 633;D 上报退出码（上游 asValue 语义：仅已捕获时输出）
		const withCode = buildTerminalSnapshotContent({
			command: 'npm test',
			cwd: 'd:/repo',
			exitCode: 1,
			output: 'FAIL',
			lineCount: 1,
		});
		expect(withCode).toContain('# 退出码: 1');
		const withoutCode = buildTerminalSnapshotContent({ command: 'npm test', cwd: 'd:/repo', output: 'ok', lineCount: 1 });
		expect(withoutCode).not.toContain('# 退出码');
	});
});
