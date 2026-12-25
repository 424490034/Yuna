/**
 * yunaPopupContainer 弹层宿主测试：
 * 宿主节点挂 #root 内并携带 .yuna-scope 与主题属性，保证作用域化样式窗口内弹窗样式生效。
 */
import {
	getYunaRootPopupContainer,
	resetYunaPopupHostForTests,
	syncYunaPopupHostTheme,
} from '../yunaPopupContainer';

describe('getYunaRootPopupContainer 作用域宿主', () => {
	beforeEach(() => {
		// 每个用例重建窗口根节点并重置模块级同步状态
		document.body.innerHTML = '<div id="root"></div>';
		document.documentElement.removeAttribute('data-color-scheme');
		resetYunaPopupHostForTests();
	});

	// 首次调用在 #root 内创建带作用域类的宿主节点
	it('创建 #root 内的 .yuna-scope 宿主并复用同一节点', () => {
		const host = getYunaRootPopupContainer();
		expect(host.id).toBe('yuna-popup-host');
		expect(host.classList.contains('yuna-scope')).toBe(true);
		expect(host.parentElement).toBe(document.getElementById('root'));
		expect(getYunaRootPopupContainer()).toBe(host);
	});

	// 缺少 #root 时按契约抛错
	it('缺少窗口根容器时抛错', () => {
		document.body.innerHTML = '';
		expect(() => getYunaRootPopupContainer()).toThrow(/缺少窗口根容器/);
	});

	// 未同步时继承宿主根元素明暗方案
	it('创建时继承 documentElement 的明暗方案', () => {
		document.documentElement.setAttribute('data-color-scheme', 'dark');
		const host = getYunaRootPopupContainer();
		expect(host.getAttribute('data-color-scheme')).toBe('dark');
		expect(host.getAttribute('data-ui-style')).toBe('mac-codex');
	});

	// 组件同步的明暗方案优先于宿主根元素属性
	it('组件同步方案优先生效', () => {
		syncYunaPopupHostTheme('light');
		document.documentElement.setAttribute('data-color-scheme', 'dark');
		const host = getYunaRootPopupContainer();
		expect(host.getAttribute('data-color-scheme')).toBe('light');
	});

	// 已存在宿主时同步立即更新属性
	it('同步更新已存在宿主的属性', () => {
		const host = getYunaRootPopupContainer();
		expect(host.getAttribute('data-color-scheme')).toBe('light');
		syncYunaPopupHostTheme('dark');
		expect(host.getAttribute('data-color-scheme')).toBe('dark');
	});
});
