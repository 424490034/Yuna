/**
 * SettingsPhase7SpotlightCard.test — 七期 Spotlight 查询卡契约测试。
 *
 * 覆盖：禁用提示、查询负载、结果条目、空态、加载态与 RPC 错误告警。
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  type Phase7CapabilitySettings,
} from '../../../../../../../../agent-chat/src/vendor/shared/ide/capabilityPhase7Settings';
import type { UsePhase7RuntimeState } from '../../../../../../../../agent-chat/src/hooks/usePhase7Runtime';
import { I18nProvider, useI18n } from '../../../../../../../../agent-chat/src/i18n';

/** Hook 替身 */
const mockUsePhase7Runtime = jest.fn();

jest.mock('../../../../../../../../agent-chat/src/hooks/usePhase7Runtime', () => ({
  usePhase7Runtime: (options: unknown) => mockUsePhase7Runtime(options),
}));

import { SettingsPhase7SpotlightCard } from '../../../../../../../../agent-chat/src/components/settings/phase7/SettingsPhase7SpotlightCard';

/** 策略状态测试数据 */
interface SpotlightStatusFixture {
  /** 是否启用 */
  enabled: boolean;
  /** 是否仅本地执行 */
  localOnly: boolean;
  /** 候选上限 */
  maxCandidates: number;
  /** 返回上限 */
  maxTopN: number;
}

/** 候选测试数据 */
interface SpotlightItemFixture {
  /** 原始候选 */
  candidate: {
    /** 稳定标识 */
    id?: string;
    /** 路径 */
    path: string;
    /** 展示名称 */
    name?: string;
  };
  /** 评分明细 */
  score: {
    /** 总分 */
    total: number;
    /** 命中类型 */
    matchKind: string;
  };
  /** 源码片段 */
  passage?: {
    /** 起始行 */
    startLine: number;
    /** 结束行 */
    endLine: number;
    /** 片段文本 */
    text: string;
    /** 命中行号 */
    hitLines: number[];
    /** 是否裁剪 */
    clipped: boolean;
  };
}

/** 查询结果测试数据 */
interface SpotlightQueryFixture {
  /** 是否启用 */
  enabled: boolean;
  /** 是否仅本地执行 */
  localOnly: boolean;
  /** 结果原因 */
  reason: string;
  /** 查询意图 */
  intent?: {
    /** 意图标签 */
    label: string;
    /** 归一化词项 */
    tokens: string[];
    /** 是否多词 */
    multiWord: boolean;
  };
  /** 是否发生截断 */
  truncated: boolean;
  /** 扫描条目数 */
  scanned: number;
  /** 候选数 */
  considered: number;
  /** 命中数 */
  matched: number;
  /** 排序条目 */
  items: SpotlightItemFixture[];
}

/** 运行时数据测试联合类型 */
type RuntimeDataFixture = SpotlightStatusFixture | SpotlightQueryFixture;

/** 构造策略状态 */
function createStatus(
  overrides: Partial<SpotlightStatusFixture> = {},
): SpotlightStatusFixture {
  return {
    enabled: true,
    localOnly: true,
    maxCandidates: 5000,
    maxTopN: 20,
    ...overrides,
  };
}

/** 构造查询结果 */
function createQueryResult(
  overrides: Partial<SpotlightQueryFixture> = {},
): SpotlightQueryFixture {
  return {
    enabled: true,
    localOnly: true,
    reason: 'ok',
    intent: { label: 'filename', tokens: ['index'], multiWord: false },
    truncated: false,
    scanned: 12,
    considered: 12,
    matched: 1,
    items: [
      {
        candidate: { id: 'src/index.ts', path: 'src/index.ts', name: 'index.ts' },
        score: { total: 12.5, matchKind: 'exact' },
        passage: {
          startLine: 1,
          endLine: 3,
          text: 'export const index = 1;\nconst next = 2;\n',
          hitLines: [1],
          clipped: false,
        },
      },
    ],
    ...overrides,
  };
}

