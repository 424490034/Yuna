// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/onebotRiskGate.test.ts
// info OneBot 风险确认门槛持久化测试：写读回环 + HTTP handler 出参形状

import {
  onebotRiskAcknowledge,
  onebotRiskState,
  readRiskAcknowledged,
  writeRiskAcknowledged,
} from '../onebotRiskGate';
import { StoreStorageKey } from '../../../../../../../consts';

describe('onebotRiskGate 读写回环', () => {
  it('默认未确认（false）', () => {
    writeRiskAcknowledged(false);
    expect(readRiskAcknowledged()).toBe(false);
  });

  it('写入 true 后读到 true', () => {
    writeRiskAcknowledged(true);
    expect(readRiskAcknowledged()).toBe(true);
    writeRiskAcknowledged(false);
  });

  it('store key 使用 OnebotRiskAck 枚举', () => {
    expect(StoreStorageKey.OnebotRiskAck).toBe('ONEBOT_RISK_ACK');
  });
});

describe('onebot 风险 HTTP handler', () => {
  it('state 返回当前标记', async () => {
    writeRiskAcknowledged(true);
    const result = await onebotRiskState({ data: {} });
    expect(result).toEqual({ success: true, riskAcknowledged: true });
    writeRiskAcknowledged(false);
  });

  it('acknowledge 写入并返回新值', async () => {
    const result = await onebotRiskAcknowledge({
      requestBody: { body: { acknowledged: true } },
    });
    expect(result.success).toBe(true);
    expect(readRiskAcknowledged()).toBe(true);
    writeRiskAcknowledged(false);
  });
});
