/**
 * claudeCodeTurnCore 测试：归因头、billing 字段、diagnostics、工具收集
 *
 * @jest-environment node
 */

import {
  buildClaudeBillingHeaderText,
  claudeCodeBillingFields,
  claudeCodeDiagnostics,
  claudeCodeTurnHeaders,
  resolveClaudeCodeTurn,
} from '../claudeCodeTurnCore';

describe('resolveClaudeCodeTurn', () => {
  it('主请求按 user 轮计数并派生稳定 promptId', () => {
    const messages = [
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: [{ type: 'tool_use', name: 'read' }] },
      { role: 'user', content: 'again' },
    ];
    const turn = resolveClaudeCodeTurn(messages, { sessionId: 'session-1' });
    expect(turn.requestClass).toBe('main');
    expect(turn.turnOrigin).toBe('human');
    expect(turn.position).toEqual({ promptIndex: 1, turnIndex: 2 });
    expect(turn.promptId).toMatch(/^[0-9a-f-]{36}$/);
    expect(turn.toolsUsed).toBe('[{"name":"_read"}]');
    // info 同一会话/文本/轮次派生同一 promptId
    expect(resolveClaudeCodeTurn(messages, { sessionId: 'session-1' }).promptId).toBe(turn.promptId);
    expect(resolveClaudeCodeTurn(messages, { sessionId: 'session-2' }).promptId).not.toBe(turn.promptId);
  });

  it('无 user 消息时省略 promptId/position', () => {
    const turn = resolveClaudeCodeTurn([], { sessionId: 's' });
    expect(turn.promptId).toBeUndefined();
    expect(turn.position).toBeUndefined();
    expect(turn.toolsUsed).toBe('[]');
  });
});

describe('归因头与 billing 字段', () => {
  const turn = {
    requestClass: 'main' as const,
    promptId: '11111111-1111-4111-8111-111111111111',
    turnOrigin: 'human' as const,
    position: { promptIndex: 1, turnIndex: 3 },
    toolsUsed: '[]',
  };

  it('归因头含类别/prompt/工具与新建请求 id', () => {
    const headers = claudeCodeTurnHeaders(turn);
    expect(headers['x-claude-code-request-class']).toBe('main');
    expect(headers['x-claude-1p-request-class']).toBe('main');
    expect(headers['x-claude-code-prompt-id']).toBe(turn.promptId);
    expect(headers['x-claude-code-sandy-plover']).toBe('[]');
    expect(headers['x-client-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('billing 字段携带 prompt+turn，diagnostics 首轮 null', () => {
    const fields = claudeCodeBillingFields(turn);
    expect(fields).toContain(`cc_prompt_id=${turn.promptId};`);
    expect(fields).toContain('cc_turn_origin=human;');
    expect(fields).toContain('cc_prompt_index=1;');
    expect(fields).toContain('cc_turn_index=3;');
    expect(claudeCodeDiagnostics(turn)).toEqual({ previous_message_id: null });
  });

  it('侧查询不带 diagnostics', () => {
    expect(
      claudeCodeDiagnostics({ requestClass: 'auxiliary', toolsUsed: '[]' }),
    ).toBeUndefined();
  });

  it('billing 头以 cc_version 与 cc_entrypoint 开头并含 turn 字段', () => {
    const text = buildClaudeBillingHeaderText('hello world', turn);
    expect(text.startsWith('x-anthropic-billing-header: cc_version=2.1.336.')).toBe(true);
    expect(text).toContain('cc_entrypoint=cli;');
    expect(text).toContain(`cc_prompt_id=${turn.promptId};`);
  });
});
