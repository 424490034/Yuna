/**
 * 会话代码块纯逻辑：语言标签归一与复制状态机。
 */
import {
	buildCodeLines,
	isCodeCopyDisabled,
	normalizeCodeLanguage,
	reduceCodeCopyState,
	resolveCodeCopyLabelKey,
} from '../../../../../../agent-chat/src/utils/chatCodeBlockCore';

describe('buildCodeLines', () => {
	it('空代码返回空数组，不产生行号', () => {
		expect(buildCodeLines('')).toEqual([]);
	});

	it('按换行拆分并计算行数', () => {
		expect(buildCodeLines('a\nb\nc')).toEqual(['a', 'b', 'c']);
		expect(buildCodeLines('a\nb\nc')).toHaveLength(3);
	});

	it('保留中间与末尾空行', () => {
		expect(buildCodeLines('a\n\nb')).toEqual(['a', '', 'b']);
		expect(buildCodeLines('a\n')).toEqual(['a', '']);
	});

	it('兼容 CRLF 换行', () => {
		expect(buildCodeLines('a\r\nb')).toEqual(['a', 'b']);
	});
});

describe('normalizeCodeLanguage', () => {
	it('去掉 language- 前缀并转小写', () => {
		expect(normalizeCodeLanguage('language-TS')).toBe('typescript');
		expect(normalizeCodeLanguage('language-cpp')).toBe('cpp');
	});

	it('补全常见简写', () => {
		expect(normalizeCodeLanguage('js')).toBe('javascript');
		expect(normalizeCodeLanguage('py')).toBe('python');
		expect(normalizeCodeLanguage('yml')).toBe('yaml');
		expect(normalizeCodeLanguage('md')).toBe('markdown');
	});

	it('仅取首个类名并保留特殊字符', () => {
		expect(normalizeCodeLanguage('language-c++  extra')).toBe('c++');
		expect(normalizeCodeLanguage('  Rust  ')).toBe('rust');
	});

	it('空值与空前缀返回空串', () => {
		expect(normalizeCodeLanguage('')).toBe('');
		expect(normalizeCodeLanguage(null)).toBe('');
		expect(normalizeCodeLanguage(undefined)).toBe('');
		expect(normalizeCodeLanguage('language-')).toBe('');
	});
});

describe('reduceCodeCopyState', () => {
	it('仅空闲态可以开始复制', () => {
		expect(reduceCodeCopyState('idle', 'start')).toBe('copying');
		expect(reduceCodeCopyState('copying', 'start')).toBe('copying');
		expect(reduceCodeCopyState('copied', 'start')).toBe('copied');
	});

	it('复制进行中可迁移到成功或失败', () => {
		expect(reduceCodeCopyState('copying', 'success')).toBe('copied');
		expect(reduceCodeCopyState('copying', 'failure')).toBe('failed');
		expect(reduceCodeCopyState('idle', 'success')).toBe('idle');
		expect(reduceCodeCopyState('failed', 'success')).toBe('failed');
	});

	it('复位事件回到空闲态', () => {
		expect(reduceCodeCopyState('copied', 'reset')).toBe('idle');
		expect(reduceCodeCopyState('failed', 'reset')).toBe('idle');
		expect(reduceCodeCopyState('copying', 'reset')).toBe('idle');
	});
});

describe('复制按钮派生状态', () => {
	it('非空闲态全部禁用，防止重复触发', () => {
		expect(isCodeCopyDisabled('idle')).toBe(false);
		expect(isCodeCopyDisabled('copying')).toBe(true);
		expect(isCodeCopyDisabled('copied')).toBe(true);
		expect(isCodeCopyDisabled('failed')).toBe(true);
	});

	it('按状态返回文案 key', () => {
		expect(resolveCodeCopyLabelKey('idle')).toBe('agent.codeBlock.copy');
		expect(resolveCodeCopyLabelKey('copying')).toBe('agent.codeBlock.copy');
		expect(resolveCodeCopyLabelKey('copied')).toBe('agent.codeBlock.copied');
		expect(resolveCodeCopyLabelKey('failed')).toBe('agent.codeBlock.copyFailed');
	});
});
