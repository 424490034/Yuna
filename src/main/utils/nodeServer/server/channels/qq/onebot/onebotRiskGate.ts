// src/main/utils/nodeServer/server/channels/qq/onebot/onebotRiskGate.ts
// info OneBot 风险确认门槛持久化：electron-store 单键读写 + nodeServer HTTP handler

import { store } from '../../../../store/basicsModel';
import { StoreStorageKey } from '../../../../../../consts';

// info 读取风险确认标记（缺省 false）
export function readRiskAcknowledged(): boolean {
  return store.get<boolean>(StoreStorageKey.OnebotRiskAck) === true;
}

// info 写入风险确认标记
export function writeRiskAcknowledged(value: boolean): void {
  store.set(StoreStorageKey.OnebotRiskAck, value);
}

// info 风险确认状态查询 handler（POST）
export const onebotRiskState = async (_params: {
  data: Record<string, unknown>;
}): Promise<{ success: boolean; riskAcknowledged: boolean }> => {
  return { success: true, riskAcknowledged: readRiskAcknowledged() };
};

// info 风险确认写入 handler（POST：requestBody.body.acknowledged）
export const onebotRiskAcknowledge = async (params: {
  requestBody: { body: { acknowledged: boolean } };
}): Promise<{ success: boolean; riskAcknowledged: boolean }> => {
  const acknowledged = params.requestBody.body.acknowledged === true;
  writeRiskAcknowledged(acknowledged);
  return { success: true, riskAcknowledged: acknowledged };
};
