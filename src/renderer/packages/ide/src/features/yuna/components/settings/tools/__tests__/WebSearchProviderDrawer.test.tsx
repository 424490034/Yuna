/**
 * WebSearchProviderDrawer.test — 网页搜索源富配置抽屉契约测试
 * 覆盖：分组渲染 / 外链 / 字段显示条件 / 测试连接状态 / 默认源保存
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type {
  WebSearchStoreConfig,
  WebSearchTestProviderInput,
  WebSearchTestProviderResult,
} from '../../../../../../../../agent-chat/src/apis/builtinTools';
import {
  WebSearchProviderDrawer,
  type WebSearchProviderDrawerProps,
} from '../../../../../../../../agent-chat/src/components/settings/tools/WebSearchProviderDrawer';

// info MessageChannel polyfill（jsdom 未提供，antd 调度依赖）
if (typeof globalThis.MessageChannel === 'undefined') {
  globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

// info 放宽单测超时（与 nodeServer 并行定向运行时避免资源竞争超时）
jest.setTimeout(120000);

// info 抽屉测试配置（jina 已配置、tavily 已配置、其余预设缺失）
const BASE_CONFIG: WebSearchStoreConfig = {
  enabled: true,
  defaultSearchProvider: 'jina',
  defaultFetchProvider: 'jina-reader',
  providers: [
    { id: 'jina', name: 'Jina AI', type: 'search', apiKey: 'jina-key', baseUrl: 'https://s.jina.ai', enabled: true },
    { id: 'tavily', name: 'Tavily', type: 'search', apiKey: 'tvly-key', baseUrl: 'https://api.tavily.com', enabled: false },
  ],
};

// info 渲染辅助
function renderDrawer(overrides: Partial<WebSearchProviderDrawerProps> = {}) {
  const onSubmit = jest.fn();
  const onClose = jest.fn();
  const testProvider = jest.fn(
    async (_input: WebSearchTestProviderInput): Promise<WebSearchTestProviderResult> => ({
      ok: true,
      latencyMs: 12,
    }),
  );
  render(
    <I18nProvider>
      <WebSearchProviderDrawer
        open
        title="网页搜索源"
        config={BASE_CONFIG}
        saving={false}
        containerEl={null}
        onSubmit={onSubmit}
        onClose={onClose}
        testProvider={testProvider}
        {...overrides}
      />
    </I18nProvider>,
  );
  return { onSubmit, onClose, testProvider };
}

describe('WebSearchProviderDrawer 网页搜索源抽屉', () => {
  // info 分组与免费链说明完整渲染
  it('按中文/国际/自建分组渲染并展示免费链', () => {
    renderDrawer();
    expect(screen.getByText('中文源')).toBeInTheDocument();
    expect(screen.getByText('国际源')).toBeInTheDocument();
    expect(screen.getByText('自建源')).toBeInTheDocument();
    expect(screen.getByText('智谱 AI')).toBeInTheDocument();
    expect(screen.getByText('SearXNG')).toBeInTheDocument();
    expect(screen.getByText('Ollama')).toBeInTheDocument();
    expect(
      screen.getByText('DuckDuckGo → Bing → Startpage → Mojeek → Ecosia'),
    ).toBeInTheDocument();
  });

  // info 获取 Key 外链指向官方文档且安全打开
  it('获取 Key 外链使用官方文档并新窗口打开', () => {
    renderDrawer();
    const link = document.querySelector<HTMLAnchorElement>('a[href="https://app.tavily.com/home"]');
    expect(link).not.toBeNull();
    expect(link?.target).toBe('_blank');
    expect(link?.rel).toBe('noreferrer');
  });

  // info Key 与 Base URL 输入按预设条件显示
  it('需要 Key 的源显示 Key，自建源显示 Base URL', () => {
    renderDrawer();
    expect(screen.getByLabelText('Tavily')).toBeInTheDocument();
    expect(screen.queryByLabelText('Tavily Base URL')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('SearXNG')).not.toBeInTheDocument();
    expect(screen.getByLabelText('SearXNG Base URL')).toBeInTheDocument();
    expect(screen.getByLabelText('Ollama Base URL')).toBeInTheDocument();
  });

  // info Keenable 无 Key 时状态为免费，且保留可选 Key 输入
  it('Keenable 无 Key 时展示免费徽标与可选 Key 输入', () => {
    renderDrawer();
    const card = screen.getByText('Keenable').closest('section') as HTMLElement;
    expect(within(card).getByText('免费')).toBeInTheDocument();
    expect(within(card).getByLabelText('Keenable')).toBeInTheDocument();
  });

  // info Keenable 配置 Key 后状态切换为已配置
  it('Keenable 配置 Key 后展示已配置徽标', () => {
    const config: WebSearchStoreConfig = {
      ...BASE_CONFIG,
      providers: [
        ...BASE_CONFIG.providers,
        { id: 'keenable', name: 'Keenable', type: 'search', apiKey: 'keen-key', baseUrl: 'https://api.keenable.ai', enabled: true },
      ],
    };
    renderDrawer({ config });
    const card = screen.getByText('Keenable').closest('section') as HTMLElement;
    expect(within(card).getByText('已配置')).toBeInTheDocument();
  });

  // info 测试按钮 loading 态后展示耗时与样例
  it('测试成功后展示耗时与首条样例', async () => {
    let resolveTest: ((result: WebSearchTestProviderResult) => void) | undefined;
    const testProvider = jest.fn(
      () =>
        new Promise<WebSearchTestProviderResult>((resolve) => {
          resolveTest = resolve;
        }),
    );
    renderDrawer({ testProvider });

    fireEvent.click(screen.getByRole('button', { name: 'test Tavily' }));
    expect(await screen.findByText('测试中…')).toBeInTheDocument();
    expect(testProvider).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: 'tavily', apiKey: 'tvly-key' }),
    );

    await act(async () => {
      resolveTest?.({ ok: true, latencyMs: 123, sample: { title: '样例标题', url: 'https://s.example.com' } });
    });

    expect(await screen.findByText('✓ 123ms')).toBeInTheDocument();
    const sample = screen.getByRole('link', { name: '样例标题' });
    expect(sample).toHaveAttribute('href', 'https://s.example.com');
  });

  // info 测试失败展示后端错误
  it('测试失败展示后端错误信息', async () => {
    const testProvider = jest.fn(async () => ({ ok: false, latencyMs: 5, error: '需要 API Key' }));
    renderDrawer({ testProvider });

    fireEvent.click(screen.getByRole('button', { name: 'test Tavily' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('需要 API Key');
  });

  // info 默认源选择自动时以空串保存，同时保留 provider 配置
  it('默认源选择自动后提交空串并保留 provider 配置', async () => {
    const { onSubmit } = renderDrawer();

    fireEvent.mouseDown(screen.getByRole('combobox'));
    const autoOption = await screen.findByTitle('自动（已配置优先，免费源兜底）');
    fireEvent.click(autoOption);
    fireEvent.click(screen.getByRole('button', { name: /保 ?存/ }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultSearchProvider: '',
        'provider.tavily.apiKey': 'tvly-key',
        'provider.searxng.baseUrl': 'http://localhost:8080',
      }),
    );
  });
});
