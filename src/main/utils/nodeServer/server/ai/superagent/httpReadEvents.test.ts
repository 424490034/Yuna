// info 引擎事件投影单测：领域事件 → 契约 DTO 纯函数覆盖
// info 本测试只用纯投影函数：屏蔽 runtime / 模型目录源的 electron 依赖链

jest.mock('../../../../aiRuntime/superagent/runtime', () => ({
  getSuperAgentRuntime: jest.fn(),
}));
jest.mock('../../../../aiRuntime/superagent/modelCatalogSource', () => ({
  readIdeModelCatalogItems: jest.fn(() => []),
}));

import { toEngineEventDto } from './httpRead';
import type { HeadlessEvent } from '../../../../aiRuntime/superagent/eventsCore';

describe('toEngineEventDto', () => {
  it('透传 seq/kind/subject/payload/at，不做任何加工', () => {
    const event: HeadlessEvent = {
      seq: 42,
      kind: 'ticket-created',
      subject: 'tk-1',
      payload: { title: '修复登录', strength: 'explicit' },
      at: 1735700000000,
    };
    expect(toEngineEventDto(event)).toEqual(event);
  });

  it('空载荷保留为空对象（不伪造字段）', () => {
    const event: HeadlessEvent = {
      seq: 43,
      kind: 'trigger-received',
      subject: 'trg-1',
      payload: {},
      at: 1735700000001,
    };
    const dto = toEngineEventDto(event);
    expect(dto.payload).toEqual({});
    expect(dto.kind).toBe('trigger-received');
  });
});
