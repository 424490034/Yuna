// info 辅助角色模型回填归一化单测：settings:get 回显逐键剥空白，translate/vision 不丢失
import { normalizeRoleModelSettings } from '../../../../../../agent-chat/src/types/agentSettingsTypes';

describe('normalizeRoleModelSettings', () => {
	it('回填保留 translate 与 vision（剥空白）', () => {
		expect(
			normalizeRoleModelSettings({ translate: ' m-translate ', vision: 'm-vision' }),
		).toEqual({ translate: 'm-translate', vision: 'm-vision' });
	});

	it('回填保留全部合法角色', () => {
		expect(
			normalizeRoleModelSettings({
				title: 'a',
				memory: 'b',
				summary: 'c',
				commit: 'd',
				advisor: 'e',
				judge: 'f',
				vision: 'g',
				translate: 'h',
			}),
		).toEqual({
			title: 'a',
			memory: 'b',
			summary: 'c',
			commit: 'd',
			advisor: 'e',
			judge: 'f',
			vision: 'g',
			translate: 'h',
		});
	});

	it('空值 / 非字符串 / 非法键丢弃', () => {
		expect(normalizeRoleModelSettings({ translate: '  ', vision: 123, unknown: 'x' })).toEqual({});
	});

	it('非对象输入返回空对象', () => {
		expect(normalizeRoleModelSettings(undefined)).toEqual({});
		expect(normalizeRoleModelSettings(null)).toEqual({});
		expect(normalizeRoleModelSettings('x')).toEqual({});
	});

	it('plugin 角色保留（剥空白）；非法键丢弃', () => {
		expect(normalizeRoleModelSettings({ plugin: ' m-plugin ', unknown: 'x' })).toEqual({
			plugin: 'm-plugin',
		});
		expect(normalizeRoleModelSettings({ plugin: '   ' })).toEqual({});
	});

	it('speech 角色保留并去空白', () => {
		expect(normalizeRoleModelSettings({ speech: ' m-speech ' })).toEqual({ speech: 'm-speech' });
		expect(normalizeRoleModelSettings({ speech: '   ' })).toEqual({});
	});
});
