/**
 * SkillDetailDrawer.test — 技能详情抽屉契约测试
 * 覆盖：详情与 README 渲染 / 翻译按钮生效 / 外链外开 / 长文分段 / 基础字段兜底
 */
import type { ReactNode } from 'react';
import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { SkillDetailDrawer, splitReadmeSegments } from '../../../../../../../../agent-chat/src/components/settings/market/SkillDetailDrawer';
import type { MarketSkillItem } from '../../../../../../../../agent-chat/src/components/settings/SkillMarketView';

/** markdown mock 的组件映射形状 */
type MarkdownMockComponents = {
	a?: (props: { href?: string; children?: ReactNode }) => ReactNode;
};

// info markdown 渲染器在 Jest（CJS）下为 ESM 包，替换为轻量容器并保留链接组件
jest.mock('react-markdown', () => ({
	__esModule: true,
	default: ({
		children,
		components,
	}: {
		children?: ReactNode;
		components?: MarkdownMockComponents;
	}) => {
		const Anchor = components?.a;
		return (
			<div>
				{children}
				{Anchor ? <Anchor href="https://example.com/docs">链接</Anchor> : null}
			</div>
		);
	},
}));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));

/** 翻译请求配置 */
interface TranslateCallConfig {
	data: {
		texts: Array<{ key: string; text: string }>;
		targetLocale: string;
	};
}

// info 接口层 mock：详情接口返回 README，翻译接口返回译文映射
const mockFetch = jest.fn();

// info 按接口 url 缓存稳定 fetch 引用（useRequest 真实实现也保证引用稳定）
const mockFetchers = new Map<string, (config: unknown) => unknown>();

/** 取得指定接口的稳定 fetch */
function mockFetcherFor(url: string) {
	const cached = mockFetchers.get(url);
	if (cached) {
		return cached;
	}
	const fetcher = (config: unknown) => mockFetch(url, config);
	mockFetchers.set(url, fetcher);
	return fetcher;
}

// info 用固定 fetch 替换 useRequest，按 url 路由两类响应
jest.mock('../../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/hooks/useRequest', () => ({
	useRequest: (config: { url: string }) => [
		{ data: undefined, loading: false },
		mockFetcherFor(config.url),
	],
}));

// info 抽屉挂载依赖窗口根容器
const ROOT_ID = 'root';

// info 构造市场技能条目
const ITEM: MarketSkillItem = {
	slug: 'demo',
	name: 'Demo Skill',
	description: '演示技能',
	version: '1.0.0',
	author: 'tester',
	source: 'clawhub',
	installIdentifier: 'demo',
};

/** 详情响应 */
function detailResponse(readme = '# Hello README') {
	return Promise.resolve({
		data: {
			ok: true,
			detail: {
				slug: 'demo',
				name: 'Demo Skill',
				description: '演示技能详情',
				version: '1.0.0',
				author: 'tester',
				source: 'clawhub',
				readme,
				readmeSource: 'remote',
			},
		},
	});
}

/** 构造翻译映射：名称/描述固定译文，README 分段加前缀便于校验拼接 */
function buildTranslations(config: unknown) {
	const texts = (config as TranslateCallConfig | undefined)?.data?.texts ?? [];
	const translations: Record<string, string> = {};
	for (const item of texts) {
		if (item.key === 'detail:name') {
			translations[item.key] = '译名';
		} else if (item.key === 'detail:description') {
			translations[item.key] = '译描述';
		} else {
			translations[item.key] = `译:${item.text}`;
		}
	}
	return translations;
}

/** 构造保留原文的翻译映射（模拟模型按提示不翻译代码/URL） */
function buildIdentityTranslations(config: unknown) {
	const texts = (config as TranslateCallConfig | undefined)?.data?.texts ?? [];
	const translations: Record<string, string> = {};
	for (const item of texts) {
		translations[item.key] = item.text;
	}
	return translations;
}

/** 翻译响应：名称/描述固定译文，README 分段加前缀便于校验拼接 */
function makeTranslateResponse(config: unknown) {
	return Promise.resolve({ data: { ok: true, translations: buildTranslations(config) } });
}

