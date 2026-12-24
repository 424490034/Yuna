/**
 * agentChatSegments dynamic-ui 可视化围栏切段测试。
 *
 * 背景：动态可视化组件围栏（```dynamic-ui）此前落入 markdown 段，在分析期
 * 直接渲染 iframe 导致持续闪动。切段后独立成段，由渲染层按上下文分派占位卡或完整组件。
 */
import { segmentAssistantContentUnified } from '../../../../../../agent-chat/src/utils/agentChatSegments';

/** 最小 TFunction 替身（键缺失原样返回，与实现回退一致） */
const t = (key: string, vars?: Record<string, unknown>) => {
	let out = key;
	if (vars) {
		for (const [k, v] of Object.entries(vars)) {
			out = out.replaceAll(`{{${k}}}`, String(v));
		}
	}
	return out;
};

describe('dynamic-ui 围栏切段', () => {
	it('闭合 dynamic-ui 围栏独立成段，且前后文本正确分段', () => {
		const content = [
			'前面说明文本',
			'',
			'```dynamic-ui',
			'<div>chart</div>',
			'```',
			'',
			'收尾总结文本',
		].join('\n');
		const segs = segmentAssistantContentUnified(content, { t });
		const uiSegs = segs.filter((s) => s.type === 'dynamic_ui');
		expect(uiSegs).toHaveLength(1);
		const ui = uiSegs[0];
		// info body 为围栏开闭之间的原文，保留闭合围栏前的换行符
		expect(ui && ui.type === 'dynamic_ui' ? ui.content : '').toBe('<div>chart</div>\n');
		// 前后文本均为 markdown 段且不含围栏残留
		const mdSegs = segs.filter((s) => s.type === 'markdown');
		expect(mdSegs).toHaveLength(2);
		expect(mdSegs.some((s) => s.type === 'markdown' && s.text.includes('前面说明文本'))).toBe(true);
		expect(mdSegs.some((s) => s.type === 'markdown' && s.text.includes('收尾总结文本'))).toBe(true);
	});

	it('普通语言围栏仍按 markdown 段输出（不误伤）', () => {
		const content = '```ts\nconst a = 1;\n```';
		const segs = segmentAssistantContentUnified(content, { t });
		expect(segs.some((s) => s.type === 'dynamic_ui')).toBe(false);
		expect(segs.some((s) => s.type === 'markdown' && s.text.includes('const a = 1;'))).toBe(true);
	});

	it('未闭合 dynamic-ui 围栏走 streaming_code 壳（流式中途不渲染 iframe）', () => {
		const content = '```dynamic-ui\n<div>partial';
		const segs = segmentAssistantContentUnified(content, { t });
		const streaming = segs.find((s) => s.type === 'streaming_code');
		expect(streaming).toBeDefined();
		expect(streaming && streaming.type === 'streaming_code' ? streaming.lang : '').toBe('dynamic-ui');
	});
});