/** 构造 Hook 返回值 */
function createState(
  overrides: Partial<UsePhase7RuntimeState<RuntimeDataFixture>> = {},
): UsePhase7RuntimeState<RuntimeDataFixture> {
  /** 默认策略状态数据 */
  const data = createStatus();
  return {
    result: { ok: true, data },
    data,
    error: null,
    loading: false,
    refresh: jest.fn(async () => ({ ok: true as const, data })),
    run: jest.fn(async () => ({ ok: true as const, data })),
    ...overrides,
  };
}

/** 构造七期设置 */
function createSettings(enabled: boolean): Phase7CapabilitySettings {
  return {
    ...DEFAULT_PHASE7_CAPABILITY_SETTINGS,
    spotlight: { enabled },
  };
}

/** 切换英文语言 */
function SwitchToEnglish() {
  const { setLocale } = useI18n();
  React.useEffect(() => {
    setLocale('en');
  }, [setLocale]);
  return null;
}

/** 渲染卡片并注入 Hook 状态 */
function renderCard(
  state: UsePhase7RuntimeState<RuntimeDataFixture>,
  enabled = true,
  english = false,
) {
  mockUsePhase7Runtime.mockReturnValue(state);
  return render(
    <I18nProvider>
      {english ? <SwitchToEnglish /> : null}
      <SettingsPhase7SpotlightCard settings={createSettings(enabled)} />
    </I18nProvider>,
  );
}

/** 填入根目录与查询词 */
function fillQueryFields() {
  fireEvent.change(screen.getByRole('textbox', { name: '工作区根目录' }), {
    target: { value: 'D:/workspace' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: '查询词' }), {
    target: { value: 'index' },
  });
}

beforeEach(() => {
  mockUsePhase7Runtime.mockReset();
});

