/**
 * dynamic-ui 围栏工具纯函数测试：围栏语言判定、srcDoc 组装（CSP/主题引导/nonce）、
 * 高度夹取与消息校验。
 */
import {
	buildStreamingSrcDoc,
	buildWidgetSrcDoc,
	clampWidgetHeight,
	clampWidgetPrompt,
	isDynamicUiFenceLanguage,
	isWidgetContentMessage,
	isWidgetResizeMessage,
	isWidgetSendPromptMessage,
	readHostPalette,
	stripDynamicUiFences,
	stripStreamingWidgetScripts,
	WIDGET_HEIGHT_MAX,
	WIDGET_HEIGHT_MIN,
	WIDGET_PROMPT_MAX_CHARS,
} from '../widgetBlockUtils';

/** 判定：命中 language-dynamic-ui */
it('isDynamicUiFenceLanguage 命中 dynamic-ui 语言标识', () => {
	expect(isDynamicUiFenceLanguage('language-dynamic-ui')).toBe(true);
	expect(isDynamicUiFenceLanguage('other language-dynamic-ui')).toBe(true);
});

/** 判定：非 dynamic-ui 语言与非法入参不命中 */
it('isDynamicUiFenceLanguage 不命中其他语言与非法入参', () => {
	expect(isDynamicUiFenceLanguage('language-mindmap')).toBe(false);
	expect(isDynamicUiFenceLanguage('language-dynamic-ui-extra')).toBe(false);
	expect(isDynamicUiFenceLanguage(undefined)).toBe(false);
	expect(isDynamicUiFenceLanguage(42)).toBe(false);
});

/** srcDoc：包含 CSP（白名单 CDN）与主题引导 */
it('buildWidgetSrcDoc 注入 CSP、初始主题与引导脚本', () => {
	const nonce = 'test-nonce';
	const doc = buildWidgetSrcDoc({ html: '<div data-dynamic-ui-widget>x</div>', theme: 'dark', nonce });
	// info CSP 元素置顶且含白名单脚本源
	expect(doc).toContain('http-equiv="Content-Security-Policy"');
	expect(doc).toContain('https://cdn.jsdelivr.net');
	// info 主题经全局变量传给引导脚本，data-widget-theme 由脚本设置
	expect(doc).toContain('window.__DYNAMIC_UI_THEME__="dark"');
	expect(doc).toContain(`var NONCE="${nonce}"`);
	// info widget 原文保留
	expect(doc).toContain('<div data-dynamic-ui-widget>x</div>');
});

/** srcDoc：主题仅允许 light/dark 两种形态 */
it('buildWidgetSrcDoc 保留 light 主题', () => {
	const doc = buildWidgetSrcDoc({ html: '<p>x</p>', theme: 'light', nonce: 'n' });
	expect(doc).toContain('window.__DYNAMIC_UI_THEME__="light"');
});

/** 高度夹取：限制在 [min, max] 并取整 */
it('clampWidgetHeight 夹取到上下限', () => {
	expect(clampWidgetHeight(50)).toBe(WIDGET_HEIGHT_MIN);
	expect(clampWidgetHeight(WIDGET_HEIGHT_MAX + 999)).toBe(WIDGET_HEIGHT_MAX);
	expect(clampWidgetHeight(300.6)).toBe(301);
});

/** 消息校验：来源、nonce、类型与数值合法性 */
it('isWidgetResizeMessage 校验来源 nonce 与数值', () => {
	const good = { source: 'dynamic-ui-widget', nonce: 'n1', type: 'resize', height: 300 };
	expect(isWidgetResizeMessage(good, 'n1')).toBe(true);
	// info nonce 不匹配拒绝（防跨组件串扰）
	expect(isWidgetResizeMessage(good, 'n2')).toBe(false);
	expect(
		isWidgetResizeMessage({ ...good, source: 'other' }, 'n1')
	).toBe(false);
	expect(isWidgetResizeMessage({ ...good, height: Number.NaN }, 'n1')).toBe(false);
	expect(isWidgetResizeMessage(null, 'n1')).toBe(false);
	expect(isWidgetResizeMessage('resize', 'n1')).toBe(false);
});

/** srcDoc：携带 IDE 色板时经全局变量传给引导脚本 */
it('buildWidgetSrcDoc 支持宿主色板注入', () => {
	const doc = buildWidgetSrcDoc({
		html: '<div>x</div>',
		theme: 'dark',
		nonce: 'n9',
		palette: { surface: '#1A1513', brand: '#FF9D5C' },
	});
	expect(doc).toContain('window.__DYNAMIC_UI_PALETTE__={"surface":"#1A1513","brand":"#FF9D5C"}');
});

/** srcDoc：无色板时全局变量为 null（引导脚本跳过覆盖） */
it('buildWidgetSrcDoc 无色板时传 null', () => {
	const doc = buildWidgetSrcDoc({ html: '<div>x</div>', theme: 'light', nonce: 'n9' });
	expect(doc).toContain('window.__DYNAMIC_UI_PALETTE__=null');
});

