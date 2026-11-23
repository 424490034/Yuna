/**
 * workspaceIndexAdapter 测试：索引根键/相对键归一，统一跨层键形态。
 */
import {
	normalizeWorkspaceRootKey,
	toWorkspaceRelativeKey,
	workspaceIndexFileKey,
} from '../workspaceIndexAdapter';

describe('workspaceIndexAdapter 键归一', () => {
	it('根键归一：反斜杠转正斜杠并去尾斜杠', () => {
		expect(normalizeWorkspaceRootKey('C:\\work\\space\\')).toBe('C:/work/space');
		expect(normalizeWorkspaceRootKey('/home/user/ws/')).toBe('/home/user/ws');
	});

	it('相对键归一：反斜杠转正斜杠并去 ./ 前缀', () => {
		expect(toWorkspaceRelativeKey('C:/ws', 'src\\main\\a.ts')).toBe('src/main/a.ts');
		expect(toWorkspaceRelativeKey('C:/ws', './src/a.ts')).toBe('src/a.ts');
	});

	it('绝对路径按根剥离为相对路径', () => {
		expect(toWorkspaceRelativeKey('C:\\ws', 'C:\\ws\\src\\a.ts')).toBe('src/a.ts');
		expect(toWorkspaceRelativeKey('C:/ws/', 'C:/ws/src/a.ts')).toBe('src/a.ts');
	});

	it('根自身归一为空串，根外绝对路径原样返回', () => {
		expect(toWorkspaceRelativeKey('C:/ws', 'C:/ws')).toBe('');
		expect(toWorkspaceRelativeKey('C:/ws', 'D:/other/a.ts')).toBe('D:/other/a.ts');
	});

	it('文件键由根键与相对键组成，跨斜杠形态一致', () => {
		const forward = workspaceIndexFileKey('C:/ws/', 'src/a.ts');
		const backward = workspaceIndexFileKey('C:\\ws\\', 'src\\a.ts');
		expect(forward).toBe(backward);
		expect(forward).toBe('C:/ws\u0000src/a.ts');
	});
});
