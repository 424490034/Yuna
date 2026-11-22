// info 轮次结束接线单测：停驻/结束的编码解码与收尾布尔输入
import {
  buildLoopEndWire,
  fromWireLoopEvent,
  toWireLoopEvent,
  type LoopEndEvent,
  type LoopPauseEvent,
} from '../loopEndWireCore';

describe('loopEndWireCore', () => {
  it('停驻编码为非终态 agent_end 并保留 await 标记', () => {
    const pause: LoopPauseEvent = {
      type: 'agent_pause',
      messages: ['m1'],
      yielded: false,
      awaiting: true,
    };
    expect(toWireLoopEvent(pause)).toEqual({
      type: 'agent_end',
      messages: ['m1'],
      isTerminal: false,
      yielded: false,
      awaitingAsyncWork: true,
    });
  });

  it('停驻但无外部工作时省略 await 标记', () => {
    const wire = toWireLoopEvent({
      type: 'agent_pause',
      messages: [],
      yielded: true,
      awaiting: false,
    });
    expect(wire.isTerminal).toBe(false);
    expect('awaitingAsyncWork' in wire).toBe(false);
  });

  it('整轮结束编码为终态 agent_end', () => {
    expect(
      toWireLoopEvent({ type: 'agent_end', messages: ['done'] }),
    ).toEqual({
      type: 'agent_end',
      messages: ['done'],
      isTerminal: true,
      yielded: true,
    });
  });

  it('线缆停驻解码回 agent_pause', () => {
    expect(
      fromWireLoopEvent({
        type: 'agent_end',
        messages: [],
        isTerminal: false,
        yielded: false,
        awaitingAsyncWork: true,
      }),
    ).toEqual({
      type: 'agent_pause',
      messages: [],
      yielded: false,
      awaiting: true,
    });
  });

  it('线缆终态解码回 agent_end', () => {
    expect(
      fromWireLoopEvent({
        type: 'agent_end',
        messages: ['x'],
        isTerminal: true,
        yielded: true,
      }),
    ).toEqual({ type: 'agent_end', messages: ['x'] });
  });

  it('旧对端缺少 isTerminal 标记时按整轮结束处理', () => {
    const legacy: LoopEndEvent = { type: 'agent_end', messages: [] };
    expect(fromWireLoopEvent(legacy)).toEqual({ type: 'agent_end', messages: [] });
  });

  it('编码解码往返保持停驻语义', () => {
    const pause: LoopPauseEvent = {
      type: 'agent_pause',
      messages: ['m'],
      yielded: true,
      awaiting: true,
    };
    expect(fromWireLoopEvent(toWireLoopEvent(pause))).toEqual(pause);
  });

  it('收尾布尔输入：有外部待办即停驻，否则整轮结束', () => {
    expect(buildLoopEndWire({ awaitingAsyncWork: true }).isTerminal).toBe(false);
    expect(buildLoopEndWire({ awaitingAsyncWork: false })).toEqual({
      type: 'agent_end',
      messages: [],
      isTerminal: true,
      yielded: true,
    });
  });
});
