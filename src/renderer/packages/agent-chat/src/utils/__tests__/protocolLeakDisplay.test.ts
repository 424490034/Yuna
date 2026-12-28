/** 历史消息展示协议泄漏清理测试。 */
import { stripProtocolLeaksForDisplay } from '../protocolLeakDisplay';

describe('stripProtocolLeaksForDisplay', () => {
	it('剥离完整 DSML 调用块与句首控制标记，保留正常正文', () => {
		const input =
			'<\uFF5Cbegin_of_sentence\uFF5C>思考结论\n<\uFF5CDSML\uFF5Ccalls> <\uFF5CDSML\uFF5Cinvoke name="bash"> <\uFF5CDSML\uFF5Cparameter name="command">pwd</\uFF5CDSML\uFF5Cparameter> </\uFF5CDSML\uFF5Cinvoke> </\uFF5CDSML\uFF5Ccalls>\n完成';
		expect(stripProtocolLeaksForDisplay(input)).toBe('思考结论\n\n完成');
	});

	it('兼容空格与半角竖线写法', () => {
		const input = 'a< | DSML | calls>< | DSML | invoke name="x"></ | DSML | invoke></ | DSML | calls>b';
		expect(stripProtocolLeaksForDisplay(input)).toBe('ab');
	});

	it('未闭合的 DSML 块从起始标签起丢弃', () => {
		expect(stripProtocolLeaksForDisplay('前文<\uFF5CDSML\uFF5Ccalls><\uFF5CDSML\uFF5Cinvoke name="bash">tail')).toBe('前文');
	});

	it('普通正文与 HTML 标签保持不变', () => {
		expect(stripProtocolLeaksForDisplay('a < b && <div>ok</div>')).toBe('a < b && <div>ok</div>');
	});
});