describe('SettingsPhase7SpotlightCard', () => {
  it('按 spotlight/status/auto 调用 Hook，未启用时展示提示并禁用查询', () => {
    renderCard(createState(), false);
    expect(mockUsePhase7Runtime).toHaveBeenCalledWith({
      domain: 'spotlight',
      action: 'status',
      auto: true,
    });
    expect(screen.getByText('Spotlight 搜索')).toBeInTheDocument();
    expect(screen.getByText('Spotlight 未启用，请先在设置中开启。')).toBeInTheDocument();
    fillQueryFields();
    expect(screen.getByRole('button', { name: '查询' })).toBeDisabled();
  });

  it('启用后查询携带根目录、查询词与 policy enabled', async () => {
    /** 查询结果 */
    const queryResult = createQueryResult();
    /** 查询动作 */
    const run = jest.fn(async () => ({ ok: true as const, data: queryResult }));
    renderCard(createState({ run }));

    fillQueryFields();
    fireEvent.click(screen.getByRole('button', { name: '查询' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('query', {
        root: 'D:/workspace',
        query: 'index',
        policy: { enabled: true },
      }),
    );
  });

  it('渲染查询结果条目的路径、名称、总分与命中类型', async () => {
    /** 查询结果 */
    const queryResult = createQueryResult();
    /** 查询动作 */
    const run = jest.fn(async () => ({ ok: true as const, data: queryResult }));
    renderCard(createState({ run }));

    fillQueryFields();
    fireEvent.click(screen.getByRole('button', { name: '查询' }));

    expect(await screen.findByText('src/index.ts')).toBeInTheDocument();
    expect(screen.getByText('index.ts · 12.5 · exact')).toBeInTheDocument();
    expect(screen.getByText(/扫描 12/)).toHaveTextContent('命中 1');
    expect(screen.getByText('意图：文件名 · 词项 1')).toBeInTheDocument();
    expect(screen.getByText('第 1-3 行 · 命中 1 行')).toBeInTheDocument();
    expect(screen.getByText(/export const index = 1;/)).toBeInTheDocument();
  });

  it('无匹配条目时展示空态', async () => {
    /** 空查询结果 */
    const queryResult = createQueryResult({ matched: 0, items: [] });
    /** 查询动作 */
    const run = jest.fn(async () => ({ ok: true as const, data: queryResult }));
    renderCard(createState({ run }));

    fillQueryFields();
    fireEvent.click(screen.getByRole('button', { name: '查询' }));

    expect(await screen.findByText('没有匹配结果')).toBeInTheDocument();
  });

  it('加载中禁用查询与刷新并展示查询中', () => {
    renderCard(createState({ loading: true }));
    fillQueryFields();
    expect(screen.getByRole('button', { name: '查询中...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '刷新状态' })).toBeDisabled();
    expect(screen.getAllByText('查询中...').length).toBeGreaterThan(0);
  });

  it('结果路径带 title 便于查看完整路径', async () => {
    /** 查询结果 */
    const queryResult = createQueryResult();
    /** 查询动作 */
    const run = jest.fn(async () => ({ ok: true as const, data: queryResult }));
    renderCard(createState({ run }));

    fillQueryFields();
    fireEvent.click(screen.getByRole('button', { name: '查询' }));

    expect(await screen.findByText('src/index.ts')).toHaveAttribute('title', 'src/index.ts');
  });

  it('加载中不重复展示查询文案且标记 aria-busy', () => {
    const { container } = renderCard(createState({ loading: true }));
    expect(screen.getAllByText('查询中...')).toHaveLength(1);
    expect(
      container.querySelector('[data-testid="settings-phase7-spotlight-card"]'),
    ).toHaveAttribute('aria-busy', 'true');
  });

  it('RPC 失败时展示错误告警', () => {
    renderCard(
      createState({
        data: null,
        result: null,
        error: { ok: false, code: 'domain-error', error: '工作区不可用' },
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('查询失败：工作区不可用');
  });

  it('查询词输入框回车触发查询', async () => {
    const queryResult = createQueryResult();
    const run = jest.fn(async () => ({ ok: true as const, data: queryResult }));
    renderCard(createState({ run }));

    fillQueryFields();
    fireEvent.keyDown(screen.getByRole('textbox', { name: '查询词' }), {
      key: 'Enter',
    });

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('query', {
        root: 'D:/workspace',
        query: 'index',
        policy: { enabled: true },
      }),
    );
  });

  it('查询结果具备列表与条目语义', async () => {
    const queryResult = createQueryResult();
    const run = jest.fn(async () => ({ ok: true as const, data: queryResult }));
    renderCard(createState({ run }));

    fillQueryFields();
    fireEvent.click(screen.getByRole('button', { name: '查询' }));
    expect(await screen.findByRole('list', { name: 'Spotlight 搜索结果' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('无匹配结果时以状态语义播报', async () => {
    const run = jest.fn(async () => ({
      ok: true as const,
      data: createQueryResult({ matched: 0, items: [] }),
    }));
    renderCard(createState({ run }));

    fillQueryFields();
    fireEvent.click(screen.getByRole('button', { name: '查询' }));
    expect(await screen.findByText('没有匹配结果')).toHaveAttribute('role', 'status');
  });

  it('英文语言下渲染英文标题、按钮与查询结果', async () => {
    const queryResult = createQueryResult();
    const run = jest.fn(async () => ({ ok: true as const, data: queryResult }));
    renderCard(createState({ run }), true, true);

    expect(await screen.findByText('Spotlight search')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Workspace root' }), {
      target: { value: 'D:/workspace' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Query' }), {
      target: { value: 'index' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText('src/index.ts')).toBeInTheDocument();
    expect(screen.getByText(/Scanned 12/)).toHaveTextContent('Matched 1');
    expect(screen.getByText('Intent: File name · Tokens 1')).toBeInTheDocument();
  });
});
