/**
 * 终端 ACP 事件桥测试：ACP 更新/终态/权限 → chat 流事件映射。
 * 覆盖正文、思考、工具（完成/失败/多次更新只结算一次）、done/error、用户取消与审批回写。
 */

import { CodeCli } from '../../../../../../shared/types/codeCli';
import type { AcpEventPayload, AcpPermissionOption } from '../../../../../../shared/types/codeCliAcp';
import {
  createTerminalAcpBridgeTurn,
  forgetTerminalAcpTurn,
  handleTerminalAcpEvent,
  mapTerminalAcpEvent,
  markTerminalAcpAborted,
  trackTerminalAcpTurn,
  type TerminalAcpBridgeDeps,
} from '../terminalAcpBridge';

/** 构造 ACP 事件（gen/seq 固定，桥接不依赖序号过滤） */
function acpPayload(extra: Partial<AcpEventPayload>): AcpEventPayload {
  return { threadId: 't1', gen: 0, seq: 1, source: 'codecli-acp', ...extra };
}

/** 构造桥接依赖替身（收集推送 / 审批应答 / 释放） */
function bridgeDeps(approved = false): {
  deps: TerminalAcpBridgeDeps;
  emitted: Record<string, unknown>[];
  answered: { toolCallId: string; optionId: string; epoch: number }[];
  released: string[];
} {
  const emitted: Record<string, unknown>[] = [];
  const answered: { toolCallId: string; optionId: string; epoch: number }[] = [];
  const released: string[] = [];
  const deps: TerminalAcpBridgeDeps = {
    emit: (_winId, payload) => emitted.push(payload),
    waitApproval: (params) => {
      params.emit({ approvalId: 'ap-1', toolName: params.toolName, detail: params.detail });
      return Promise.resolve(approved);
    },
    releaseApproval: (approvalId) => released.push(approvalId),
    answerPermission: (params) => {
      answered.push(params);
      return true;
    },
    clearTurn: () => undefined,
  };
  return { deps, emitted, answered, released };
}

/** 新建映射用状态 */
function makeState(): ReturnType<typeof createTerminalAcpBridgeTurn> {
  return createTerminalAcpBridgeTurn({ threadId: 't1', yunaWinId: 'w1', cliId: CodeCli.CLAUDE_CODE });
}

