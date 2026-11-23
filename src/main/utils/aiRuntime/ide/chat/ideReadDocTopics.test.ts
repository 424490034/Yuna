/**
 * read 按需文档主题：来源选择器与内部 URL 长尾语法只在 help://read/* 暴露，
 * 系统段仅保留入口；无读工具时内联必要说明。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { getIdeToolCatalogEntry } from '../../../ai/tools/ide/proxy/ideToolCatalog';
import { scanBuiltinPromptCatalogFromDir } from '../prompts/builtinPromptCatalog';
import {
	buildReadDocTopics,
	buildReadSourcesDoc,
	formatReadDocTopicsInline,
} from './ideReadDocTopics';
import { renderXdevStateDocsTopic, type XdevState } from './ideXdevCore';
import { toXdevToolInstance } from './ideXdevMountPlanCore';
import { IdeUrlRouter } from './ideUrlRouterCore';
import type { ProtocolHandler, SchemeHost } from './ideUrlRouterTypes';
import { buildSchemeHost, renderSchemeDocsSection } from './ideUrlPromptDocs';

/** 定位仓库内置提示词根目录 */
function repoPromptsRoot(): string {
	let dir = __dirname;
	for (let i = 0; i < 8; i += 1) {
		const candidate = path.join(dir, 'resources', 'builtin-prompts');
		if (fs.existsSync(candidate)) return candidate;
		dir = path.dirname(dir);
	}
	throw new Error('builtin-prompts 资源根未定位');
}

/** 最小协议 handler（只提供 promptDoc/promptReference） */
function fakeHandler(scheme: string, reference: string): ProtocolHandler {
	return {
		scheme,
		spec: { backing: 'virtual', selectors: 'none', immutable: true },
		async resolve(url) {
			return { url: url.href, content: '', contentType: 'text/plain' };
		},
		promptDoc: () => `${scheme}:// — 用法入口。`,
		promptReference: () => reference,
	};
}

/** 会话事实快照（只关心读工具位） */
function hostWithRead(readTool: boolean): SchemeHost {
	return {
		skillUriAccess: false,
		ruleCount: 0,
		securityEnabled: false,
		settingsApproval: false,
		readTool,
	};
}

describe('read 按需文档主题', () => {
	beforeAll(() => {
		scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
	});

	afterEach(() => {
		IdeUrlRouter.resetForTests();
	});

	it('read 工具描述只保留入口，长尾语法指向按需文档', () => {
		const description = getIdeToolCatalogEntry('read').description;
		expect(description).toContain('help://read/sources');
		expect(description).not.toContain('SQLite: file.db tables');
		expect(description).not.toContain('archive.ext:member');
	});

	it('sources 文档来自内置目录并覆盖长尾来源与 write 目标', () => {
		const sources = buildReadSourcesDoc();
		expect(sources).toContain('SQLite');
		expect(sources).toContain('archive.ext:member');
		expect(sources).toContain('Merge conflicts');
		// info 长尾文档自身不再反向指向按需入口
		expect(sources).not.toContain('help://read/sources');
	});

	it('urls 主题按注册顺序聚合 scheme 长尾语法', () => {
		IdeUrlRouter.resetForTests();
		const router = IdeUrlRouter.instance();
		router.register(fakeHandler('proc', 'proc://<id>/streams 列出管道流。'));
		router.register(fakeHandler('ssh', 'ssh://host/<path> 需要百分号编码。'));
		const topics = buildReadDocTopics();
		expect(topics.urls).toContain('- proc://<id>/streams');
		expect(topics.urls).toContain('- ssh://host/<path>');
	});

	it('按需主题经 xd://read/<topic> 可读', () => {
		const readTool = toXdevToolInstance(
			{
				name: 'read',
				summary: 'read',
				dynamic: false,
				tool: {
					description: 'read',
					execute: async () => ({ text: 'ok' }),
					docTopics: { sources: '来源选择器正文', urls: '- proc://<id>/streams 管道流' },
				},
			},
			undefined,
			() => 'read',
		);
		const state: XdevState = {
			tools: new Map([['read', readTool]]),
			mountedNames: new Set(['read']),
			builtInNames: new Set(['read']),
			isActive: () => true,
		};
		expect(renderXdevStateDocsTopic(state, 'read', 'sources')).toContain('来源选择器正文');
		expect(renderXdevStateDocsTopic(state, 'read', 'urls')).toContain('proc://<id>/streams');
	});

	it('有读工具时系统段指向 help://read/urls，无读工具时内联长尾语法', () => {
		IdeUrlRouter.resetForTests();
		IdeUrlRouter.instance().register(fakeHandler('proc', 'proc://<id>/streams 列出管道流。'));
		const withRead = renderSchemeDocsSection(hostWithRead(true), ['proc:// — 入口。']);
		expect(withRead).toContain('help://read/urls');
		expect(withRead).not.toContain('proc://<id>/streams');
		const withoutRead = renderSchemeDocsSection(hostWithRead(false), ['proc:// — 入口。']);
		expect(withoutRead).toContain('proc://<id>/streams');
		expect(withoutRead).not.toContain('help://read/urls');
	});

	it('会话事实接通 readTool 位', () => {
		expect(buildSchemeHost({ hasReadTool: true }).readTool).toBe(true);
		expect(buildSchemeHost({ hasReadTool: false }).readTool).toBe(false);
	});

	it('按需文档不可达时内联文案同时包含来源与 URL 长尾语法', () => {
		IdeUrlRouter.resetForTests();
		IdeUrlRouter.instance().register(fakeHandler('ssh', 'ssh://host/<path> 需要百分号编码。'));
		const inline = formatReadDocTopicsInline();
		expect(inline).toContain('SQLite');
		expect(inline).toContain('ssh://host/<path>');
	});
});
