/**
 * actions 收敛集成测试（task 8：endSession 真实收敛 + 检查点落盘 + 失败降级）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的 2 个用例面：
 * - endSession 走真实收敛：mock BriefDeps.generate → brief-ready 广播 + checkpoint 落盘（tmp）+ checkpointPath 非空
 * - checkpoint 失败 → error(checkpoint-error) 广播 + brief-ready 照常（checkpointPath 留 ''）
 */

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DiscussionEvent } from '../../../../../../../shared/ide/discussionSettings';
import { discussionEventBus } from '../discussionEventBus';
import { DiscussionSessionCore } from '../discussionSessionCore';
import { briefDepsRef } from '../brief';
import type { DiscussionThreadBridge } from '../discussionThreadBridge';

/** mock STT 转写 */
const mockTranscribe = jest.fn();
/** mock TTS 合成绑定 */
const mockSynthesize = jest.fn();
/** mock 收敛生成 */
const mockGenerate = jest.fn();

// info mock 源头模块：核心构造默认值引用它们（工厂只建闭包不读变量，规避 TDZ）
jest.mock('../sttEngines', () => ({
  transcribeSegment: (...args: unknown[]) => mockTranscribe(...args),
}));
jest.mock('../chatDeps', () => ({
  defaultDiscussionTurnDeps: {
    streamText: jest.fn(),
    generateOnce: jest.fn(),
    getModelLabel: () => 'mock-model',
  },
}));
jest.mock('../ttsEngines', () => ({
  synthesizeSentence: (...args: unknown[]) => mockSynthesize(...args),
}));

/** 8 节 LLM 输出样例 */
const LLM_OUTPUT = [
  '### 1. 目标与边界（Human Frame）',
  '- 目标',
  '### 2. 根问题（Root Question）',
  '根问题',
  '### 3. 用户已明确（User Decisions）',
  '保留进度',
  '### 4. 当前理解（Current Understanding）',
  '队列缓冲',
  '### 5. 候选方案（Options）',
  '- 方案',
  '### 6. 风险与否定项（Risks & Rejected）',
  '未提取',
  '### 7. 建议与下一步（Advice & Next Steps）',
  '- 原型',
  '### 8. 待澄清（Open Questions）',
  '超时',
].join('\n');

/** 构造被测核心（注入 mock 依赖 + 经总线收集广播事件；同步伪桥规避建桥失败广播） */
function makeCore(): { core: DiscussionSessionCore; events: DiscussionEvent[] } {
  const events: DiscussionEvent[] = [];
  const fakeBridge: DiscussionThreadBridge = {
    threadId: 'thread-converge',
    sendTurn: () => Promise.resolve(''),
    sendConverge: () => Promise.resolve(''),
    abort: () => Promise.resolve(),
    dispose: () => undefined,
  };
  const core = new DiscussionSessionCore({
    transcribe: mockTranscribe,
    synthesize: mockSynthesize,
    now: () => Date.now(),
    bridgeDeps: { createBridgeSync: () => fakeBridge },
  });
  discussionEventBus.subscribe((evt) => {
    events.push(evt);
  });
  return { core, events };
}

beforeEach(() => {
  discussionEventBus.resetListeners();
  mockTranscribe.mockReset();
  mockSynthesize.mockReset();
  mockGenerate.mockReset();
});

describe('endSession 真实收敛（task 8）', () => {
  /** 每用例独立 tmp 根，用后清理 */
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'yuna-actions-test-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
    // info 恢复注入引用为默认（防用例间泄漏）
    briefDepsRef.workspaceRootOverride = undefined;
    briefDepsRef.generateOverride = undefined;
  });

  it('endSession 走真实收敛：brief-ready + checkpoint 落盘 + checkpointPath 非空', async () => {
    mockGenerate.mockResolvedValue(LLM_OUTPUT);
    briefDepsRef.generateOverride = mockGenerate;
    briefDepsRef.workspaceRootOverride = root;

    const { core, events } = makeCore();
    const { sessionId } = core.start();
    // info 塞一条用户消息进入历史
    const internals = core as unknown as { sessions: Map<string, { messages: unknown[] }> };
    internals.sessions.get(sessionId)!.messages.push({ id: 'u1', role: 'user', kind: 'text', text: '讨论导出' });

    const brief = await core.endSession(sessionId);

    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');
    expect(brief.markdown).toContain(LLM_OUTPUT);
    expect(brief.checkpointPath).not.toBe('');
    expect(brief.checkpointPath.replace(/\\/g, '/')).toContain('.yuna/discussions/');
    // info brief-ready 广播含同一 brief
    const ready = events.find((e): e is Extract<DiscussionEvent, { type: 'brief-ready' }> => e.type === 'brief-ready');
    expect(ready?.brief).toBe(brief);
    // info 检查点三文件落盘（相对路径换算到注入根下读取）
    const absDir = path.join(root, ...brief.checkpointPath.split('/'));
    const meta = JSON.parse(await readFile(path.join(absDir, 'meta.json'), 'utf-8')) as Record<string, unknown>;
    expect(meta.sessionId).toBe(sessionId);
    expect(await readFile(path.join(absDir, 'brief.md'), 'utf-8')).toBe(brief.markdown);
    // info 无 checkpoint-error 广播
    expect(events.some((e) => e.type === 'error')).toBe(false);
  });

  it('checkpoint 失败：error(checkpoint-error) 广播 + brief-ready 照常且 checkpointPath 留空', async () => {
    mockGenerate.mockResolvedValue(LLM_OUTPUT);
    briefDepsRef.generateOverride = mockGenerate;
    // info 指向文件作为根：mkdir 必失败
    briefDepsRef.workspaceRootOverride = path.join(root, 'not-a-dir.txt');
    await (await import('node:fs/promises')).writeFile(briefDepsRef.workspaceRootOverride, 'x');

    const { core, events } = makeCore();
    const { sessionId } = core.start();

    const brief = await core.endSession(sessionId);

    // info brief 照常产出并广播
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');
    expect(brief.markdown).toContain(LLM_OUTPUT);
    const ready = events.find((e): e is Extract<DiscussionEvent, { type: 'brief-ready' }> => e.type === 'brief-ready');
    expect(ready?.brief).toBe(brief);
    // info checkpoint 失败被降级：error 广播 code=checkpoint-error，路径留空
    const err = events.find((e): e is Extract<DiscussionEvent, { type: 'error' }> => e.type === 'error');
    expect(err?.code).toBe('checkpoint-error');
    expect(brief.checkpointPath).toBe('');
  });
});
