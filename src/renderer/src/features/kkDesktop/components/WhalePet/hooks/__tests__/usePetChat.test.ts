/**
 * usePetChat 纯函数与发送链路测试。
 * 覆盖：三层人设解析、systemPrompt 拼装、动作标签解析、记忆轮裁剪、表情包选择、双模型回落。
 */
jest.mock('../../../../../../apis/ai/petDesktop', () => ({
  usePetChatMemoryRpc: jest.fn(),
  usePetChatRpc: jest.fn(),
}));

import { act, renderHook, waitFor } from '@testing-library/react';
import {
  buildHistoryDigest,
  buildSystemPrompt,
  parseActionTag,
  pickMeme,
  resolvePetPersona,
  trimMemoryRounds,
  usePetChat,
  type PetChatMessage,
  type PetChatReply,
} from '../usePetChat';
import { parseMemeManifest } from '../petChatModel';

/** 构造消息 */
const message = (ts: number, role: 'user' | 'assistant', text: string): PetChatMessage => ({
  ts,
  role,
  text,
});

describe('resolvePetPersona', () => {
  it('实例级优先于 pack 级与默认级', () => {
    expect(resolvePetPersona({ instance: '实例', pack: '包', default: '默认' })).toBe('实例');
  });

  it('实例为空回落 pack 级', () => {
    expect(resolvePetPersona({ instance: '  ', pack: '包', default: '默认' })).toBe('包');
  });

  it('三层皆空回落内置默认人设', () => {
    expect(resolvePetPersona({})).toContain('桌面小宠物');
  });
});

describe('buildHistoryDigest', () => {
  it('逐条拼装角色与正文（空历史为空串）', () => {
    expect(buildHistoryDigest([])).toBe('');
    expect(
      buildHistoryDigest([
        { ts: 1, role: 'user', text: '在吗' },
        { ts: 1, role: 'assistant', text: '在的' },
      ]),
    ).toBe('用户：在吗\n桌宠：在的');
  });
});

describe('buildSystemPrompt', () => {
  it('包含人设、记忆轮说明与当下环境行', () => {
    const prompt = buildSystemPrompt('你是小鲸鱼', 10, '上海 晴 22 度');
    expect(prompt).toContain('你是小鲸鱼');
    expect(prompt).toContain('最近 10 轮');
    expect(prompt).toContain('当下：上海 晴 22 度');
  });

  it('历史摘要进入提示词（空摘要省略该段）', () => {
    const withDigest = buildSystemPrompt('你是小鲸鱼', 2, '', '用户：在吗\n桌宠：在的');
    expect(withDigest).toContain('最近对话：\n用户：在吗\n桌宠：在的');
    expect(buildSystemPrompt('你是小鲸鱼', 2, '', '')).not.toContain('最近对话：');
  });

  it('0 轮时明确不携带历史', () => {
    expect(buildSystemPrompt('你是小鲸鱼', 0, '')).toContain('不携带历史对话');
  });

  it('人设为空回落内置默认人设且环境为空省略该行', () => {
    const prompt = buildSystemPrompt('   ', 3, '');
    expect(prompt).toContain('桌面小宠物');
    expect(prompt).not.toContain('当下：');
  });
});

describe('parseActionTag', () => {
  it('合法动作名被解析并从正文剥离', () => {
    expect(parseActionTag('好呀 [动作:女仆屈膝礼仪]', ['女仆屈膝礼仪'])).toEqual({
      text: '好呀',
      action: '女仆屈膝礼仪',
    });
  });

  it('非法动作名不采纳并保留原文', () => {
    expect(parseActionTag('好呀 [动作:不存在]', ['女仆屈膝礼仪'])).toEqual({
      text: '好呀 [动作:不存在]',
    });
  });

  it('无标签时原样返回', () => {
    expect(parseActionTag('普通回复', ['女仆屈膝礼仪'])).toEqual({ text: '普通回复' });
  });
});

describe('trimMemoryRounds', () => {
  const history = [1, 2, 3, 4, 5, 6].map((ts) =>
    message(ts, ts % 2 === 1 ? 'user' : 'assistant', `${ts}`),
  );

  it('0 轮不带历史', () => {
    expect(trimMemoryRounds(history, 0)).toEqual([]);
  });

  it('超出总数时返回全量', () => {
    expect(trimMemoryRounds(history, 100)).toHaveLength(6);
  });

  it('按轮成对截取最近 N 轮（首条游离 assistant 一并剔除）', () => {
    expect(trimMemoryRounds(history, 1).map((item) => item.ts)).toEqual([5, 6]);
    expect(trimMemoryRounds(history, 2).map((item) => item.ts)).toEqual([3, 4, 5, 6]);
  });
});

