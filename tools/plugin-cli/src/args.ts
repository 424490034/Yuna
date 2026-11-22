/** CLI 参数 */
export interface CliArgs {
  /** 子命令 */
  command: string;
  /** 位置参数 */
  positional: string[];
  /** 字符串选项 */
  options: Record<string, string>;
  /** 布尔选项 */
  flags: Set<string>;
}

/** 需要值的选项 */
const VALUE_OPTIONS = new Set([
  'out',
  'key',
  'key-id',
  'trusted-keys',
  'template',
  'id',
  'dir',
  'signature',
  'url',
  'channel',
  'data-dir',
]);

/**
 * 解析命令行参数
 * @param argv 参数列表
 * @returns CLI 参数
 */
export const parseArgs = (argv: string[]): CliArgs => {
  const command = argv[0] ?? '';
  const positional: string[] = [];
  const options: Record<string, string> = {};
  const flags = new Set<string>();
  for (let index = 1; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith('--')) {
      positional.push(item);
      continue;
    }
    const key = item.slice(2);
    if (['json', 'force', 'require-signature', 'zip', 'help'].includes(key)) {
      flags.add(key);
      continue;
    }
    if (!VALUE_OPTIONS.has(key)) {
      throw new Error(`未知参数：${item}`);
    }
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`参数 ${item} 缺失值`);
    }
    options[key] = value;
    index += 1;
  }
  return { command, positional, options, flags };
};
