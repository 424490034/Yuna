// info 编码 CLI 启动 handler（三平台终端唤起 + env 注入）

import type {
  CodeCliId,
  LaunchToolInput,
  ResolvedProviderConfig,
} from '../../../../../../shared/types/codeCli';
import {
  CodeCli,
  CLI_OWN_LOGIN_PROVIDER_ID,
  PROVIDERLESS_CLI_TOOLS,
} from '../../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../shared/data/presets/codeCliTools';
import { TOOL_NAME_RE } from '../../../../../../shared/data/presets/binaryTools';
import { launchTool } from '../../../../aiRuntime/codeCli/launcher';
import { prepareAntigravityLaunch } from '../../../../aiRuntime/codeCli/antigravity';
import { isShellSafeModelId } from '../../../../aiRuntime/codeCli/shellQuote';
import {
  stripModelProviderPrefix,
  resolveToolProvider,
  resolveGatewayRuntime,
  applyGatewayOverride,
  buildLaunchEnv,
  ensureToolInstalled,
} from './runtime';
import { resolveConfiguredGatewayRuntime } from '../../../../aiRuntime/gateway/localGateway/localGatewayConfiguredRuntime';
import { isGatewayProtocolCompatibleWithCli } from '../../../../../../shared/ide/codeCliGatewayProtocols';

