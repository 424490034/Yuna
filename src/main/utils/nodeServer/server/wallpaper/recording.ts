import { LogicFuncProps } from '../../router';
import {
  RecordingConfigQueryRequest,
  RecordingConfigUpdateRequest,
  RecordingHistoryCreateRequest,
  RecordingHistoryDeleteRequest,
  RecordingHistoryQueryRequest,
} from '../../types/wallpaper/recording';
import { RecordingStore } from '../../store/wallpaper/recording';

export type RecordingConfigQueryResponse = Awaited<ReturnType<typeof RecordingStore.queryConfig>>;
export type RecordingConfigUpdateResponse = Awaited<ReturnType<typeof RecordingStore.updateConfig>>;
export type RecordingHistoryQueryResponse = Awaited<ReturnType<typeof RecordingStore.queryHistory>>;
export type RecordingHistoryCreateResponse = Awaited<ReturnType<typeof RecordingStore.createHistory>>;
export type RecordingHistoryDeleteResponse = { success: boolean };

type RecordingConfigQueryProps = LogicFuncProps<
  RecordingConfigQueryResponse,
  RecordingConfigQueryRequest
>;

type RecordingConfigUpdateProps = LogicFuncProps<
  RecordingConfigUpdateResponse,
  RecordingConfigUpdateRequest
>;

type RecordingHistoryQueryProps = LogicFuncProps<
  RecordingHistoryQueryResponse,
  RecordingHistoryQueryRequest
>;

type RecordingHistoryCreateProps = LogicFuncProps<
  RecordingHistoryCreateResponse,
  RecordingHistoryCreateRequest
>;

type RecordingHistoryDeleteProps = LogicFuncProps<
  RecordingHistoryDeleteResponse,
  RecordingHistoryDeleteRequest
>;

export const queryConfig = async (_: RecordingConfigQueryProps) => {
  return {
    data: await RecordingStore.queryConfig(),
  };
};

export const updateConfig = async (requestData: RecordingConfigUpdateProps) => {
  const {
    requestBody: { body },
  } = requestData;

  return {
    data: await RecordingStore.updateConfig(body.data),
  };
};

export const queryHistory = async (requestData: RecordingHistoryQueryProps) => {
  const {
    requestBody: {
      body: { page, pageSize },
    },
  } = requestData;

  const data = await RecordingStore.queryHistory(page, pageSize);

  return {
    data,
  };
};

export const createHistory = async (requestData: RecordingHistoryCreateProps) => {
  const {
    requestBody: { body },
  } = requestData;

  return {
    data: await RecordingStore.createHistory(body.data),
  };
};

export const deleteHistory = async (requestData: RecordingHistoryDeleteProps) => {
  const {
    requestBody: {
      body: { id },
    },
  } = requestData;

  await RecordingStore.deleteHistory(id);

  return { success: true };
};
