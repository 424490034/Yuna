/**
 * dynamic-ui 沙箱高度测量回归：视口锁定布局必须退回内容驱动高度。
 */
import {
	buildStreamingSrcDoc,
	buildWidgetExternalHtml,
	buildWidgetSrcDoc,
} from '../widgetBlockUtils';

/** 构造一份合法入参 */
function buildArgs(): { html: string; theme: 'dark'; nonce: string } {
	return {
		html: '<div data-dynamic-ui-widget><div style="min-height:100vh">mindmap</div></div>',
		theme: 'dark',
		nonce: 'w-test',
	};
}

describe('dynamic-ui iframe 高度测量', () => {
	test('完整沙箱注入内容高度测量态样式', () => {
		const srcDoc = buildWidgetSrcDoc(buildArgs());
		expect(srcDoc).toContain('html.__dui-measure');
		expect(srcDoc).toContain('height:auto!important');
		expect(srcDoc).toContain('[data-dynamic-ui-widget]');
	});

	test('完整沙箱脚本识别视口锁定并改用解除约束后的内容高度', () => {
		const srcDoc = buildWidgetSrcDoc(buildArgs());
		expect(srcDoc).toContain('viewportBound');
		expect(srcDoc).toContain("root.classList.add('__dui-measure')");
		expect(srcDoc).toContain("root.classList.remove('__dui-measure')");
		expect(srcDoc).toContain('document.fonts');
		expect(srcDoc).toContain('MutationObserver');
	});

	test('流式沙箱共用同一测量口径', () => {
		const srcDoc = buildStreamingSrcDoc({ theme: 'light', nonce: 'w-stream' });
		expect(srcDoc).toContain('html.__dui-measure');
		expect(srcDoc).toContain('viewportBound');
		expect(srcDoc).toContain("root.classList.add('__dui-measure')");
	});

	test('外部查看文档不注入测量态样式', () => {
		const external = buildWidgetExternalHtml({ html: buildArgs().html, theme: 'dark' });
		expect(external).not.toContain('__dui-measure');
	});
});