describe('ACP 事件 → chat 流事件映射', () => {
  it('正文与思考增量', () => {
    const state = makeState();
    expect(mapTerminalAcpEvent(state, acpPayload({ update: { kind: 'message_delta', text: '答' } }))).toEqual([
      { type: 'delta', threadId: 't1', text: '答' },
    ]);
    expect(mapTerminalAcpEvent(state, acpPayload({ update: { kind: 'thinking_delta', text: '想' } }))).toEqual([
      { type: 'thinking_delta', threadId: 't1', text: '想' },
    ]);
  });

  it('工具调用完成 / 失败 / 多次更新只结算一次', () => {
    const state = makeState();
    expect(
      mapTerminalAcpEvent(
        state,
        acpPayload({ update: { kind: 'tool_call', toolCallId: 'c1', title: 'Read', toolKind: 'read', status: 'in_progress' } }),
      ),
    ).toEqual([{ type: 'tool_call', threadId: 't1', toolCallId: 'c1', name: 'Read', args: '{}' }]);
    // info 进行中不结算
    expect(
      mapTerminalAcpEvent(state, acpPayload({ update: { kind: 'tool_call_update', toolCallId: 'c1', status: 'in_progress' } })),
    ).toEqual([]);
    expect(
      mapTerminalAcpEvent(
        state,
        acpPayload({
          update: { kind: 'tool_call_update', toolCallId: 'c1', status: 'completed', content: [{ type: 'content', text: 'ok' }] },
        }),
      ),
    ).toEqual([{ type: 'tool_result', threadId: 't1', toolCallId: 'c1', name: 'Read', result: 'ok', success: true }]);
    // info 重复 update 不再结算
    expect(
      mapTerminalAcpEvent(
        state,
        acpPayload({
          update: { kind: 'tool_call_update', toolCallId: 'c1', status: 'completed', content: [{ type: 'content', text: 'dup' }] },
        }),
      ),
    ).toEqual([]);
    // info 失败态（无 tool_call 前置）按 toolCallId 结算 success=false
    expect(
      mapTerminalAcpEvent(
        state,
        acpPayload({ update: { kind: 'tool_call_update', toolCallId: 'c2', status: 'failed', rawOutput: { code: 1 } } }),
      ),
    ).toEqual([
      { type: 'tool_result', threadId: 't1', toolCallId: 'c2', name: 'terminal-acp-tool', result: '{"code":1}', success: false },
    ]);
  });

  it('工具结果透传 bash movedCwd/errexit 增量字段', () => {
    const state = makeState();
    expect(
      mapTerminalAcpEvent(
        state,
        acpPayload({
          update: {
            kind: 'tool_call_update',
            toolCallId: 'c-bash',
            status: 'completed',
            content: [{ type: 'content', text: 'ok' }],
            rawOutput: { movedCwd: true, errexit: true, ignored: 'x' },
          },
        }),
      ),
    ).toEqual([
      {
        type: 'tool_result',
        threadId: 't1',
        toolCallId: 'c-bash',
        name: 'terminal-acp-tool',
        result: 'ok',
        success: true,
        movedCwd: true,
        errexit: true,
      },
    ]);
    // info 未知布尔形状（字符串）不误透传
    expect(
      mapTerminalAcpEvent(
        state,
        acpPayload({
          update: {
            kind: 'tool_call_update',
            toolCallId: 'c-bash-2',
            status: 'completed',
            rawOutput: { movedCwd: 'true', errexit: false },
          },
        }),
      ),
    ).toEqual([
      {
        type: 'tool_result',
        threadId: 't1',
        toolCallId: 'c-bash-2',
        name: 'terminal-acp-tool',
        result: '{"movedCwd":"true","errexit":false}',
        success: true,
      },
    ]);
  });

  it('回合终结 / 连接错误 / 回合失败 / 用户取消', () => {
    const state = makeState();
    state.text = '答';
    expect(mapTerminalAcpEvent(state, acpPayload({ lifecycle: { kind: 'turn_finished' } }))).toEqual([
      { type: 'done', threadId: 't1', text: '答' },
    ]);
    const sessionError = mapTerminalAcpEvent(
      state,
      acpPayload({ lifecycle: { kind: 'state_change', state: 'error', message: '进程崩溃' } }),
    )[0];
    expect(sessionError).toMatchObject({ type: 'error', errorCode: 'terminal-acp-session-error' });
    const turnError = mapTerminalAcpEvent(state, acpPayload({ lifecycle: { kind: 'turn_finished', error: 'boom' } }))[0];
    expect(turnError).toMatchObject({ type: 'error', errorCode: 'terminal-acp-turn-failed' });

    // info 中止标记 → 终态错误降级为 done
    const tracked = trackTerminalAcpTurn({ threadId: 't1', yunaWinId: 'w1', cliId: CodeCli.CLAUDE_CODE });
    tracked.text = '答';
    markTerminalAcpAborted('t1');
    expect(mapTerminalAcpEvent(tracked, acpPayload({ lifecycle: { kind: 'turn_finished', error: 'cancelled' } }))).toEqual([
      { type: 'done', threadId: 't1', text: '答' },
    ]);
    forgetTerminalAcpTurn('t1');
  });
});

describe('权限请求映射', () => {
  it('生成审批卡并按用户拒绝决定回写 ACP', async () => {
    trackTerminalAcpTurn({ threadId: 't1', yunaWinId: 'w1', cliId: CodeCli.CLAUDE_CODE });
    const { deps, emitted, answered } = bridgeDeps(false);
    const options: AcpPermissionOption[] = [
      { optionId: 'allow', name: '允许', kind: 'allow_once' },
      { optionId: 'deny', name: '拒绝', kind: 'reject_once' },
    ];
    handleTerminalAcpEvent(
      acpPayload({
        lifecycle: {
          kind: 'permission_pending',
          list: [{ toolCallId: 'c1', kind: 'execute', subject: 'rm -rf', options, createdAt: 1, epoch: 3 }],
        },
      }),
      deps,
    );
    await new Promise((resolve) => setImmediate(resolve));

    expect(emitted[0]).toMatchObject({ type: 'tool_approval_request', threadId: 't1', approvalId: 'ap-1' });
    expect(answered).toEqual([{ threadId: 't1', toolCallId: 'c1', optionId: 'deny', epoch: 3 }]);
    forgetTerminalAcpTurn('t1');
  });

  it('权限列表消失时释放审批等待器', async () => {
    const state = trackTerminalAcpTurn({ threadId: 't1', yunaWinId: 'w1', cliId: CodeCli.CLAUDE_CODE });
    const { deps, released } = bridgeDeps(false);
    // info 首个列表挂起审批（approvalId 已记录）
    handleTerminalAcpEvent(
      acpPayload({
        lifecycle: {
          kind: 'permission_pending',
          list: [
            {
              toolCallId: 'c1',
              kind: 'execute',
              options: [{ optionId: 'deny', name: '拒绝', kind: 'reject_once' }],
              createdAt: 1,
              epoch: 1,
            },
          ],
        },
      }),
      deps,
    );
    // info 列表清空（超时/会话关闭）→ 释放等待器
    handleTerminalAcpEvent(acpPayload({ lifecycle: { kind: 'permission_pending', list: [] } }), deps);

    expect(released).toEqual(['ap-1']);
    expect(state.approvals.size).toBe(0);
    forgetTerminalAcpTurn('t1');
  });
});
