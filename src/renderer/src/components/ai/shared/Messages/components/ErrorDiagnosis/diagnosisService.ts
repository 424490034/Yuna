// info diagnosisService — 错误诊断服务
// info 基于错误分类提供建议解决方案和排查步骤

import { getPartTimestamp } from '../../../types/parts';
import type { ErrorPart } from '../../../types/parts';
import type { ErrorCategory } from '../ErrorBlock/ErrorBlock.types';
import { classifyError } from '../ErrorBlock/classifyError';
import type { ErrorDiagnosis, Solution } from './types';

// info 各类错误的解决方案映射表
const SOLUTION_MAP: Record<ErrorCategory, Solution[]> = {
  network: [
    { description: '检查网络连接是否正常', actionLabel: '检查网络', actionType: 'network' },
    { description: '服务器暂时不可用，请稍后重试', actionLabel: '重试', actionType: 'retry' },
  ],
  timeout: [
    { description: '请求超时，请检查网络状况后重试', actionLabel: '重试', actionType: 'retry' },
    { description: '如持续超时，请尝试切换网络环境', actionLabel: '检查网络', actionType: 'network' },
  ],
  model: [
    { description: '当前模型暂时不可用，请尝试切换其他模型', actionLabel: '切换模型', actionType: 'switch_model' },
    { description: '检查模型配置是否正确', actionLabel: '打开设置', actionType: 'settings' },
  ],
  quota: [
    { description: 'API 调用配额已超限，请等待配额重置或升级套餐', actionLabel: '升级套餐', actionType: 'upgrade' },
    { description: '降低请求频率，避免触发限流', actionLabel: '重试', actionType: 'retry' },
  ],
  moderation: [
    { description: '输入或输出内容触发了安全审核，请修改内容后重试', actionLabel: '修改后重试', actionType: 'retry' },
    { description: '如认为误判，请调整审核设置', actionLabel: '打开设置', actionType: 'settings' },
  ],
  interrupt: [
    { description: '流式响应被中断，可能是用户取消或连接断开', actionLabel: '重新生成', actionType: 'retry' },
    { description: '检查网络稳定性后重试', actionLabel: '检查网络', actionType: 'network' },
  ],
  auth: [
    { description: 'API Key 无效或已过期，请检查配置', actionLabel: '打开设置', actionType: 'settings' },
    { description: '确认账户是否有访问权限', actionLabel: '查看详情', actionType: 'custom' },
  ],
  server: [
    { description: 'AI 服务暂时不可用，请稍后重试', actionLabel: '重试', actionType: 'retry' },
    { description: '如持续报错，请检查服务状态页面', actionLabel: '检查网络', actionType: 'network' },
  ],
  unknown: [
    { description: '发生未知错误，请重试', actionLabel: '重试', actionType: 'retry' },
    { description: '如问题持续，请检查系统日志', actionLabel: '查看详情', actionType: 'custom' },
  ],
};

// info 各类错误的排查步骤映射表
const TROUBLESHOOTING_MAP: Record<ErrorCategory, string[]> = {
  network: [
    '检查本地网络连接是否正常',
    '确认 API 服务地址是否可访问',
    '检查防火墙或代理设置是否阻止了连接',
    '查看服务状态页面确认是否在维护中',
  ],
  timeout: [
    '检查网络连接速度和稳定性',
    '确认请求内容是否过大导致处理超时',
    '尝试缩短提示词长度后重试',
    '如持续超时，请联系技术支持',
  ],
  model: [
    '确认当前模型是否已部署并可访问',
    '检查 API Key 是否有该模型的访问权限',
    '尝试切换到其他可用模型',
    '检查模型配置参数是否正确',
  ],
  quota: [
    '查看当前 API 配额使用情况',
    '确认是否达到每分钟/每天调用上限',
    '等待配额重置（通常为每分钟或每天）',
    '考虑升级套餐以获取更高配额',
  ],
  moderation: [
    '检查输入内容是否包含敏感词汇',
    '简化表述，避免触发内容审核规则',
    '调整审核策略的敏感度设置',
    '如确认误判，可联系平台客服',
  ],
  interrupt: [
    '确认是否手动取消了本次请求',
    '检查网络连接是否稳定',
    '尝试重新发送请求',
    '如频繁中断，检查系统资源使用情况',
  ],
  auth: [
    '检查 API Key 是否正确配置',
    '确认 API Key 是否已过期或被撤销',
    '验证当前账户是否有对应模型的访问权限',
    '如使用代理转发，确认代理认证配置正确',
  ],
  server: [
    '确认 AI 服务是否在维护中',
    '检查服务状态页面获取最新公告',
    '稍后重试，避免在高峰期密集请求',
    '如持续报 5xx，联系服务提供商技术支持',
  ],
  unknown: [
    '记录错误码和错误消息',
    '尝试重新发送请求',
    '检查系统日志获取更多信息',
    '如问题持续，请提交反馈',
  ],
};

/**
 * 获取错误诊断结果。
 * 包含错误分类信息、建议解决方案、排查步骤和技术细节。
 */
export function getErrorDiagnosis(part: ErrorPart): ErrorDiagnosis {
  const categoryInfo = classifyError(part);
  const solutions = SOLUTION_MAP[categoryInfo.category] || SOLUTION_MAP.unknown;
  const troubleshootingSteps = TROUBLESHOOTING_MAP[categoryInfo.category] || TROUBLESHOOTING_MAP.unknown;

  return {
    category: categoryInfo,
    message: part.data.message,
    code: part.data.code,
    solutions,
    troubleshootingSteps,
    timestamp: getPartTimestamp(part) ?? Date.now(),
  };
}