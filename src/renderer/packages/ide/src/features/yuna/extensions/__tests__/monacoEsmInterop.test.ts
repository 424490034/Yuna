/**
 * Monaco ESM 互操作护栏：确认 Jest 能把 @codingame/monaco-vscode-api 的 ESM 转译成 CJS，
 * 避免保存链路等模块在测试加载阶段因 import 语句解析失败而无法运行。
 */

import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';

describe('Monaco ESM Jest 转译', () => {
	it('URI.parse 能解析 file scheme 资源', () => {
		/** 解析后的资源 */
		const resource = URI.parse('file:///D:/proj/a.ts');
		expect(resource.scheme).toBe('file');
		expect(resource.fsPath).toContain('a.ts');
	});

	it('URI.file 能生成 file scheme 资源', () => {
		/** 本地文件资源 */
		const resource = URI.file('D:/proj/a.ts');
		expect(resource.scheme).toBe('file');
		expect(resource.toString()).toContain('a.ts');
	});
});
