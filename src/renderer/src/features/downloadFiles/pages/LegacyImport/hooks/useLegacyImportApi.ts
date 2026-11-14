import { useRequest } from '../../../../../hooks/useRequest';
import { LEGACY_IMPORT_ROUTES } from '../../../../../../../main/utils/nodeServer/server/aria2/legacyImport/routes';
import type {
  LegacyDetectResult,
  LegacyImportPreview,
  LegacyImportReport,
  LegacyImportSource,
} from '../types';

/** 来源识别请求 */
interface DetectRequest {
  /** 候选路径 */
  paths?: string[];
  /** 单个路径 */
  dataPath?: string;
}

/** 添加来源请求 */
interface AddSourceRequest {
  /** 来源目录 */
  dataPath: string;
}

/** 扫描请求 */
interface ScanRequest {
  /** 来源句柄 */
  sourceHandle: string;
}

/** 提交请求 */
interface CommitRequest {
  /** 预览标识 */
  previewId: string;
  /** 选中条目 */
  itemIds: string[];
}

/** 运行请求 */
interface RunRequest {
  /** 运行标识 */
  runId: string;
}

/** 激活请求 */
interface ActivateRequest {
  /** 任务 GID */
  taskId: string;
}

/** 激活响应 */
export interface ActivateResponse {
  /** 任务 GID */
  taskId: string;
  /** 激活状态 */
  activation: 'inactive' | 'active';
}

/** 迁移接口集合 */
export interface LegacyImportApi {
  /** 识别来源 */
  detect: ReturnType<typeof useDetect>;
  /** 添加来源 */
  addSource: ReturnType<typeof useAddSource>;
  /** 扫描来源 */
  scan: ReturnType<typeof useScan>;
  /** 提交迁移 */
  commit: ReturnType<typeof useCommit>;
  /** 查询报告 */
  report: ReturnType<typeof useReport>;
  /** 取消运行 */
  cancel: ReturnType<typeof useCancel>;
  /** 激活任务 */
  activate: ReturnType<typeof useActivate>;
}

/**
 * 来源识别
 * @returns 请求句柄
 */
const useDetect = () =>
  useRequest<LegacyDetectResult, DetectRequest>(
    {
      url: LEGACY_IMPORT_ROUTES.detect,
      method: 'post',
      data: {},
    },
    { manual: true },
  );

/**
 * 添加来源
 * @returns 请求句柄
 */
const useAddSource = () =>
  useRequest<LegacyImportSource, AddSourceRequest>(
    {
      url: LEGACY_IMPORT_ROUTES.addSource,
      method: 'post',
      data: { dataPath: '' },
    },
    { manual: true },
  );

/**
 * 扫描来源
 * @returns 请求句柄
 */
const useScan = () =>
  useRequest<LegacyImportPreview, ScanRequest>(
    {
      url: LEGACY_IMPORT_ROUTES.scan,
      method: 'post',
      data: { sourceHandle: '' },
    },
    { manual: true },
  );

/**
 * 提交迁移
 * @returns 请求句柄
 */
const useCommit = () =>
  useRequest<LegacyImportReport, CommitRequest>(
    {
      url: LEGACY_IMPORT_ROUTES.commit,
      method: 'post',
      data: { previewId: '', itemIds: [] },
    },
    { manual: true },
  );

/**
 * 查询报告
 * @returns 请求句柄
 */
const useReport = () =>
  useRequest<LegacyImportReport, RunRequest>(
    {
      url: LEGACY_IMPORT_ROUTES.report,
      method: 'post',
      data: { runId: '' },
    },
    { manual: true },
  );

/**
 * 取消运行
 * @returns 请求句柄
 */
const useCancel = () =>
  useRequest<LegacyImportReport, RunRequest>(
    {
      url: LEGACY_IMPORT_ROUTES.cancel,
      method: 'post',
      data: { runId: '' },
    },
    { manual: true },
  );

/**
 * 激活任务
 * @returns 请求句柄
 */
const useActivate = () =>
  useRequest<ActivateResponse, ActivateRequest>(
    {
      url: LEGACY_IMPORT_ROUTES.activate,
      method: 'post',
      data: { taskId: '' },
    },
    { manual: true },
  );

/**
 * 迁移接口 Hook
 * @returns 接口集合
 */
export const useLegacyImportApi = (): LegacyImportApi => ({
  detect: useDetect(),
  addSource: useAddSource(),
  scan: useScan(),
  commit: useCommit(),
  report: useReport(),
  cancel: useCancel(),
  activate: useActivate(),
});
