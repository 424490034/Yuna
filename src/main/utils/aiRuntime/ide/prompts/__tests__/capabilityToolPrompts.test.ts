/**
 * 能力工具提示词资源契约测试：资源可被目录扫描加载且含方法目录与安全边界
 *
 * 覆盖：tool.browser 条目存在与分类、动作枚举齐备、方法目录覆盖，旧电脑条目已下线、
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
	it('浏览器能力条目被目录扫描注册为 tool 分类且旧电脑条目已下线', () => {
		const catalog = scanBuiltinPromptCatalogFromDir(RESOURCES_ROOT);
		const entry = catalog.prompts.find((prompt) => prompt.key === 'tool.browser');
		expect(entry).toBeDefined();
		expect(entry?.category).toBe('tool');
		expect(entry?.version).toBeGreaterThanOrEqual(1);
		expect(catalog.prompts.find((prompt) => prompt.key === 'tool.computer')).toBeUndefined();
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
			'insecure',
			'persist',
			'argv',
			'target',
			'relay',
		]) {
			expect(text).toContain(param);
		}
  });

  it('浏览器条目声明网页任务最高优先与插件浏览器替代禁令', () => {
    const text = readPromptText('tool.browser');
    expect(text).toContain('Highest priority for every web task');
    expect(text).toContain('HIGHEST-PRIORITY');
    expect(text).toContain('NEVER call an MCP or plugin browser tool');
    expect(text).toContain('operation already in progress');
    expect(text).toContain('lower priority for web pages');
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

	it('浏览器条目含节奏控制与风控停止提示（不催促、不绕过）', () => {
		const text = readPromptText('tool.browser');
		expect(text).toContain('Pacing and risk control');
		expect(text).toContain('One step at a time');
		expect(text).toContain('429');
		expect(text).toContain('stop immediately');
		expect(text).toContain('No tight loops over pages');
	});

	it('浏览器条目含关键方法的参数形状', () => {
		const text = readPromptText('tool.browser');
		expect(text).toContain('observe ({selector?, compact?})');
		expect(text).toContain('fullPage?');
		expect(text).toContain('press (key, {selector?})');
		expect(text).toContain('diffScreenshot (baselinePath');
	});

});
