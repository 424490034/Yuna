// info 编码 CLI 托管服务 API hooks（DSH/Hermes 启停与状态轮询 + 系统浏览器打开外部链接）
// info 与 codeCli.ts 的 store 族互补：本文件仅覆盖托管服务与浏览器路由，避免重复定义
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type {
  DeepSeekHarnessStartInput,
  DeepSeekHarnessStatusResult,
  HermesDashboardStatusResult,
} from '../vendor/shared/types/codeCli';

// info 启动 DeepSeek Harness（gateway/direct 模式）
export const useStartDeepSeekHarness = () =>
  useRequest<
    { data: { success: boolean; url?: string; message?: string } },
    DeepSeekHarnessStartInput
  >(
    {
      url: NodeIPCServerUrl.CodeCliDeepSeekHarnessStart,
      method: 'post',
    },
    { manual: true },
  );

// info 停止 DeepSeek Harness
export const useStopDeepSeekHarness = () =>
  useRequest<{ data: { ok: boolean } }, undefined>(
    {
      url: NodeIPCServerUrl.CodeCliDeepSeekHarnessStop,
      method: 'post',
    },
    { manual: true },
  );

// info 查询 DeepSeek Harness 状态（轮询用）
export const useGetDeepSeekHarnessStatus = () =>
  useRequest<{ data: DeepSeekHarnessStatusResult }, undefined>(
    {
      url: NodeIPCServerUrl.CodeCliDeepSeekHarnessGetStatus,
      method: 'post',
    },
    { manual: true },
  );

// info 启动 Hermes Dashboard（读取 ~/.hermes 默认配置）
export const useStartHermesDashboard = () =>
  useRequest<
    {
      data: {
        success: boolean;
        url?: string;
        reason?: string;
        message?: string;
      };
    },
    undefined
  >(
    {
      url: NodeIPCServerUrl.CodeCliHermesDashboardStart,
      method: 'post',
    },
    { manual: true },
  );

// info 停止 Hermes Dashboard
export const useStopHermesDashboard = () =>
  useRequest<{ data: { ok: boolean } }, undefined>(
    {
      url: NodeIPCServerUrl.CodeCliHermesDashboardStop,
      method: 'post',
    },
    { manual: true },
  );

// info 查询 Hermes Dashboard 状态（轮询用）
export const useGetHermesDashboardStatus = () =>
  useRequest<{ data: HermesDashboardStatusResult }, undefined>(
    {
      url: NodeIPCServerUrl.CodeCliHermesDashboardGetStatus,
      method: 'post',
    },
    { manual: true },
  );

// info 系统默认浏览器打开外部链接（DSH/Hermes Web UI）
export const useOpenExternal = () =>
  useRequest<{ data: { success: boolean; error?: string } }, { url: string }>(
    {
      url: NodeIPCServerUrl.OpenClawWebBrowserOpenExternal,
      method: 'post',
    },
    { manual: true },
  );