// info 启动 CLI 工具（三平台终端唤起 + env 注入）
export async function launchToolHandler({
  requestBody,
}: {
  requestBody: { body: LaunchToolInput };
}): Promise<{ data: { success: boolean; message?: string } }> {
  const input = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[input.toolId as CodeCliId];
  // info 自定义工具（非 preset）：toolId 即 customDef.name（前端 selectedCliTool），
  // info 校验 executable 与 toolId 一致防注入；同时拒绝既非 preset 也非合法自定义 name 的未知工具名
  if (!preset) {
    if (input.executable !== input.toolId)
      return {
        data: {
          success: false,
          message: `可执行文件名不匹配: ${input.executable}`,
        },
      };
    if (!TOOL_NAME_RE.test(input.toolId))
      return {
        data: { success: false, message: `未知的 CLI 工具: ${input.toolId}` },
      };
  }
  // info 可执行文件名白名单：拒绝绕过 preset 指定任意命令，防止注入执行（preset 分支保留原校验）
  if (preset && input.executable !== preset.executable)
    return {
      data: {
        success: false,
        message: `可执行文件名不匹配: ${input.executable}`,
      },
    };
  // info DSH/Hermes 不走终端启动：分别经 deepseek-harness / hermes_dashboard 托管服务拉起，这里防御性拦截
  if (input.toolId === CodeCli.DEEPSEEK_HARNESS) {
    return {
      data: {
        success: false,
        message: 'DeepSeek Harness 通过 Web UI 启动，请使用面板中的启动按钮',
      },
    };
  }
  if (input.toolId === CodeCli.HERMES) {
    return {
      data: {
        success: false,
        message: 'Hermes 通过 Web Dashboard 启动，请使用面板中的启动按钮',
      },
    };
  }
  // info 懒安装前置：未装则自动安装（npm 全局装可达分钟级），失败时返回可读错误不拉起
  // info 自定义工具 executable fallback = name（ensureToolInstalled 内 probeSystemExecutable(name)）
  const installCheck = await ensureToolInstalled(input.toolId, preset?.executable);
  if (!installCheck.ok)
    return { data: { success: false, message: installCheck.message } };
  // info 判定来源：系统 PATH 命中时不注入平台隔离 env（availability.source=system 语义）
  // info ensureToolInstalled 已按托管优先判定 source（双装时托管版优先），此处直接复用不重复探测
  const isSystemInstall = installCheck.source === 'system';
  // info 系统安装：用探测到的绝对路径启动（npm 全局安装产物为 .cmd/.bat shim，裸名启动会因
  // info cmd 对显式扩展名不做 PATHEXT 回退而报 not recognized）；managed 安装保持裸名走 mise shims
  const baseInput: LaunchToolInput =
    isSystemInstall && installCheck.systemPath
      ? { ...input, executable: installCheck.systemPath }
      : input;
  // info 登录流模式：CLI 自身登录态流程，不注入 provider/凭据（不透传用户 parameters，防注入）
  if (input.loginFlow) {
    // info 登录参数按工具区分：copilot 的登录是子命令（copilot login），
    // info claude/qoder 等接受 /login flag，统一在此映射
    const loginParam =
      input.toolId === CodeCli.GITHUB_COPILOT_CLI ? 'login' : '/login';
    return {
      data: await launchTool(
        { ...baseInput, parameters: loginParam, providerId: undefined, modelId: undefined },
        buildLaunchEnv(preset ?? null, null, undefined),
        { isSystemInstall },
      ),
    };
  }
  // info 已配置本地模型网关：按网关 id + 模型实时解析连接，不依赖底层供应商账户
  if (input.gateway === true && input.gatewaySource === 'configured') {
    const gatewayId = input.gatewayId?.trim() ?? '';
    const gatewayModel = input.modelId?.trim() ?? '';
    if (!gatewayId) {
      return { data: { success: false, message: '网关模式需要指定已配置网关 id' } };
    }
    if (!gatewayModel) {
      return { data: { success: false, message: '未指定模型，请先在面板中选择模型' } };
    }
    const configured = resolveConfiguredGatewayRuntime(gatewayId, gatewayModel, {
      // info 锁定底层供应商（配置时选定的「模型 · 供应商」组合），锁定组合不存在按不可用处理
      lockedProviderId: input.gatewayModelProviderId?.trim() || null,
    });
    if (!configured) {
      return {
        data: {
          success: false,
          message: '所选本地模型网关未运行或模型不可用，请先在设置中启动该网关',
        },
      };
    }
    // info 协议必须与工具兼容（面板已过滤，主进程同口径兜底）
    if (!isGatewayProtocolCompatibleWithCli(input.toolId, configured.protocol)) {
      return {
        data: {
          success: false,
          message: `所选本地模型网关协议与 ${preset?.name ?? input.toolId} 不兼容`,
        },
      };
    }
    // info 合成供应商解析结果（baseUrl/apiKey 来自网关，模型为裸名）
    const configuredResolved: ResolvedProviderConfig = {
      apiKey: configured.apiKey,
      baseUrl: configured.baseUrl,
      model: configured.modelId,
      providerName: configured.gatewayName,
      apiProtocol: configured.providerProtocol,
    };
    // info antigravity 专属启动：已配置网关直接使用裸模型名，不需要 gemini-api 供应商寻址前缀
    if (input.toolId === CodeCli.ANTIGRAVITY_CLI) {
      try {
        const launchConfig = prepareAntigravityLaunch({
          providerId: configured.providerId,
          resolved: configuredResolved,
          modelOverride: configured.modelId,
          gateway: true,
          isShellSafeModelId,
          gatewayRuntime: {
            baseUrl: configured.baseUrl,
            apiKey: configured.apiKey,
          },
          useGatewayProviderAddressing: false,
        });
        const launchInput: LaunchToolInput = {
          ...baseInput,
          modelId: launchConfig.model,
          geminiDir: launchConfig.geminiDir,
        };
        return {
          data: await launchTool(launchInput, launchConfig.env, { isSystemInstall }),
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { data: { success: false, message } };
      }
    }
    return {
      data: await launchTool(
        { ...baseInput, modelId: configured.modelId },
        buildLaunchEnv(preset ?? null, configuredResolved, undefined),
        { isSystemInstall },
      ),
    };
  }
  const resolved = await resolveToolProvider(input.toolId, input.providerId);
  let launchResolved = resolved;
  // info 网关运行时（antigravity 分支复用，避免二次启动网关）
  let gatewayRuntime: { baseUrl: string; apiKey: string } | null = null;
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
    const resolvedGatewayRuntime = await resolveGatewayRuntime();
    if (!resolvedGatewayRuntime) {
      return {
        data: {
          success: false,
          message: '本地网关启动失败，无法以网关模式启动',
        },
      };
    }
    gatewayRuntime = resolvedGatewayRuntime;
    launchResolved = applyGatewayOverride(
      resolved,
      gatewayRuntime,
      input.providerId,
      input.modelId,
    );
  }
  // info 非网关常规启动校验（provider-less / own-login / 网关 豁免，其余要求 provider + model）
  // info 避免缺 provider/model 时静默无凭据拉起终端，用户误以为配置已生效
  if (!input.gateway) {
    // info 自定义工具视为 provider-less：跳过 provider/model 校验，直接走 LaunchDialog 启动
    const isProviderless = PROVIDERLESS_CLI_TOOLS.has(input.toolId) || !preset;
    const isOwnLogin = input.providerId === CLI_OWN_LOGIN_PROVIDER_ID;
    if (!isProviderless && !isOwnLogin) {
      if (!input.providerId && !resolved) {
        return {
          data: {
            success: false,
            message: `未指定模型供应商，请先在「${preset?.name ?? input.toolId}」面板启用供应商`,
          },
        };
      }
      if (!resolved) {
        return {
          data: {
            success: false,
            message: `未找到 Provider 配置: ${input.providerId ?? '（未指定）'}`,
          },
        };
      }
      const launchModel = input.modelId
        ? stripModelProviderPrefix(input.modelId, input.providerId)
        : resolved.model;
      if (!launchModel) {
        return {
          data: {
            success: false,
            message: `未指定模型，请先在「${preset?.name ?? input.toolId}」面板选择模型`,
          },
        };
      }
    }
  }
  // info antigravity 专属启动准备：凭据仅 env 注入 + 隔离 gemini_dir + gemini-api 网关地址
  // info 传原始 resolved + input.modelId（面板所选模型优先），网关地址转换在 antigravity 模块内完成
  if (input.toolId === CodeCli.ANTIGRAVITY_CLI && resolved) {
    try {
      const launchConfig = prepareAntigravityLaunch({
        providerId: input.providerId ?? '',
        resolved,
        modelOverride: input.modelId,
        gateway: input.gateway === true,
        isShellSafeModelId,
        gatewayRuntime,
      });
      const launchInput: LaunchToolInput = {
        ...baseInput,
        modelId: launchConfig.model,
        geminiDir: launchConfig.geminiDir,
      };
      return {
        data: await launchTool(launchInput, launchConfig.env, {
          isSystemInstall,
        }),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { data: { success: false, message } };
    }
  }
  // info 非网关：modelId 可能为前端目录 id（provider/model），剥离前缀后透传，避免 ANTHROPIC_MODEL 带斜杠
  const rawModelId =
    !input.gateway && input.modelId && input.providerId
      ? stripModelProviderPrefix(input.modelId, input.providerId)
      : input.modelId;
  // info 网关模式：modelId 以地址格式传入（与配置文件/启动 --model 一致）
  const launchInput: LaunchToolInput =
    input.gateway && launchResolved?.model
      ? { ...baseInput, modelId: launchResolved.model }
      : rawModelId
        ? { ...baseInput, modelId: rawModelId }
        : baseInput;
  return {
    data: await launchTool(
      launchInput,
      buildLaunchEnv(preset ?? null, launchResolved, input.gateway ? undefined : rawModelId),
      { isSystemInstall },
    ),
  };
}
