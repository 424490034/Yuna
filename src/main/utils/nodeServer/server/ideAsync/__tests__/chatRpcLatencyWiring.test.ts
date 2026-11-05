// info chatRpc 耗时打点接线契约：源码级断言，防插入点被后续重构悄悄移除
import fs from 'node:fs';
import path from 'node:path';

// info 读取 chatRpc 源码（相对当前测试目录）
const chatRpcSource = fs.readFileSync(path.resolve(__dirname, '../chatRpc.ts'), 'utf8');
// info 读取 ideChatService 源码（相对当前测试目录上溯到 utils/aiRuntime）
const ideChatSource = fs.readFileSync(
  path.resolve(__dirname, '../../../../aiRuntime/ide/chat/ideChatService.ts'),
  'utf8',
);

describe('chatRpc 耗时打点接线', () => {
  it('startChatSend 创建采集器并包住 entry/persistUser/dispatch', () => {
    // info 采集器创建与 wrapper 调用
    expect(chatRpcSource).toContain('createTurnLatencyCollector');
    expect(chatRpcSource).toContain('startChatSendCore(yunaWinId, payload, collector)');
    // info 三段阶段名
    expect(chatRpcSource).toContain("send.entry");
    expect(chatRpcSource).toContain("send.persistUser");
    expect(chatRpcSource).toContain("send.dispatch");
  });

  it('dispatchTurn 把采集器透传给 runIdeChatTurn', () => {
    // info 可选参数与 options 透传
    expect(chatRpcSource).toContain('latencyCollector?: TurnLatencyCollector');
    expect(chatRpcSource).toContain('...(latencyCollector ? { latencyCollector } : {})');
  });

  it('IdeChatTurnOptions 暴露 latencyCollector', () => {
    // info 跨层类型字段
    expect(ideChatSource).toContain('latencyCollector?: TurnLatencyCollector');
  });
});
