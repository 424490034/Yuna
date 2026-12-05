/**
 * 命令参数策略核心（纯逻辑）
 *
 * 口径：
 * - 斜杠调用按首个空白或冒号切分，同时支持 `/cmd arg` 与 `/cmd:arg`；
 * - 声明 allowArgs:false 的命令带参即拒绝；
 * - 声明 subcommandOptional 的命令，空前缀不自动弹出子命令补全。
 */

/** 斜杠调用解析结果 */
export interface ParsedSlashInvocation {
  /** 命令名（不含斜杠与命名空间） */
  name: string;
  /** 命令名后的参数串（已去首尾空白） */
  args: string;
  /** 是否由冒号引入命名空间参数 */
  colonNamespaced: boolean;
}

/** 参数校验输入 */
export interface CommandArgValidationInput {
  /** 命令是否接受参数；缺省视为接受 */
  allowArgs?: boolean;
  /** 实际参数串 */
  args: string;
}

/** 参数校验结论 */
export interface CommandArgValidation {
  /** 是否通过校验 */
  ok: boolean;
  /** 拒绝原因码（通过时缺省） */
  reason?: 'args-not-allowed';
  /** 拒绝说明（通过时缺省） */
  message?: string;
}

/** 子命令补全判定输入 */
export interface SubcommandCompletionGateInput {
  /** 已声明的子命令清单 */
  subcommands?: readonly { name: string }[] | undefined;
  /** 裸命令是否可直接提交（true 时空前缀不弹补全） */
  subcommandOptional?: boolean;
  /** 已输入的子命令前缀 */
  query: string;
}

/**
 * 解析斜杠调用文本。
 * @param text 原始输入（含前导斜杠）
 * @returns 命令名、参数与命名空间标记；非斜杠或空正文返回 null
 */
export function parseSlashInvocation(text: string): ParsedSlashInvocation | null {
  if (!text.startsWith('/')) {
    return null;
  }
  const body = text.slice(1);
  if (!body) {
    return null;
  }
  /** 首个空白位置 */
  const firstWhitespace = body.search(/\s/);
  /** 首个冒号位置 */
  const firstColon = body.indexOf(':');
  /** 最早分隔位置（空白或冒号） */
  const separator =
    firstWhitespace === -1
      ? firstColon
      : firstColon === -1
        ? firstWhitespace
        : Math.min(firstWhitespace, firstColon);
  if (separator === -1) {
    return { name: body, args: '', colonNamespaced: false };
  }
  const name = body.slice(0, separator);
  if (!name) {
    return null;
  }
  return {
    name,
    args: body.slice(separator + 1).trim(),
    colonNamespaced: firstColon !== -1 && (firstWhitespace === -1 || firstColon < firstWhitespace),
  };
}

/**
 * 校验命令参数是否符合声明。
 * @param input 参数校验输入
 * @returns 校验结论；拒绝时携带原因码与说明
 */
export function validateCommandArgs(input: CommandArgValidationInput): CommandArgValidation {
  if (input.allowArgs === false && input.args.trim().length > 0) {
    return {
      ok: false,
      reason: 'args-not-allowed',
      message: '该命令不接受参数，请检查用法。',
    };
  }
  return { ok: true };
}

/**
 * 判定光标处是否应弹出子命令补全。
 * @param input 补全门控输入
 * @returns 是否应提供子命令补全
 */
export function shouldOfferSubcommandCompletion(input: SubcommandCompletionGateInput): boolean {
  if (!input.subcommands || input.subcommands.length === 0) {
    return false;
  }
  if (input.subcommandOptional === true && input.query.trim().length === 0) {
    return false;
  }
  return true;
}