describe('pickMeme', () => {
  /** 表情包目录（名称→描述映射） */
  const memDir = {
    entries: [
      { name: '开心', description: '开心 大笑 喜悦' },
      { name: '疑惑', description: '疑惑 问号 不懂' },
    ],
  };

  it('空目录回落无图', () => {
    expect(pickMeme({ entries: [] }, '随便', 20)).toBeNull();
  });

  it('按描述关键词命中', () => {
    expect(pickMeme(memDir, '我有点疑惑', 20)).toBe('疑惑');
  });

  it('无命中回落窗口首图（上限 0 视为不限）', () => {
    expect(pickMeme(memDir, '天气不错', 0)).toBe('开心');
  });

  it('上限收缩可选集合（命中项在窗口外则回落窗口首图）', () => {
    expect(pickMeme(memDir, '疑惑', 1)).toBe('开心');
  });
});

describe('parseMemeManifest', () => {
  it('映射形态解析名称→描述，说明键与空名剔除', () => {
    expect(parseMemeManifest({ _说明: '目录说明', 开心: '开心 大笑', '  ': '空名' })).toEqual({
      entries: [{ name: '开心', description: '开心 大笑' }],
    });
  });

  it('数组形态解析 name/description，缺名条目剔除', () => {
    expect(
      parseMemeManifest([{ name: '疑惑', description: '问号' }, { description: '无名' }, null]),
    ).toEqual({ entries: [{ name: '疑惑', description: '问号' }] });
  });

  it('非对象回落空清单（目录为空即无图）', () => {
    expect(parseMemeManifest(undefined)).toEqual({ entries: [] });
    expect(parseMemeManifest('bad')).toEqual({ entries: [] });
  });
});

