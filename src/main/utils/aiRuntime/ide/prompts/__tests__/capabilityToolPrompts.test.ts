/**
 * 能力工具提示词资源契约测试：资源可被目录扫描加载且含方法目录与安全边界
 *
 * 覆盖：tool.browser / tool.computer 条目存在与分类、动作枚举齐备、方法目录覆盖、
 * 安全语义（不可信内容 / 后果分级 / fail closed）
 */
import { join } from 'node:path';

import { scanBuiltinPromptCatalogFromDir } from '../builtinPromptCatalog';

/** 仓库内置提示词资源目录 */
const RESOURCES_ROOT = join(__dirname, '../../../../../../../resources/builtin-prompts');

/** 扫描真实资源目录并取指定条目正文 */
function readPromptText(key: string): string {
  const catalog = scanBuiltinPromptCatalogFromDir(RESOURCES_ROOT);
  return catalog.prompts.find((prompt) => prompt.key === key)?.defaultText ?? '';
}

describe('能力工具提示词资源', () => {
	it('两个能力条目均被目录扫描注册为 tool 分类', () => {
		const catalog = scanBuiltinPromptCatalogFromDir(RESOURCES_ROOT);
		for (const key of ['tool.browser', 'tool.computer']) {
			const entry = catalog.prompts.find((prompt) => prompt.key === key);
			expect(entry).toBeDefined();
			expect(entry?.category).toBe('tool');
			expect(entry?.version).toBeGreaterThanOrEqual(1);
		}
	});

	it('浏览器条目含动作枚举与顶层参数', () => {
		const text = readPromptText('tool.browser');
		for (const action of ['open', 'close', 'run', 'call', 'tabs', 'console', 'errors']) {
			expect(text).toContain(action);
		}
		for (const param of [
			'app',
			'viewport',
			'wait_until',
			'dialogs',
			'allowed_domains',
			'init_scripts',
			'downloads',
			'user_agent',
			'ignore_https_errors',
			'allow_file_access',
			'persist',
			'cdp_url',
			'relay',
		]) {
			expect(text).toContain(param);
		}
	});

	it('浏览器条目含标签页方法目录（按类分组）', () => {
		const text = readPromptText('tool.browser');
		for (const method of [
			'observe',
			'ariaSnapshot',
			'click',
			'fill',
			'press',
			'waitForSelector',
			'handleDialog',
			'emulate',
			'clipboardRead',
			'cookies',
			'addInitScript',
			'console',
			'recordStart',
			'vitals',
			'reactEnable',
			'route',
			'harStart',
			'webmcpList',
			'evaluate',
		]) {
			expect(text).toContain(method);
		}
	});

	it('浏览器条目含安全边界（不可信内容 / 真实会话 / fail closed）', () => {
		const text = readPromptText('tool.browser');
		expect(text).toContain('untrusted');
		expect(text).toContain('not user confirmation');
		expect(text).toContain('Fail closed');
		expect(text).toContain('relay');
	});

	it('电脑操作条目含桌面方法目录（根 / 窗口 / 元素三层）', () => {
		const text = readPromptText('tool.computer');
		for (const method of [
			'capabilities',
			'displays',
			'windows',
			'focusedWindow',
			'screenshot',
			'elementAt',
			'focusedElement',
			'clipboard.read',
			'clipboard.write',
			'ax',
			'find',
			'raise',
			'setValue',
			'perform',
			'bounds',
			'attributes',
			'parent',
			'children',
		]) {
			expect(text).toContain(method);
		}
	});

	it('浏览器条目含句柄根方法与元素 / 帧句柄方法集', () => {
		const text = readPromptText('tool.browser');
		for (const root of ['id', 'ref', 'frame']) {
			expect(text).toContain(root);
		}
		for (const method of [
			'boundingBox',
			'isHidden',
			'scrollIntoView',
			'waitForSelector',
			'ariaSnapshot',
		]) {
			expect(text).toContain(method);
		}
	});

	it('浏览器条目含关键方法的参数形状', () => {
		const text = readPromptText('tool.browser');
		expect(text).toContain('observe ({selector?, compact?})');
		expect(text).toContain('fullPage?');
		expect(text).toContain('press (key, {selector?})');
		expect(text).toContain('diffScreenshot (baselinePath');
	});

	it('电脑操作条目含方法参数形状（窗口过滤 / 无障碍树 / 接管）', () => {
		const text = readPromptText('tool.computer');
		expect(text).toContain('{id?, app?, title?, wait?}');
		expect(text).toContain('elementAt');
		expect(text).toContain('takeover?');
		expect(text).toContain('clipboard.read');
		expect(text).toContain('clipboard.write');
	});

	it('电脑操作条目含返回值字段形状', () => {
		const text = readPromptText('tool.computer');
		expect(text).toContain('displayCount');
		expect(text).toContain('capturePermission');
		expect(text).toContain('backgroundWindowInput');
		expect(text).toContain('pixelWidth');
		expect(text).toContain('focused');
	});

	it('电脑操作条目含行为准则与输入投递处置', () => {
		const text = readPromptText('tool.computer');
		expect(text).toContain('Prefer copying over retyping');
		expect(text).toContain('Prefer editing in place');
		expect(text).toContain('takeover');
		expect(text).toContain('accessibility tree');
	});

	it('电脑操作条目含安全边界（不可信内容 / 后果分级 / fail closed）', () => {
		const text = readPromptText('tool.computer');
		expect(text).toContain('untrusted');
		expect(text).toContain('not user confirmation');
		expect(text).toContain('Fail closed');
		expect(text).toContain('user approval');
	});
});
