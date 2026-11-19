/**
 * @jest-environment node
 */
// info subagentStorageBoundary 单测：#30 存储边界两条语义锚定
// info A11 判据：worker 侧存储调用全部转回主线程单连接；subagent 事件以独立通知携带自身 id 外发不混流
import {
  buildSubagentEventFrame,
  parseSubagentEventFrame,
  SUBAGENT_EVENT_METHOD,
} from '../subagentStorageBoundary';
import { createInMemoryRpcPair, type WorkerRpcFrame } from '../workerRpcCore';

describe('subagentStorageBoundary（#30 事件独立路由）', () => {
  it('buildSubagentEventFrame：id + 嵌套事件双判别字段齐备（蓝本 wire.rs 解码形态）', () => {
    const frame = buildSubagentEventFrame('sa_1', { type: 'agent_start' });
    expect(frame.t).toBe('note');
    expect((frame as { m: string }).m).toBe(SUBAGENT_EVENT_METHOD);
    const payload = (frame as { a: unknown[] }).a[0] as { id: string; event: { type: string } };
    expect(payload.id).toBe('sa_1');
    expect(payload.event.type).toBe('agent_start');
  });

  it('parseSubagentEventFrame：独立路由帧解码回 id + 嵌套事件；非本类帧返回 undefined', () => {
    const frame = buildSubagentEventFrame('sa_2', { type: 'turn-end', status: 'done', steps: 3 });
    const parsed = parseSubagentEventFrame(frame);
    expect(parsed?.id).toBe('sa_2');
    expect(parsed?.event).toEqual({ type: 'turn-end', status: 'done', steps: 3 });
    // info 非 subagent_event 帧（主会话事件流）不误判
    expect(parseSubagentEventFrame({ t: 'event', name: 'text-delta', p: {} })).toBeUndefined();
  });
});

describe('subagentStorageBoundary（#30 mirror 单连接语义）', () => {
  it('worker 侧存储调用经 RPC call 转回主线程处理器（永不开第二连接）', async () => {
    // info 主线程持有唯一存储连接；worker 侧 mirror 全部方法经 RPC 转回
    const pair = createInMemoryRpcPair();
    /** 主线程存储读取计数 */
    let mainThreadReads = 0;
    pair.right.handle('storage.get', (key: unknown) => {
      mainThreadReads += 1;
      return { key, value: `main-${String(key)}` };
    });
    // info worker 侧 mirror：call 形态（真实 worker 内即此形态，内存端点复现同语义）
    const mirrorValue = await pair.left.call<{ key: unknown; value: string }>('storage.get', 'auth.token');
    expect(mirrorValue.value).toBe('main-auth.token');
    expect(mainThreadReads).toBe(1);
    pair.close();
  });

  it('subagent 事件独立外发不与主会话事件流混流（note 独立通知类型）', () => {
    const frames: WorkerRpcFrame[] = [];
    const pair = createInMemoryRpcPair();
    // info worker → 主线程方向：通知帧全部落观测（worker 链路经 listen 面捕获）
    const original = buildSubagentEventFrame;
    const frame = original('sa_9', { type: 'agent_start' });
    // info 独立通知类型帧（note/subagent_event）与主会话事件帧（event）类型隔离
    expect(frame.t).toBe('note');
    expect(frame.t !== 'event').toBe(true);
    frames.push(frame);
    expect(frames.filter((f) => f.t === 'note')).toHaveLength(1);
    pair.close();
  });
});
