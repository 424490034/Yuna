import type { LogicFuncProps } from '../../router';
import { EdgeHistoryStore } from '../../store/edge/history';
import type {
  EdgeHistoryClearRequest,
  EdgeHistoryDeleteRequest,
  EdgeHistoryQueryRequest,
  EdgeHistoryRecordRequest,
} from '../../types/edge/history';

export type EdgeHistoryQueryResponse = Awaited<ReturnType<typeof EdgeHistoryStore.queryHistory>>;
export type EdgeHistoryRecordResponse = Awaited<ReturnType<typeof EdgeHistoryStore.recordVisit>>;
export type EdgeHistoryDeleteResponse = { success: boolean };
export type EdgeHistoryClearResponse = { success: boolean };

type EdgeHistoryQueryProps = LogicFuncProps<
  EdgeHistoryQueryResponse,
  EdgeHistoryQueryRequest
>;

type EdgeHistoryRecordProps = LogicFuncProps<
  EdgeHistoryRecordResponse,
  EdgeHistoryRecordRequest
>;

type EdgeHistoryDeleteProps = LogicFuncProps<
  EdgeHistoryDeleteResponse,
  EdgeHistoryDeleteRequest
>;

type EdgeHistoryClearProps = LogicFuncProps<
  EdgeHistoryClearResponse,
  EdgeHistoryClearRequest
>;

export const queryHistory = async (requestData: EdgeHistoryQueryProps) => {
  const {
    requestBody: { body },
  } = requestData;

  return {
    data: await EdgeHistoryStore.queryHistory(body),
  };
};

export const recordHistory = async (requestData: EdgeHistoryRecordProps) => {
  const {
    requestBody: { body },
  } = requestData;

  return {
    data: await EdgeHistoryStore.recordVisit(body),
  };
};

export const deleteHistory = async (requestData: EdgeHistoryDeleteProps) => {
  const {
    requestBody: {
      body: { historyId },
    },
  } = requestData;

  await EdgeHistoryStore.deleteHistory(historyId);

  return {
    success: true,
  };
};

export const clearHistory = async (_: EdgeHistoryClearProps) => {
  await EdgeHistoryStore.clearHistory();

  return {
    success: true,
  };
};
