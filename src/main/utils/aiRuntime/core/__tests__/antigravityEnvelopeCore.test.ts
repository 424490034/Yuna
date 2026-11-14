/**
 * @jest-environment node
 */
// info Antigravity 请求信封（会话状态 + labels + 未知字段透传）测试

import {
  buildAntigravityEnvelope,
  createAntigravityEnvelopeState,
} from '../antigravityEnvelopeCore';

// info 构造一轮最小 Gemini 请求体
function buildBody(parts: Array<Record<string, unknown>> = [{ text: 'hi' }]): Record<string, unknown> {
  return {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.2 },
    tools: [{ functionDeclarations: [{ name: 'read_file' }] }],
    systemInstruction: { parts: [{ text: 'system' }] },
    safetySettings: [{ category: 'HARM_CATEGORY_DANGEROUS_CONTENT' }],
    unknownExtension: { enabled: true },
  };
}

// info 读取 request 下的 labels
function readLabels(envelope: Record<string, unknown>): Record<string, string> {
  const request = envelope.request as Record<string, unknown>;
  return request.labels as Record<string, string>;
}

describe('buildAntigravityEnvelope 字段映射', () => {
  it('保留 Gemini 请求字段、未知字段透传并补齐会话字段', () => {
    const result = buildAntigravityEnvelope({
      body: buildBody(),
      modelId: 'gemini-3-pro',
      projectId: 'proj-123',
      state: createAntigravityEnvelopeState(),
      now: 1_700_000_000_000,
    });
    const request = result.envelope.request as Record<string, unknown>;

    expect(result.envelope.model).toBe('gemini-3-pro');
    expect(result.envelope.project).toBe('proj-123');
    expect(result.envelope.userAgent).toBe('antigravity');
    expect(result.envelope.requestType).toBe('agent');
    expect(request.contents).toEqual(buildBody().contents);
    expect(request.generationConfig).toEqual({ temperature: 0.2 });
    expect(request.tools).toEqual(buildBody().tools);
    expect(request.systemInstruction).toEqual(buildBody().systemInstruction);
    expect(request.safetySettings).toEqual(buildBody().safetySettings);
    expect(request.unknownExtension).toEqual({ enabled: true });
    expect(result.sessionId).toMatch(/^-[0-9]+$/);
    expect(request.sessionId).toBe(result.sessionId);
    expect(result.requestId).toBe(
      `agent/${result.state.agentId}/${1_700_000_000_000}/${result.state.trajectoryId}/1`,
    );
  });

  it('缺省 contents 与 generationConfig 时回退安全默认值', () => {
    const result = buildAntigravityEnvelope({
      body: {},
      modelId: 'gemini-3-pro',
      projectId: 'proj-123',
      state: createAntigravityEnvelopeState(),
    });
    const request = result.envelope.request as Record<string, unknown>;

    expect(request.contents).toEqual([]);
    expect(request.generationConfig).toEqual({});
  });

  it('图片模型标记为 image_gen', () => {
    const result = buildAntigravityEnvelope({
      body: buildBody(),
      modelId: 'imagen-4',
      projectId: 'proj-123',
      state: createAntigravityEnvelopeState(),
      isImageModel: true,
    });

    expect(result.envelope.requestType).toBe('image_gen');
  });
});

describe('buildAntigravityEnvelope 会话状态', () => {
  it('按轮次递增 step 与 request_id，且 labels 按字母序排列', () => {
    const state = createAntigravityEnvelopeState();
    const first = buildAntigravityEnvelope({
      body: buildBody(),
      modelId: 'gemini-3-pro',
      projectId: 'proj-123',
      state,
    });
    const firstLabels = readLabels(first.envelope);

    expect(first.state.stepIndex).toBe(1);
    expect(firstLabels.cascade_id).toBe(first.state.agentId);
    expect(firstLabels.root_cascade_id).toBe(first.state.agentId);
    expect(firstLabels.trajectory_id).toBe(first.state.trajectoryId);
    expect(firstLabels.request_id).toBe(`${first.state.trajectoryId}-0`);
    expect(firstLabels.last_step_index).toBe('0');
    expect(firstLabels.used_claude).toBe('false');
    expect(firstLabels.used_claude_conservative).toBe('false');
    expect(firstLabels.used_non_gemini_model).toBe('false');
    expect(Object.keys(firstLabels)).toEqual([...Object.keys(firstLabels)].sort());

    const second = buildAntigravityEnvelope({
      body: {
        ...buildBody(),
        contents: [
          { role: 'user', parts: [{ text: 'a' }] },
          { role: 'model', parts: [{ text: 'b' }] },
          { role: 'user', parts: [{ text: 'c' }] },
        ],
      },
      modelId: 'gemini-3-pro',
      projectId: 'proj-123',
      state: first.state,
    });
    const secondLabels = readLabels(second.envelope);

    expect(second.requestId.endsWith('/3')).toBe(true);
    expect(secondLabels.request_id).toBe(`${first.state.trajectoryId}-1`);
    expect(secondLabels.last_step_index).toBe('2');

    // info 上下文被压缩后 step 不得回退
    const third = buildAntigravityEnvelope({
      body: buildBody(),
      modelId: 'gemini-3-pro',
      projectId: 'proj-123',
      state: second.state,
    });

    expect(third.requestId.endsWith('/4')).toBe(true);
    expect(readLabels(third.envelope).last_step_index).toBe('3');
  });

  it('Claude 模型标记为非 Gemini 用量', () => {
    const result = buildAntigravityEnvelope({
      body: buildBody(),
      modelId: 'claude-sonnet-4-6',
      projectId: 'proj-123',
      state: createAntigravityEnvelopeState(),
      isClaudeModel: true,
    });
    const labels = readLabels(result.envelope);

    expect(labels.used_claude).toBe('true');
    expect(labels.used_claude_conservative).toBe('true');
    expect(labels.used_non_gemini_model).toBe('true');
  });

  it('存在上一轮响应 id 时写入 last_execution_id', () => {
    const state = { ...createAntigravityEnvelopeState(), lastExecutionId: 'resp-42' };
    const result = buildAntigravityEnvelope({
      body: buildBody(),
      modelId: 'gemini-3-pro',
      projectId: 'proj-123',
      state,
    });

    expect(readLabels(result.envelope).last_execution_id).toBe('resp-42');
  });
});
