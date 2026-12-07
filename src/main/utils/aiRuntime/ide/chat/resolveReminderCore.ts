/**
 * resolveReminderCore — resolve/reject 工具的提醒与未满足说明渲染（纯函数）。
 *
 * 预览已暂存但文件尚未修改时，提醒模型用 resolve 应用或 reject 丢弃；
 * 当存在 pending 时，说明其他工具需先完成处置才能使用。
 */

/** 提醒渲染入参 */
export interface ResolveReminderVars {
  /** 产生暂存预览的工具名（如 stage_edit） */
  toolName: string;
  /** 当前是否以命令方式提供调用 */
  isCommand: boolean;
  /** 承载命令调用的 bash 工具名 */
  bashToolName: string;
}

/** 未满足说明渲染入参 */
export interface ResolveUnsatisfiedVars {
  /** 产生暂存预览的工具名 */
  toolName: string;
  /** 被拦截或需等待的传输工具名 */
  transportToolName: string;
  /** 被拦截的原始命令（可选） */
  invokedCommand?: string;
}

/**
 * 渲染预览暂存的处置提醒。
 * @param vars 提醒渲染入参
 */
export function renderResolveReminder(vars: ResolveReminderVars): string {
  const lines = [
    `The \`${vars.toolName}\` preview is staged; files have not been modified yet.`,
    'Apply it with `resolve <reason>`, or discard it with `reject <reason>`.',
  ];
  // info 命令方式提供时补充 bash 调用说明
  if (vars.isCommand) {
    lines.push(
      `You can also invoke \`resolve\` or \`reject\` through a bash command with \`${vars.bashToolName}\`.`,
    );
  }
  return lines.join('\n');
}

/**
 * 渲染存在 pending 时其他工具的未满足说明。
 * @param vars 未满足说明渲染入参
 */
export function renderResolveUnsatisfied(vars: ResolveUnsatisfiedVars): string {
  // info 有原始命令时附注实际尝试的命令
  const commandNote = vars.invokedCommand
    ? ` The attempted command was \`${vars.invokedCommand}\`.`
    : '';
  return [
    `\`${vars.toolName}\` has a pending preview, so \`${vars.transportToolName}\` cannot be used yet.${commandNote}`,
    'Resolve it with `resolve <reason>` or discard it with `reject <reason>` first.',
  ].join('\n');
}
