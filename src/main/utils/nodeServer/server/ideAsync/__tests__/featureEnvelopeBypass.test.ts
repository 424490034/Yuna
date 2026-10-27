/**
 * 信封旁路补齐集成测试（chat:editResend / chat:send mode=team）。
 *
 * 覆盖：两处旁路入口校验并承载 featureType / featureContext，
 * 非法信封返回可区分错误且不派发，无信封请求保持 app 缺省且不注入。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

import chatRpc, { clearIdeChatStore } from '../chatRpc';
import {
  runIdeChatTurn,
  isIdeChatRunning,
} from '../../../../aiRuntime/ide/chat/ideChatService';
import {
  startTeamTurn,
  isTeamSessionRunning,
} from '../../../../aiRuntime/ide/team/ideTeamOrchestrator';
import { composeTeamPlanningText } from '../featureRouting';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 轮次选项（断言用最小形状） */
interface TurnOptions {
  featureType?: string;
  featureContext?: {
    mode?: string;
    terminalSnapshot?: string;
    cwd?: string;
    terminalTitle?: string;
    sessionKey?: string;
    agentId?: string;
    agentType?: string;
  };
  agentId?: string;
  agentType?: string;
}

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[], winId = ''): ChatProps {
  return {
    requestBody: { body: { action, args, ...(winId ? { yunaWinId: winId } : {}) } },
  } as unknown as ChatProps;
}

/** 终端信封（含寻址字段，验证跨入口保真） */
const TERMINAL_ENVELOPE = {
  featureType: 'terminal',
  featureContext: {
    mode: 'claude',
    terminalSnapshot: '$ pnpm jest',
    cwd: 'd:/repo',
    terminalTitle: 'build',
    sessionKey: 'sess-9',
  },
} as const;

/** 取最近一次轮次派发选项 */
function lastTurnOptions(): TurnOptions {
  const call = (runIdeChatTurn as jest.Mock).mock.calls.at(-1);
  return (call?.[0] ?? {}) as TurnOptions;
}

/** 取最近一次团队派发入参 */
function lastTeamInput(): { threadHistoryText?: string } {
  const call = (startTeamTurn as jest.Mock).mock.calls.at(-1);
  return (call?.[0] ?? {}) as { threadHistoryText?: string };
}

let threadId = '';

/** 发送一条普通消息作为重发起点 */
async function seedUserMessage(): Promise<void> {
  await chatRpc(makeChatProps('chat:send', [{ threadId, text: '原始问题' }]));
}

beforeEach(async () => {
  clearIdeChatStore();
  jest.clearAllMocks();
  // info 缺省非运行态与团队派发成功形状（clearAllMocks 保留 impl，显式复位防跨用例泄漏）
  (isIdeChatRunning as jest.Mock).mockReturnValue(false);
  (isTeamSessionRunning as jest.Mock).mockReturnValue(false);
  (startTeamTurn as jest.Mock).mockReturnValue({ ok: true });
  const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as {
    id: string;
  };
  threadId = created.id;
});

describe('chat:editResend 信封承载', () => {
  it('携带 terminal 信封时轮次选项含 featureContext', async () => {
    await seedUserMessage();
    (runIdeChatTurn as jest.Mock).mockClear();

    const result = await chatRpc(
      makeChatProps('chat:editResend', [
        { threadId, visibleIndex: 0, text: '重发问题', ...TERMINAL_ENVELOPE },
      ]),
    );

    expect(result).toMatchObject({ ok: true });
    const options = lastTurnOptions();
    expect(options.featureType).toBe('terminal');
    expect(options.featureContext).toEqual(TERMINAL_ENVELOPE.featureContext);
  });

  it('非法信封返回可区分错误且不派发', async () => {
    await seedUserMessage();
    (runIdeChatTurn as jest.Mock).mockClear();

    const result = await chatRpc(
      makeChatProps('chat:editResend', [
        { threadId, visibleIndex: 0, text: '重发问题', featureType: 'edge' },
      ]),
    );

    expect(result).toMatchObject({
      ok: false,
      error: 'invalid-feature-envelope:invalid_feature_type',
    });
    expect(runIdeChatTurn).not.toHaveBeenCalled();
  });

  it('无信封时保留 app 缺省且不注入上下文', async () => {
    await seedUserMessage();
    (runIdeChatTurn as jest.Mock).mockClear();

    await chatRpc(
      makeChatProps('chat:editResend', [{ threadId, visibleIndex: 0, text: '重发问题' }]),
    );

    const options = lastTurnOptions();
    expect(options.featureType).toBe('app');
    expect(options.featureContext).toBeUndefined();
  });
});

