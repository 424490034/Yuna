// info useSkillMarket Hook 测试（yuna 市场搜索/安装切源）
import { act, renderHook } from '@testing-library/react';

// info 隔离 antd 消息提示，断言失败/成功提示
jest.mock('antd', () => ({
  message: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

// info 隔离 yuna 面板入口，避免引入 mock 全量实现
jest.mock(
  '../../../../../../../packages/ide/src/features/yuna/panelEntry',
  () => ({
    installPlatformYunaShell: jest.fn(),
  }),
);

// info 旧路由搜索/安装桩（验证通道缺失时回退）
const mockLegacySearch = jest.fn();
const mockLegacyClawhubSearch = jest.fn();
const mockLegacyInstall = jest.fn();
const mockLegacyClawhubInstall = jest.fn();

// info 隔离旧路由 API hooks，暴露可断言的桩
jest.mock('../../../../../../apis/aiRuntime/skillManager', () => ({
  useSkillManagerSearch: () => [undefined, mockLegacySearch],
  useSkillManagerInstall: () => [undefined, mockLegacyInstall],
}));

// info 隔离 openclaw 旧路由 API hooks
jest.mock('../../../../../openclaw/apis/skill', () => ({
  useSkillSearch: () => [undefined, mockLegacyClawhubSearch],
  useSkillInstall: () => [undefined, mockLegacyClawhubInstall],
}));

import { message } from 'antd';
import { useSkillMarket } from '../useSkillMarket';
import type { MarketSkill } from '../../../../../../apis/aiRuntime/skillManager';

// info yuna 壳调用签名
type InvokeCall = [string, ...unknown[]];

// info 当前测试注入的 invoke 桩
let invoke: jest.Mock<Promise<unknown>, InvokeCall>;

// info 安装测试用市场条目
const createSkill = (overrides: Partial<MarketSkill> = {}): MarketSkill => ({
  slug: 'demo',
  name: 'Demo',
  description: '演示技能',
  version: '1.0.0',
  source: 'clawhub',
  installIdentifier: 'demo',
  ...overrides,
});

// info 注入默认成功的 yuna 壳
const installShell = (): void => {
  invoke = jest.fn(async (channel: string) => {
    if (channel === 'skills:marketSearch' || channel === 'skills:clawhubSearch') {
      return { ok: true, results: [] };
    }
    return { ok: true };
  });
  (window as unknown as { yunaShell: unknown }).yunaShell = { invoke };
};

// info 清理 yuna 壳
const clearShell = (): void => {
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
};

// info 触发一次防抖搜索并等待结果
const runSearch = async (
  result: { current: ReturnType<typeof useSkillMarket> },
  keyword: string,
): Promise<void> => {
  act(() => {
    result.current.setSearchKeyword(keyword);
  });
  act(() => {
    result.current.doSearch();
  });
  await act(async () => {
    jest.advanceTimersByTime(300);
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  installShell();
});

afterEach(() => {
  clearShell();
  jest.useRealTimers();
});

describe('useSkillMarket', () => {
  it('搜索走 yuna 双通道并按名称合并去重、归一 clawhub 字段', async () => {
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'skills:marketSearch') {
        return {
          ok: true,
          results: [
            createSkill({ slug: 'm1', name: 'Market One', source: 'skills.sh', installIdentifier: 'owner/repo' }),
          ],
        };
      }
      if (channel === 'skills:clawhubSearch') {
        return {
          ok: true,
          results: [
            {
              slug: 'dup',
              name: 'market one',
              displayName: 'Market One',
              summary: '重复项',
              version: '2.0.0',
            },
            {
              slug: 'claw-1',
              name: 'claw-raw',
              displayName: 'Claw One',
              summary: 'claw 简介',
              version: '1.2.0',
              author: 'claw-author',
            },
          ],
        };
      }
      return { ok: true };
    });

    const { result } = renderHook(() => useSkillMarket());
    await runSearch(result, ' react ');

    // info 搜索参数透传去除首尾空格后的关键词
    expect(invoke).toHaveBeenCalledWith('skills:marketSearch', { query: 'react' });
    expect(invoke).toHaveBeenCalledWith('skills:clawhubSearch', { query: 'react' });
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.skills).toHaveLength(2);

    // info clawhub 原始字段归一为市场条目
    const claw = result.current.skills.find((item) => item.slug === 'claw-1');
    expect(claw).toMatchObject({
      name: 'Claw One',
      description: 'claw 简介',
      version: '1.2.0',
      author: 'claw-author',
      source: 'clawhub',
      installIdentifier: 'claw-1',
    });
  });

  it('安装走 skills:marketInstall 并回传来源与标识', async () => {
    const onInstalled = jest.fn();
    const skill = createSkill({ source: 'skills.sh', installIdentifier: 'owner/repo/skill' });
    const { result } = renderHook(() => useSkillMarket({ onInstalled }));

    await act(async () => {
      await result.current.installSkill(skill);
    });

    expect(invoke).toHaveBeenCalledWith('skills:marketInstall', {
      source: 'skills.sh',
      identifier: 'owner/repo/skill',
    });
    // info 安装成功后刷新旧源已安装列表
    expect(onInstalled).toHaveBeenCalledTimes(1);
    expect(message.success).toHaveBeenCalledWith('Demo 安装成功');
    expect(result.current.installingKey).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('安装期间暴露 installingKey，成功后复位', async () => {
    type PendingInstall = { resolve: (value: unknown) => void };
    let pending: PendingInstall | null = null;
    invoke.mockImplementation(
      (channel: string) =>
        new Promise((resolve) => {
          if (channel === 'skills:marketInstall') {
            pending = { resolve };
            return;
          }
          resolve({ ok: true });
        }),
    );

    const { result } = renderHook(() => useSkillMarket());
    act(() => {
      void result.current.installSkill(createSkill());
    });
    expect(result.current.installingKey).toBe('clawhub:demo');

    await act(async () => {
      pending?.resolve({ ok: true });
      await Promise.resolve();
    });
    expect(result.current.installingKey).toBeNull();
  });

  it('安装失败时保留错误提示且不刷新列表', async () => {
    const onInstalled = jest.fn();
    invoke.mockResolvedValueOnce({ ok: false, error: '网络不可用' });
    const { result } = renderHook(() => useSkillMarket({ onInstalled }));

    await act(async () => {
      await result.current.installSkill(createSkill());
    });

    expect(result.current.error).toBe('网络不可用');
    expect(message.error).toHaveBeenCalledWith('安装失败: 网络不可用');
    expect(onInstalled).not.toHaveBeenCalled();
    expect(result.current.installingKey).toBeNull();
  });

  it('双源搜索均失败时给出搜索错误提示', async () => {
    invoke.mockRejectedValue(new Error('market down'));
    const { result } = renderHook(() => useSkillMarket());

    await runSearch(result, 'react');

    expect(result.current.skills).toHaveLength(0);
    expect(result.current.error).toBe('技能市场搜索失败');
  });

  it('yuna 通道不可用时回退旧路由搜索与安装', async () => {
    clearShell();
    mockLegacySearch.mockResolvedValueOnce({
      data: { results: [createSkill({ slug: 'legacy', name: 'Legacy Skill' })] },
    });
    mockLegacyClawhubSearch.mockResolvedValueOnce({ data: { results: [] } });
    mockLegacyInstall.mockResolvedValueOnce({ data: { data: { success: true } } });

    const onInstalled = jest.fn();
    const { result } = renderHook(() => useSkillMarket({ onInstalled }));

    await runSearch(result, 'legacy');

    expect(mockLegacySearch).toHaveBeenCalledWith({ data: { query: 'legacy' } });
    expect(mockLegacyClawhubSearch).toHaveBeenCalledWith({ data: { query: 'legacy' } });
    expect(result.current.skills.map((item) => item.slug)).toEqual(['legacy']);

    await act(async () => {
      await result.current.installSkill(createSkill({ source: 'skills.sh', installIdentifier: 'owner/repo' }));
    });

    expect(mockLegacyInstall).toHaveBeenCalledWith({
      data: { source: 'skills.sh', identifier: 'owner/repo' },
    });
    expect(onInstalled).toHaveBeenCalledTimes(1);
  });

  it('竞态守卫丢弃过期搜索结果', async () => {
    // info 按关键词缓存挂起的搜索请求
    const pending = new Map<string, Array<(value: unknown) => void>>();
    invoke.mockImplementation((channel: string, payload: unknown) => {
      const query = String((payload as { query?: string } | undefined)?.query ?? '');
      if (channel === 'skills:marketSearch' || channel === 'skills:clawhubSearch') {
        return new Promise((resolve) => {
          const list = pending.get(query) ?? [];
          list.push(resolve);
          pending.set(query, list);
        });
      }
      return Promise.resolve({ ok: true });
    });

    const { result } = renderHook(() => useSkillMarket());

    // info 发起旧搜索
    act(() => {
      result.current.setSearchKeyword('old');
    });
    act(() => {
      result.current.doSearch();
    });
    act(() => {
      jest.advanceTimersByTime(300);
    });

    // info 发起新搜索（旧请求仍在途）
    act(() => {
      result.current.setSearchKeyword('new');
    });
    act(() => {
      result.current.doSearch();
    });
    act(() => {
      jest.advanceTimersByTime(300);
    });

    // info 先返回新请求，再返回旧请求
    await act(async () => {
      for (const resolve of pending.get('new') ?? []) {
        resolve({ ok: true, results: [createSkill({ slug: 'new', name: 'New Skill' })] });
      }
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      for (const resolve of pending.get('old') ?? []) {
        resolve({ ok: true, results: [createSkill({ slug: 'old', name: 'Old Skill' })] });
      }
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.skills.map((item) => item.slug)).toEqual(['new']);
    expect(result.current.loading).toBe(false);
  });
});
