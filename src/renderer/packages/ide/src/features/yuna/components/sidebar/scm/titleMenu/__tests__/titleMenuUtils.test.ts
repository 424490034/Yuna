/**
 * titleMenuUtils 测试：远端引用拆分与远程标签目标编解码。
 */

import {
	decodeRemoteTagTarget,
	encodeRemoteTagTarget,
	shortLocalName,
	splitRemoteRef,
} from '../../../../../../../../../agent-chat/src/components/sidebar/scm/titleMenu/titleMenuUtils';

describe('SCM 标题动作工具', () => {
	it('按首个斜杠拆分远端引用', () => {
		expect(splitRemoteRef('origin/feature/x')).toEqual({ remote: 'origin', branch: 'feature/x' });
		expect(shortLocalName('origin/feature/x')).toBe('feature/x');
	});

	it('无法识别远端时 remote 为空串', () => {
		expect(splitRemoteRef('main')).toEqual({ remote: '', branch: 'main' });
		expect(splitRemoteRef('/feature')).toEqual({ remote: '', branch: '/feature' });
	});

	it('远程标签目标编码后可还原', () => {
		const value = encodeRemoteTagTarget('origin', 'v1.0.0');
		expect(decodeRemoteTagTarget(value)).toEqual({ remote: 'origin', name: 'v1.0.0' });
	});

	it('非法远程标签目标解码为空串', () => {
		expect(decodeRemoteTagTarget('origin-v1')).toEqual({ remote: '', name: '' });
	});
});