describe('chat:send 智能体身份透传', () => {
  it('agent 信封的 agentId/agentType 进入轮次选项', async () => {
    const result = await chatRpc(
      makeChatProps('chat:send', [
        {
          threadId,
          text: '以智能体身份回答',
          featureType: 'app',
          featureContext: { agentId: 'custom:reviewer', agentType: 'claudeCode' },
        },
      ]),
    );

    expect(result).toMatchObject({ ok: true });
    const options = lastTurnOptions();
    expect(options.featureType).toBe('app');
    expect(options.featureContext).toEqual({
      agentId: 'custom:reviewer',
      agentType: 'claudeCode',
    });
    expect(options.agentId).toBe('custom:reviewer');
    expect(options.agentType).toBe('claudeCode');
  });

  it('无智能体身份时轮次选项不带 agent 字段', async () => {
    await chatRpc(makeChatProps('chat:send', [{ threadId, text: '普通消息' }]));

    const options = lastTurnOptions();
    expect(options.featureType).toBe('app');
    expect(options.agentId).toBeUndefined();
    expect(options.agentType).toBeUndefined();
  });

  it('非 app 域剥离 agent 身份，不允许 terminal/browser 激活 Agent 配置', async () => {
    await chatRpc(
      makeChatProps('chat:send', [
        {
          threadId,
          text: '终端消息',
          featureType: 'terminal',
          featureContext: {
            mode: 'resident',
            agentId: 'custom:reviewer',
            agentType: 'claudeCode',
          },
        },
      ]),
    );

    const options = lastTurnOptions();
    expect(options.featureType).toBe('terminal');
    expect(options.featureContext).toEqual({ mode: 'resident' });
    expect(options.agentId).toBeUndefined();
    expect(options.agentType).toBeUndefined();
  });
});

describe('chat:send mode=team 信封承载', () => {
  it('携带 terminal 信封时特性块前置在规划上下文头部', async () => {
    const result = await chatRpc(
      makeChatProps('chat:send', [
        { threadId, text: '团队任务', mode: 'team', ...TERMINAL_ENVELOPE },
      ]),
    );

    expect(result).toMatchObject({ ok: true });
    const text = lastTeamInput().threadHistoryText ?? '';
    // info 下游按头部截断：特性块必须在历史文本之前，否则超长历史会先把它裁掉
    expect(text.startsWith('<feature-context feature="terminal">')).toBe(true);
    expect(text).toContain('$ pnpm jest');
    expect(text).toContain('d:/repo');
    // info 会话标识仅用于寻址，不进入模型可见上下文
    expect(text).not.toContain('sess-9');
    expect(text.indexOf('</feature-context>')).toBeLessThan(text.indexOf('[用户]'));
  });

  it('仅 featureType（无 featureContext）时不注入上下文块', async () => {
    const result = await chatRpc(
      makeChatProps('chat:send', [
        { threadId, text: '团队任务', mode: 'team', featureType: 'terminal' },
      ]),
    );

    expect(result).toMatchObject({ ok: true });
    const text = lastTeamInput().threadHistoryText ?? '';
    expect(text).not.toContain('<feature-context');
    expect(text).toContain('[用户]');
  });

  it('非法信封返回可区分错误且不派发团队轮', async () => {
    const result = await chatRpc(
      makeChatProps('chat:send', [
        { threadId, text: '团队任务', mode: 'team', featureContext: { unknownField: 1 } },
      ]),
    );

    expect(result).toMatchObject({
      ok: false,
      error: 'invalid-feature-envelope:invalid_context',
    });
    expect(startTeamTurn).not.toHaveBeenCalled();
  });

  it('editResend 团队分支同样承载信封', async () => {
    await seedUserMessage();
    (startTeamTurn as jest.Mock).mockClear();

    const result = await chatRpc(
      makeChatProps('chat:editResend', [
        { threadId, visibleIndex: 0, text: '团队重发', mode: 'team', ...TERMINAL_ENVELOPE },
      ]),
    );

    expect(result).toMatchObject({ ok: true });
    expect(lastTeamInput().threadHistoryText).toContain(
      '<feature-context feature="terminal">',
    );
  });
});

describe('超长历史下特性块不被头部截断', () => {
  it('历史 >20k 时按头部截断（20_000-32）后仍保留完整特性块', () => {
    /** 超长线程历史（模拟下游 clamp 前的输入） */
    const longHistory = `[用户] ${'a'.repeat(25_000)}`;
    /** 拼装后的规划上下文 */
    const composed = composeTeamPlanningText(longHistory, {
      featureType: 'terminal',
      featureContext: { mode: 'claude', terminalSnapshot: '$ pnpm jest', sessionKey: 'sess-9' },
    });
    expect(composed).toBeDefined();
    /** 下游头部截断结果（clampTeamPacketText：前 20_000-32 字符） */
    const clamped = (composed ?? '').slice(0, 20_000 - 32);

    expect(clamped).toContain('<feature-context feature="terminal">');
    expect(clamped).toContain('$ pnpm jest');
    expect(clamped).toContain('</feature-context>');
    expect(clamped).not.toContain('sess-9');
  });
});