/** 色板读取：jsdom 无 --void-* 变量时返回空对象（空安全） */
it('readHostPalette 无宿主变量时返回空对象', () => {
	expect(readHostPalette()).toEqual({});
});

/** 思考流防护：已闭合与未闭合的 dynamic-ui 围栏均被剥离为占位 */
it('stripDynamicUiFences 剥离闭合与未闭合围栏', () => {
	const closed = '思路A```dynamic-ui\n<style>x</style>```\n结论';
	expect(stripDynamicUiFences(closed)).not.toContain('<style>');
	expect(stripDynamicUiFences(closed)).toContain('思路A');
	expect(stripDynamicUiFences(closed)).toContain('可视化组件已在正文输出');
	// info 未闭合（流式期间）：起始标记起全部截断
	const open = '思路B```dynamic-ui\n<style>y';
	expect(stripDynamicUiFences(open)).not.toContain('<style>');
	// info 其他语言围栏不受影响
	const other = '```js\nconst a = 1;\n```';
	expect(stripDynamicUiFences(other)).toBe(other);
});

/** 追问消息校验：来源、nonce、类型与文本非空 */
it('isWidgetSendPromptMessage 校验来源 nonce 与追问文本', () => {
	const good = { source: 'dynamic-ui-widget', nonce: 'n1', type: 'sendPrompt', prompt: '解释一下' };
	expect(isWidgetSendPromptMessage(good, 'n1')).toBe(true);
	// info nonce 不匹配拒绝（防跨组件串扰）
	expect(isWidgetSendPromptMessage(good, 'n2')).toBe(false);
	expect(isWidgetSendPromptMessage({ ...good, source: 'other' }, 'n1')).toBe(false);
	expect(isWidgetSendPromptMessage({ ...good, type: 'resize' }, 'n1')).toBe(false);
	// info 空白追问拒绝
	expect(isWidgetSendPromptMessage({ ...good, prompt: '   ' }, 'n1')).toBe(false);
	expect(isWidgetSendPromptMessage({ ...good, prompt: 42 }, 'n1')).toBe(false);
	expect(isWidgetSendPromptMessage(null, 'n1')).toBe(false);
});

/** 流式内容推送消息校验：来源、nonce、类型与 html 字段 */
it('isWidgetContentMessage 校验来源 nonce 与 html 字段', () => {
	const good = { source: 'dynamic-ui-host', nonce: 'n1', type: 'content', html: '<style>a{}</style>' };
	expect(isWidgetContentMessage(good, 'n1')).toBe(true);
	expect(isWidgetContentMessage(good, 'n2')).toBe(false);
	expect(isWidgetContentMessage({ ...good, type: 'theme' }, 'n1')).toBe(false);
	expect(isWidgetContentMessage({ ...good, html: 7 }, 'n1')).toBe(false);
	expect(isWidgetContentMessage(undefined, 'n1')).toBe(false);
});

/** 追问文本收敛：trim + 上限截断 */
it('clampWidgetPrompt 收敛追问文本', () => {
	expect(clampWidgetPrompt('  你好  ')).toBe('你好');
	expect(clampWidgetPrompt('x'.repeat(WIDGET_PROMPT_MAX_CHARS + 10)).length).toBe(WIDGET_PROMPT_MAX_CHARS);
});

/** 脚本剥离：完整脚本段移除、未闭合起始截断、非脚本内容保留 */
it('stripStreamingWidgetScripts 剥离完整与未闭合脚本段', () => {
	const complete = '<style>a{}</style><div>x</div><script>alert(1)</script>';
	expect(stripStreamingWidgetScripts(complete)).toBe('<style>a{}</style><div>x</div>');
	// info 未闭合 script 起始：截断到末尾防半截脚本文本渗入渲染
	const dangling = '<div>x</div><script>var a =';
	expect(stripStreamingWidgetScripts(dangling)).toBe('<div>x</div>');
	// info 多段脚本均剥离
	const multi = '<script>a()</script><div>y</script2><script>b()</script>';
	expect(stripStreamingWidgetScripts(multi)).toBe('<div>y</script2>');
});

/** 流式 srcDoc：含根容器、主题引导与 CSP，且不包含 widget 原文（内容走消息通道） */
it('buildStreamingSrcDoc 组装流式渐进渲染沙箱', () => {
	const doc = buildStreamingSrcDoc({ theme: 'dark', nonce: 'sn1' });
	expect(doc).toContain('id="widget-stream-root"');
	expect(doc).toContain('window.__DYNAMIC_UI_THEME__="dark"');
	expect(doc).toContain('var NONCE="sn1"');
	expect(doc).toContain('http-equiv="Content-Security-Policy"');
	// info content 消息监听存在（渐进渲染入口）
	expect(doc).toContain("d.type!=='content'");
});

/** 完整 srcDoc：引导脚本注入 sendPrompt 追问通道 */
it('buildWidgetSrcDoc 引导脚本包含 sendPrompt shim', () => {
	const doc = buildWidgetSrcDoc({ html: '<div>x</div>', theme: 'light', nonce: 'n1' });
	expect(doc).toContain('window.sendPrompt=function');
	expect(doc).toContain("type:'sendPrompt'");
});
