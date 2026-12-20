/**
 * pluginDoctorCore — 单插件诊断结论（纯核心，无 IO）。
 *
 * 作用：把「插件为什么没生效 / 哪些能力仅部分支持」拆成可回答的问题，供生态页与命令行诊断直接展示：
 *   1. 清单是否被识别（能否解析出插件形态与入口）
 *   2. 依赖服务是否被宿主满足（缺失 / 不适用两条线）
 *   3. 环境前置是否通过（命令 / 可执行 / 服务，取 preflight 报告）
 *   4. 是否命中已知部分兼容能力（可选 compatibility 证据）
 *   5. 当前是否处于激活态（运行时记录或失败原因）
 *
 * 约束：只做结论归类，不触发任何探测；探测结果由调用方注入。
 */

import type { DshPluginCompatibilityLimitation } from './pluginCompatibilityLimitations';

/** 诊断严重级别 */
export type PluginDoctorSeverity = 'ok' | 'warn' | 'error';

/** 单项诊断结论 */
export interface PluginDoctorCheck {
  /** 检查项标识 */
  id: 'manifest' | 'services' | 'preflight' | 'compatibility' | 'activation';
  /** 检查项标题（可直接展示） */
  title: string;
  /** 结论级别 */
  severity: PluginDoctorSeverity;
  /** 说明（失败时为原因，通过时为现状） */
  detail: string;
  /** 关联的服务键或命令名（便于用户定位） */
  targets?: string[];
}

/** 整体诊断报告 */
export interface PluginDoctorReport {
  /** 插件目录 */
  installDir: string;
  /** 插件名（未知时取目录名） */
  pluginName: string;
  /** 最高级别（存在 error 即 error，否则 warn，全 ok 为 ok） */
  severity: PluginDoctorSeverity;
  /** 逐项结论 */
  checks: PluginDoctorCheck[];
  /** 给用户的一句话结论 */
  summary: string;
}

/** 诊断输入 */
export interface PluginDoctorInput {
  /** 插件目录 */
  installDir: string;
  /** 插件名（可缺省） */
  pluginName?: string;
  /** 清单识别结论 */
  manifest: {
    /** 是否被识别为插件 */
    recognized: boolean;
    /** 识别到的格式 */
    format: string | null;
    /** 入口模块（无代码入口为 null） */
    entryModule: string | null;
    /** 识别失败原因 */
    error?: string;
  };
  /** 依赖服务判定 */
  services: {
    /** 宿主缺失的服务键 */
    missingServices: string[];
    /** 客户端 UI 范畴的服务键（不适用） */
    clientOnlyServices: string[];
  };
  /** 前置检查结论 */
  preflight: {
    /** 是否有阻断项 */
    blocked: boolean;
    /** 阻断原因 */
    blockingReasons: string[];
    /** 不适用项说明 */
    notApplicableReasons: string[];
  };
  /** 已知部分支持能力（来自公开键/Hook/槽位的静态识别） */
  compatibility?: {
    limitations: readonly DshPluginCompatibilityLimitation[];
  };
  /** 激活态 */
  activation: {
    /** 是否处于激活态 */
    active: boolean;
    /** 未激活原因 */
    error?: string;
  };
}

/**
 * 归一严重级别：error 优先，其次 warn，全通过为 ok
 *
 * @param checks 逐项结论
 * @returns 最高级别
 */
export function resolveDoctorSeverity(checks: readonly PluginDoctorCheck[]): PluginDoctorSeverity {
  if (checks.some((check) => check.severity === 'error')) {
    return 'error';
  }
  if (checks.some((check) => check.severity === 'warn')) {
    return 'warn';
  }
  return 'ok';
}

/**
 * 生成一句话结论
 *
 * @param checks 逐项结论
 * @param severity 最高级别
 * @returns 结论文案
 */
function buildSummary(checks: readonly PluginDoctorCheck[], severity: PluginDoctorSeverity): string {
  if (severity === 'ok') {
    return '插件状态正常，可正常使用。';
  }
  const failed = checks.filter((check) => check.severity === 'error');
  if (failed.length === 0) {
    const warned = checks.filter((check) => check.severity === 'warn');
    return `插件可用，但有 ${warned.length} 项提示：${warned.map((item) => item.title).join('、')}。`;
  }
  return `插件无法使用：${failed.map((item) => `${item.title}（${item.detail}）`).join('；')}。`;
}

/**
 * 生成单个插件的诊断报告
 *
 * @param input 诊断输入
 * @returns 诊断报告
 */
export function buildPluginDoctorReport(input: PluginDoctorInput): PluginDoctorReport {
  const checks: PluginDoctorCheck[] = [];

  // info 第 1 项：清单识别
  if (input.manifest.recognized) {
    checks.push({
      id: 'manifest',
      title: '插件清单',
      severity: 'ok',
      detail: `识别为 ${input.manifest.format ?? '未知格式'}${
        input.manifest.entryModule ? `，入口 ${input.manifest.entryModule}` : '（纯资源包）'
      }`,
    });
  } else {
    checks.push({
      id: 'manifest',
      title: '插件清单',
      severity: 'error',
      detail: input.manifest.error ?? '未识别到受支持的插件清单',
    });
  }

  // info 第 2 项：依赖服务
  if (input.services.missingServices.length > 0) {
    checks.push({
      id: 'services',
      title: '依赖服务',
      severity: 'error',
      detail: 'IDE 未提供该插件所需的服务',
      targets: [...input.services.missingServices],
    });
  } else if (input.services.clientOnlyServices.length > 0) {
    checks.push({
      id: 'services',
      title: '依赖服务',
      severity: 'warn',
      detail: '依赖客户端界面能力，宿主进程按不适用处理',
      targets: [...input.services.clientOnlyServices],
    });
  } else {
    checks.push({
      id: 'services',
      title: '依赖服务',
      severity: 'ok',
      detail: '依赖服务均已提供',
    });
  }

  // info 第 3 项：环境前置
  if (input.preflight.blocked) {
    checks.push({
      id: 'preflight',
      title: '环境前置',
      severity: 'error',
      detail: input.preflight.blockingReasons.join('；'),
    });
  } else if (input.preflight.notApplicableReasons.length > 0) {
    checks.push({
      id: 'preflight',
      title: '环境前置',
      severity: 'warn',
      detail: input.preflight.notApplicableReasons.join('；'),
    });
  } else {
    checks.push({
      id: 'preflight',
      title: '环境前置',
      severity: 'ok',
      detail: '环境依赖均已满足',
    });
  }

  // info 已知部分兼容能力：不阻断安装/启用，但必须把支持级别降为“部分支持”。
  if ((input.compatibility?.limitations.length ?? 0) > 0) {
    const limitations = input.compatibility?.limitations ?? [];
    checks.push({
      id: 'compatibility',
      title: '兼容能力',
      severity: 'warn',
      detail: `以下能力为部分支持：${limitations.map((item) => item.title).join('、')}`,
      targets: limitations.map((item) => item.id),
    });
  }

  // info 激活态
  if (input.activation.active) {
    checks.push({
      id: 'activation',
      title: '激活状态',
      severity: 'ok',
      detail: '已激活，贡献已注册',
    });
  } else {
    checks.push({
      id: 'activation',
      title: '激活状态',
      severity: 'error',
      detail: input.activation.error ?? '未激活',
    });
  }

  const severity = resolveDoctorSeverity(checks);
  return {
    installDir: input.installDir,
    pluginName: input.pluginName ?? input.installDir.split(/[\\/]/).pop() ?? input.installDir,
    severity,
    checks,
    summary: buildSummary(checks, severity),
  };
}