describe('usePetChat 发送链路', () => {
  /** 记忆 RPC 桩 */
  let memoryRpc: jest.Mock;
  /** 对话 RPC 桩 */
  let chatRpc: jest.Mock;

  /** 安装默认桩（首次历史拉取为发送前基线，之后返回助手回复） */
  const installStubs = () => {
    /** 是否已取过发送前基线 */
    let baselinePulled = false;
    memoryRpc = jest.fn(async ({ data }: { data: { action: string } }) => {
      if (data.action === 'thread:ensure' || data.action === 'thread:get') {
        return { data: { ok: true, threadId: 'thread-pet-main' } };
      }
      if (data.action === 'memory:list') {
        return { data: { ok: true, messages: [] } };
      }
      return { data: { ok: true } };
    });
    chatRpc = jest.fn(async ({ data }: { data: { action: string; args: unknown[] } }) => {
      if (data.action === 'threads:messages') {
        if (!baselinePulled) {
          baselinePulled = true;
          return { data: { ok: true, messages: [] } };
        }
        return {
          data: { ok: true, messages: [{ role: 'assistant', content: '你好呀' }] },
        };
      }
      return { data: { ok: true } };
    });
    const apis = jest.requireMock('../../../../../../apis/ai/petDesktop') as {
      usePetChatMemoryRpc: jest.Mock;
      usePetChatRpc: jest.Mock;
    };
    apis.usePetChatMemoryRpc.mockReturnValue([{}, memoryRpc]);
    apis.usePetChatRpc.mockReturnValue([{}, chatRpc]);
  };

  it('发送成功：注册人设策略、写记忆、回调交付正文', async () => {
    installStubs();
    /** 回复回调记录 */
    const replies: PetChatReply[] = [];
    const { result } = renderHook(() =>
      usePetChat({
        petId: 'main',
        persona: '你是小鲸鱼',
        envLine: '',
        onReply: (reply) => replies.push(reply),
      }),
    );
    await act(async () => {
      await result.current.send('在吗');
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(replies[0]).toMatchObject({ ok: true, text: '你好呀' });
    // info 首次发送前注册人设策略（主进程进程内注册表）
    expect(memoryRpc).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'policy:set' }) }),
    );
    /** 发送载荷 */
    const sendCall = chatRpc.mock.calls.find(([arg]) => arg?.data?.action === 'chat:send');
    expect(sendCall?.[0].data.args[0]).toMatchObject({
      threadId: 'thread-pet-main',
      text: '在吗',
    });
    // info 本轮记忆落库（user + assistant 共享 ts）
    expect(memoryRpc).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'memory:append', petId: 'main' }),
      }),
    );
    expect(result.current.history).toHaveLength(2);
  });

  it('指定模型失败后回落当前对话模型重试一次', async () => {
    installStubs();
    /** 发送次数 */
    let sendCount = 0;
    /** 是否已取过发送前基线 */
    let baselinePulled = false;
    chatRpc = jest.fn(async ({ data }: { data: { action: string } }) => {
      if (data.action === 'threads:messages') {
        if (!baselinePulled) {
          baselinePulled = true;
          return { data: { ok: true, messages: [] } };
        }
        return { data: { ok: true, messages: [{ role: 'assistant', content: '回落成功' }] } };
      }
      sendCount += 1;
      return sendCount === 1
        ? { data: { ok: false, error: 'model-unavailable' } }
        : { data: { ok: true } };
    });
    const apis = jest.requireMock('../../../../../../apis/ai/petDesktop') as {
      usePetChatRpc: jest.Mock;
    };
    apis.usePetChatRpc.mockReturnValue([{}, chatRpc]);
    /** 回复回调记录 */
    const replies: PetChatReply[] = [];
    const { result } = renderHook(() =>
      usePetChat({
        petId: 'main',
        persona: '',
        envLine: '',
        modelId: 'entry-1',
        onReply: (reply) => replies.push(reply),
      }),
    );
    await act(async () => {
      await result.current.send('你好');
    });
    expect(replies[0]?.ok).toBe(true);
    /** 两次发送载荷 */
    const sends = chatRpc.mock.calls
      .map(([arg]) => arg?.data)
      .filter((data) => data?.action === 'chat:send');
    expect(sends).toHaveLength(2);
    expect(sends[0].args[0].modelId).toBe('entry-1');
    expect(sends[1].args[0].modelId).toBeUndefined();
  });

  it('两次均失败：置 error 并经回调上报（不静默）', async () => {
    installStubs();
    chatRpc = jest.fn(async ({ data }: { data: { action: string } }) =>
      data.action === 'threads:messages'
        ? { data: { ok: true, messages: [] } }
        : { data: { ok: false, error: 'boom' } },
    );
    const apis = jest.requireMock('../../../../../../apis/ai/petDesktop') as {
      usePetChatRpc: jest.Mock;
    };
    apis.usePetChatRpc.mockReturnValue([{}, chatRpc]);
    /** 错误回调记录 */
    const errors: string[] = [];
    const { result } = renderHook(() =>
      usePetChat({
        petId: 'main',
        persona: '',
        envLine: '',
        onError: (text) => errors.push(text),
      }),
    );
    await act(async () => {
      await result.current.send('你好');
    });
    expect(errors).toEqual(['boom']);
    expect(result.current.error).toBe('boom');
  });

  it('memoryRounds=1 时只把最近 1 轮送进提示词与历史窗口', async () => {
    installStubs();
    /** 主进程已存 3 轮记忆（user+assistant 成对） */
    memoryRpc = jest.fn(async ({ data }: { data: { action: string } }) => {
      if (data.action === 'thread:ensure') {
        return { data: { ok: true, threadId: 'thread-pet-main' } };
      }
      if (data.action === 'memory:list') {
        return {
          data: {
            ok: true,
            messages: [
              { ts: 1, role: 'user', text: '第一轮问' },
              { ts: 1, role: 'assistant', text: '第一轮答' },
              { ts: 2, role: 'user', text: '第二轮问' },
              { ts: 2, role: 'assistant', text: '第二轮答' },
              { ts: 3, role: 'user', text: '第三轮问' },
              { ts: 3, role: 'assistant', text: '第三轮答' },
            ],
          },
        };
      }
      return { data: { ok: true } };
    });
    const apis = jest.requireMock('../../../../../../apis/ai/petDesktop') as {
      usePetChatMemoryRpc: jest.Mock;
    };
    apis.usePetChatMemoryRpc.mockReturnValue([{}, memoryRpc]);
    const { result } = renderHook(() =>
      usePetChat({ petId: 'main', persona: '你是小鲸鱼', envLine: '', memoryRounds: 1 }),
    );
    await act(async () => {
      await result.current.send('第四轮问');
    });
    /** 人设策略载荷 */
    const policyCall = memoryRpc.mock.calls.find(
      ([arg]) => arg?.data?.action === 'policy:set',
    );
    /** 送入模型的系统提示 */
    const systemPrompt = policyCall?.[0].data.systemPrompt as string;
    // info 只保留最近 1 轮（第三轮），前两轮不进入历史摘要
    expect(systemPrompt).toContain('用户：第三轮问');
    expect(systemPrompt).toContain('桌宠：第三轮答');
    expect(systemPrompt).not.toContain('第一轮问');
    expect(systemPrompt).not.toContain('第二轮问');
    // info 主进程历史窗口同步为 1 轮
    expect(policyCall?.[0].data.historyRounds).toBe(1);
  });

  it('memoryRounds=0 时不携带任何历史摘要', async () => {
    installStubs();
    memoryRpc = jest.fn(async ({ data }: { data: { action: string } }) => {
      if (data.action === 'thread:ensure') {
        return { data: { ok: true, threadId: 'thread-pet-main' } };
      }
      if (data.action === 'memory:list') {
        return {
          data: {
            ok: true,
            messages: [
              { ts: 1, role: 'user', text: '旧问题' },
              { ts: 1, role: 'assistant', text: '旧回答' },
            ],
          },
        };
      }
      return { data: { ok: true } };
    });
    const apis = jest.requireMock('../../../../../../apis/ai/petDesktop') as {
      usePetChatMemoryRpc: jest.Mock;
    };
    apis.usePetChatMemoryRpc.mockReturnValue([{}, memoryRpc]);
    const { result } = renderHook(() =>
      usePetChat({ petId: 'main', persona: '你是小鲸鱼', envLine: '', memoryRounds: 0 }),
    );
    await act(async () => {
      await result.current.send('新问题');
    });
    const policyCall = memoryRpc.mock.calls.find(
      ([arg]) => arg?.data?.action === 'policy:set',
    );
    const systemPrompt = policyCall?.[0].data.systemPrompt as string;
    expect(systemPrompt).toContain('不携带历史对话');
    expect(systemPrompt).not.toContain('旧问题');
    expect(policyCall?.[0].data.historyRounds).toBe(0);
  });
});
