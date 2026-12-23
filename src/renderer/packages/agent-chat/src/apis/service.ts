/**
 * service.ts — 常驻服务面板的 API hooks（经 nodeServer POST 通道访问）。
 *
 * 只做数据通道：列举 / 状态 / 日志 / 停止 / 重启。
 */

import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 常驻服务条目（渲染层视图模型） */
export interface ServiceListItemView {
  /** 服务名 */
  name: string;
  /** 运行状态 */
  state: string;
  /** 生命周期模式 */
  mode: 'session' | 'persist' | 'detached';
  /** 进程标识 */
  pid: number | null;
  /** 启动时刻 */
  startedAt: number;
  /** 是否已就绪 */
  ready: boolean;
}

/** 常驻服务面板的响应形状 */
export interface ServiceListResponse {
  /** 成功标记 */
  ok: boolean;
  /** 错误原因（失败时） */
  error?: string;
  /** 能力开关是否启用（能力查询时） */
  enabled?: boolean;
  /** 服务条目（列举时） */
  services?: ServiceListItemView[];
  /** 状态文案（状态/停止/重启时） */
  statusText?: string;
  /** 日志正文（读日志时） */
  text?: string;
}

/** 常驻服务请求体 */
export interface ServiceRpcBody {
	/** 动作名 */
	action: string;
	/** 动作参数 */
	args?: unknown[];
	/** 窗口标识（决定工作区根） */
	yunaWinId?: string;
}

/**
 * 读取当前窗口标识（决定服务端解析的工作区根）。
 * @returns 窗口标识
 */
function readYunaWinId(): string {
	if (typeof window === 'undefined') {
		return '';
	}
	return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
}

/** 构造常驻服务请求体（补齐窗口标识） */
function buildServiceBody(action: string, args: unknown[] = []): ServiceRpcBody {
	return { action, args, yunaWinId: readYunaWinId() };
}

/** 列举常驻服务 */
export const useListServices = () =>
	useRequest<ServiceListResponse, ServiceRpcBody>(
		{
			url: NodeIPCServerUrl.IdeServiceRpc,
			method: 'post',
		},
		{ manual: true },
	);

/** 读取常驻服务日志 */
export const useReadServiceLogs = () =>
	useRequest<ServiceListResponse, ServiceRpcBody>(
		{
			url: NodeIPCServerUrl.IdeServiceRpc,
			method: 'post',
		},
		{ manual: true },
	);

/** 停止常驻服务 */
export const useStopService = () =>
	useRequest<ServiceListResponse, ServiceRpcBody>(
		{
			url: NodeIPCServerUrl.IdeServiceRpc,
			method: 'post',
		},
		{ manual: true },
	);

/** 重启常驻服务 */
export const useRestartService = () =>
	useRequest<ServiceListResponse, ServiceRpcBody>(
		{
			url: NodeIPCServerUrl.IdeServiceRpc,
			method: 'post',
		},
		{ manual: true },
	);

export { buildServiceBody };
