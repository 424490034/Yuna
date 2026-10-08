/**
 * 提示符识别测试：覆盖各 shell 提示符形态与负例。
 */
import { detectPrompt } from '../promptDetection';

describe('detectPrompt', () => {
	it('识别 bash 提示符', () => {
		expect(detectPrompt('$ ', undefined)).toEqual({ prompt: '$' });
	});

	it('识别 PowerShell 提示符并标记单行', () => {
		expect(detectPrompt('PS C:\\Users\\me> ', undefined)).toEqual({
			prompt: 'PS C:\\Users\\me> ',
			likelySingleLine: true,
		});
	});

	it('识别 Python 提示符', () => {
		expect(detectPrompt('>>> ', undefined)).toEqual({ prompt: '>>> ', likelySingleLine: true });
	});

	it('识别 cmd 提示符', () => {
		expect(detectPrompt('C:\\code>', undefined)).toEqual({ prompt: 'C:\\code>', likelySingleLine: true });
	});

	it('识别动态结束符（自定义提示符）', () => {
		// info 自定义提示符匹配到 \u276f 结束（不含其后的空白）
		expect(detectPrompt('me@host \u276f ', undefined)).toEqual({ prompt: 'me@host \u276f' });
	});

	it('普通输出行不识别为提示符', () => {
		expect(detectPrompt('hello world', undefined)).toBeUndefined();
		expect(detectPrompt('', undefined)).toBeUndefined();
	});
});
