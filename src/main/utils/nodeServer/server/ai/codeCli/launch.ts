// info 编码 CLI 启动 handler（三平台终端唤起 + env 注入）

import type { CodeCliId, LaunchToolInput } from '../../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../shared/data/presets/codeCliTools';
import { launchTool } from '../../../../aiRuntime/codeCli/launcher';
import {
  stripModelProviderPrefix,
  resolveToolProvider,
  resolveGatewayRuntime,
  applyGatewayOverride,
  buildLaunchEnv,
  ensureToolInstalled,
} from './runtime';

// info 启动 CLI 工具（三平台终端唤起 + env 注入）
export async function launchToolHandler({
  requestBody,
}: {
  requestBody: { body: LaunchToolInput };
}): Promise<{ data: { success: boolean; message?: string } }> {
  const input = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[input.toolId as CodeCliId];
  if (!preset)
    return {
      data: { success: false, message: `未知的 CLI 工具: ${input.toolId}` },
    };
  // info 可执行文件名白名单：拒绝绕过 preset 指定任意命令，防止注入执行
  if (input.executable !== preset.executable)
    return {
      data: {
        success: false,
        message: `可执行文件名不匹配: ${input.executable}`,
      },
    };
  // info 懒安装前置：未装则自动安装（npm 全局装可达分钟级），失败时返回可读错误不拉起
  const installCheck = await ensureToolInstalled(preset);
  if (!installCheck.ok)
    return { data: { success: false, message: installCheck.message } };
  // info 登录流模式：CLI 自身登录态流程，不注入 provider/凭据，固定追加 /login（不透传用户 parameters，防注入）
  if (input.loginFlow) {
    return {
      data: await launchTool(
        { ...input, parameters: '/login', providerId: undefined, modelId: undefined },
        buildLaunchEnv(preset, null, undefined, false),
      ),
    };
  }
  const resolved = await resolveToolProvider(input.toolId, input.providerId);
  let launchResolved = resolved;
  if (input.gateway) {
    if (!input.providerId) {
      return {
        data: { success: false, message: '网关模式需要指定 providerId' },
      };
    }
    if (!resolved) {
      return {
        data: {
          success: false,
          message: `未找到 Provider 配置: ${input.providerId}`,
        },
      };
    }
    // info 网关模式也必须校验账户存在真实 apiKey，与写配置路径提示保持一致
    if (!resolved.apiKey) {
      return {
        data: {
          success: false,
          message: `Provider ${input.providerId} 未配置 API Key`,
        },
      };
    }
    const gatewayRuntime = await resolveGatewayRuntime();
    if (!gatewayRuntime) {
      return {
        data: {
          success: false,
          message: '本地网关启动失败，无法以网关模式启动',
        },
      };
    }
    launchResolved = applyGatewayOverride(
      resolved,
      gatewayRuntime,
      input.providerId,
      input.modelId,
    );
  }
  // info 非网关：modelId 可能为前端目录 id（provider/model），剥离前缀后透传，避免 ANTHROPIC_MODEL 带斜杠
  const rawModelId =
    !input.gateway && input.modelId && input.providerId
      ? stripModelProviderPrefix(input.modelId, input.providerId)
      : input.modelId;
  // info 网关模式：modelId 以地址格式传入（gemini 启动 --model 与配置文件一致）
  const launchInput: LaunchToolInput =
    input.gateway && launchResolved?.model
      ? { ...input, modelId: launchResolved.model }
      : rawModelId
        ? { ...input, modelId: rawModelId }
        : input;
  return {
    data: await launchTool(
      launchInput,
      buildLaunchEnv(
        preset,
        launchResolved,
        input.gateway ? undefined : rawModelId,
        input.gateway === true,
      ),
    ),
  };
}