/** 构造 shell mock */
function makeShell(invoke: jest.Mock): NonNullable<Window['yunaShell']> {
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

describe('SkillDetailDrawer', () => {
	beforeAll(() => {
		// info antd 抽屉挂载到 #root，测试环境手动补齐（整个用例集复用，避免卸载时被提前移除）
		const root = document.createElement('div');
		root.id = ROOT_ID;
		document.body.appendChild(root);
	});

	afterAll(() => {
		document.getElementById(ROOT_ID)?.remove();
	});

	beforeEach(() => {
		mockFetch.mockReset();
		mockFetch.mockImplementation((url: string, config: unknown) =>
			url === '/skill-manager/detail' ? detailResponse() : makeTranslateResponse(config),
		);
	});

	it('打开后渲染详情字段与 README', async () => {
		render(
			<I18nProvider>
				<SkillDetailDrawer
					open
					item={ITEM}
					installed={false}
					installing={false}
					onInstall={jest.fn()}
					onClose={jest.fn()}
				/>
			</I18nProvider>,
		);
		expect(await screen.findByText('# Hello README')).toBeInTheDocument();
		expect(screen.getByText('tester')).toBeInTheDocument();
		expect(screen.getByText('1.0.0')).toBeInTheDocument();
	});

	it('点击中文翻译按钮后展示译文', async () => {
		render(
			<I18nProvider>
				<SkillDetailDrawer
					open
					item={ITEM}
					installed={false}
					installing={false}
					onInstall={jest.fn()}
					onClose={jest.fn()}
				/>
			</I18nProvider>,
		);
		await screen.findByText('# Hello README');
		fireEvent.click(screen.getByRole('button', { name: '中文' }));
		await waitFor(() => {
			expect(screen.getByText('译名')).toBeInTheDocument();
		});
		expect(screen.getByText('译描述')).toBeInTheDocument();
		expect(screen.getByText('译:# Hello README')).toBeInTheDocument();
	});

	it('翻译在途显示省略号但不显示未译提示', async () => {
		let resolveTranslate: (() => void) | undefined;
		mockFetch.mockImplementation((url: string, config: unknown) => {
			if (url === '/skill-manager/detail') {
				return detailResponse();
			}
			return new Promise((resolve) => {
				resolveTranslate = () =>
					resolve({ data: { ok: true, translations: buildTranslations(config) } });
			});
		});
		render(
			<I18nProvider>
				<SkillDetailDrawer
					open
					item={ITEM}
					installed={false}
					installing={false}
					onInstall={jest.fn()}
					onClose={jest.fn()}
				/>
			</I18nProvider>,
		);
		await screen.findByText('# Hello README');
		fireEvent.click(screen.getByRole('button', { name: '中文' }));
		await waitFor(() => {
			expect(screen.getByText('翻译中…')).toBeInTheDocument();
		});
		expect(screen.queryByText('部分内容未获取译文，已展示原文')).toBeNull();
		await act(async () => {
			resolveTranslate?.();
			await Promise.resolve();
		});
	});

	it('翻译失败显示未译提示', async () => {
		mockFetch.mockImplementation((url: string) => {
			if (url === '/skill-manager/detail') {
				return detailResponse();
			}
			return Promise.resolve({ data: { ok: false, translations: {} } });
		});
		render(
			<I18nProvider>
				<SkillDetailDrawer
					open
					item={ITEM}
					installed={false}
					installing={false}
					onInstall={jest.fn()}
					onClose={jest.fn()}
				/>
			</I18nProvider>,
		);
		await screen.findByText('# Hello README');
		fireEvent.click(screen.getByRole('button', { name: '中文' }));
		await waitFor(() => {
			expect(screen.getByText('部分内容未获取译文，已展示原文')).toBeInTheDocument();
		});
	});

	it('译文与原文相同（保留段）时不显示未译提示', async () => {
		mockFetch.mockImplementation((url: string, config: unknown) => {
			if (url === '/skill-manager/detail') {
				return detailResponse();
			}
			return Promise.resolve({
				data: { ok: true, translations: buildIdentityTranslations(config) },
			});
		});
		render(
			<I18nProvider>
				<SkillDetailDrawer
					open
					item={ITEM}
					installed={false}
					installing={false}
					onInstall={jest.fn()}
					onClose={jest.fn()}
				/>
			</I18nProvider>,
		);
		await screen.findByText('# Hello README');
		fireEvent.click(screen.getByRole('button', { name: '中文' }));
		await waitFor(() => {
			const translateCalls = mockFetch.mock.calls.filter(
				([url]) => url !== '/skill-manager/detail',
			);
			expect(translateCalls).toHaveLength(1);
		});
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(screen.queryByText('部分内容未获取译文，已展示原文')).toBeNull();
		expect(screen.queryByText('翻译中…')).toBeNull();
	});

	it('README 链接走 openExternalUrl 且阻止窗口内导航', async () => {
		const invoke = jest.fn().mockResolvedValue({ ok: true });
		render(
			<I18nProvider>
				<SkillDetailDrawer
					open
					item={ITEM}
					shell={makeShell(invoke)}
					installed={false}
					installing={false}
					onInstall={jest.fn()}
					onClose={jest.fn()}
				/>
			</I18nProvider>,
		);
		await screen.findByText('# Hello README');
		const link = screen.getByRole('link', { name: '链接' });
		const event = createEvent.click(link);
		fireEvent(link, event);
		expect(event.defaultPrevented).toBe(true);
		expect(invoke).toHaveBeenCalledWith('shell:openExternalUrl', 'https://example.com/docs');
	});

	it('超长 README 分段翻译后完整拼接', async () => {
		const longReadme = Array.from(
			{ length: 120 },
			(_, index) => `line ${index} ${'x'.repeat(40)}`,
		).join('\n');
		const segments = splitReadmeSegments(longReadme);
		expect(segments.length).toBeGreaterThan(1);
		expect(segments.join('')).toBe(longReadme);
		expect(segments.every((segment) => segment.length <= 4000)).toBe(true);
		mockFetch.mockImplementation((url: string, config: unknown) =>
			url === '/skill-manager/detail' ? detailResponse(longReadme) : makeTranslateResponse(config),
		);
		render(
			<I18nProvider>
				<SkillDetailDrawer
					open
					item={ITEM}
					installed={false}
					installing={false}
					onInstall={jest.fn()}
					onClose={jest.fn()}
				/>
			</I18nProvider>,
		);
		await screen.findByText(/line 0 /);
		fireEvent.click(screen.getByRole('button', { name: '中文' }));
		await waitFor(() => {
			// info markdown mock 会在容器末尾追加一个链接节点，比较正文时剔除
			const text = (
				document.querySelector('.ref-market-detail-readme')?.textContent ?? ''
			).replace(/链接$/, '');
			expect(text).toBe(segments.map((segment) => `译:${segment}`).join(''));
		});
		// info 各段拼接后只交给单个 Markdown 容器渲染，不再插入段间分隔线
		expect(document.querySelectorAll('.ref-market-detail-readme')).toHaveLength(1);
		expect(document.querySelector('.ref-market-detail-readme-divider')).toBeNull();
		expect(document.querySelectorAll('.ref-market-detail-readme > div')).toHaveLength(1);
		// info 每次请求的单条文本均不超过后端上限，且全部段落都已提交翻译
		const translateCalls = mockFetch.mock.calls.filter(([url]) => url !== '/skill-manager/detail');
		const requestedTexts = translateCalls.flatMap(([, config]) =>
			(config as TranslateCallConfig).data.texts.map((item) => item.text),
		);
		expect(requestedTexts.every((text) => text.length <= 4000)).toBe(true);
		expect(requestedTexts).toEqual(expect.arrayContaining(segments));
	});

	it('详情接口失败时静默展示基础字段', async () => {
		mockFetch.mockImplementation(() => Promise.reject(new Error('network down')));
		render(
			<I18nProvider>
				<SkillDetailDrawer
					open
					item={ITEM}
					installed
					installing={false}
					onInstall={jest.fn()}
					onClose={jest.fn()}
				/>
			</I18nProvider>,
		);
		expect(await screen.findByText('Demo Skill')).toBeInTheDocument();
		expect(screen.getByText('演示技能')).toBeInTheDocument();
	});
});
