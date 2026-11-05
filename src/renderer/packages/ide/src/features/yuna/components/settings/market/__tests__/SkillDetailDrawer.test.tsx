/**
 * SkillDetailDrawer.test — 技能详情抽屉契约测试
 * 覆盖：详情与 README 渲染 / 翻译按钮生效 / 基础字段兜底
 */
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../i18n';
import { SkillDetailDrawer } from '../SkillDetailDrawer';
import type { MarketSkillItem } from '../../SkillMarketView';

// info markdown 渲染器在 Jest（CJS）下为 ESM 包，替换为纯文本容器保留文案断言
jest.mock('react-markdown', () => ({
	__esModule: true,
	default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));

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
jest.mock('../../../../../../hooks/useRequest', () => ({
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
function detailResponse() {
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
				readme: '# Hello README',
				readmeSource: 'remote',
			},
		},
	});
}

/** 翻译响应 */
function translateResponse() {
	return Promise.resolve({
		data: {
			ok: true,
			translations: {
				'detail:name': '译名',
				'detail:description': '译描述',
				'detail:readme': '译 README',
			},
		},
	});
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
		mockFetch.mockImplementation((url: string) =>
			url === '/skill-manager/detail' ? detailResponse() : translateResponse(),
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
		expect(screen.getByText('译 README')).toBeInTheDocument();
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
