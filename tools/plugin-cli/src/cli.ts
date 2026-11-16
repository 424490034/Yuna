#!/usr/bin/env node
import { parseArgs } from './args';
import { initPlugin, type ScaffoldTemplate } from './init';
import { generateKeyPair } from './keygen';
import { packagePlugin } from './package';
import { signPlugin } from './sign';
import { validatePlugin } from './validate';

/** 帮助文本 */
const HELP = `用法：yuna-plugin <command>

命令：
  init <dir> [--id <id>] [--template minimal|declarative|command]
  validate <dir> [--trusted-keys <file>] [--require-signature] [--json]
  package <dir> [--out <file>] [--zip] [--json]
  sign <dir> --key <private-key.pem> --key-id <id> [--force] [--json]
  keygen --out <dir> [--key-id <id>] [--json]
`;

/**
 * 输出结果
 * @param value 结果
 * @param json 是否 JSON
 */
const print = (value: Record<string, unknown> | string, json: boolean): void => {
  if (json) {
    process.stdout.write(
      `${JSON.stringify(typeof value === 'string' ? { message: value } : value, null, 2)}\n`,
    );
    return;
  }
  process.stdout.write(
    typeof value === 'string' ? `${value}\n` : `${JSON.stringify(value, null, 2)}\n`,
  );
};

/**
 * 执行 CLI
 * @param argv 参数
 * @returns 结果
 */
const run = async (argv: string[]): Promise<Record<string, unknown> | string> => {
  const args = parseArgs(argv);
  const json = args.flags.has('json');
  if (!args.command || args.flags.has('help') || args.command === 'help') {
    return HELP;
  }
  if (args.command === 'init') {
    const directory = args.positional[0] ?? args.options.dir;
    if (!directory) {
      throw new Error('init 需要目标目录');
    }
    const id = initPlugin({
      directory,
      ...(args.options.id ? { id: args.options.id } : {}),
      ...(args.options.template
        ? { template: args.options.template as ScaffoldTemplate }
        : {}),
    });
    return { ok: true, id, directory };
  }
  if (args.command === 'validate') {
    const directory = args.positional[0] ?? args.options.dir;
    if (!directory) {
      throw new Error('validate 需要插件目录');
    }
    const report = await validatePlugin(directory, {
      ...(args.options['trusted-keys']
        ? { trustedKeysFile: args.options['trusted-keys'] }
        : {}),
      requireSignature: args.flags.has('require-signature'),
    });
    if (json) {
      return report as unknown as Record<string, unknown>;
    }
    return `valid ${report.id}@${report.version} (${report.files} files, digest ${report.digest})`;
  }
  if (args.command === 'package') {
    const directory = args.positional[0] ?? args.options.dir;
    if (!directory) {
      throw new Error('package 需要插件目录');
    }
    const result = await packagePlugin({
      directory,
      ...(args.options.out ? { output: args.options.out } : {}),
      zip: args.flags.has('zip'),
    });
    if (json) {
      return result as unknown as Record<string, unknown>;
    }
    return `packaged ${result.outputPath} (${result.archiveBytes} bytes)`;
  }
  if (args.command === 'sign') {
    const directory = args.positional[0] ?? args.options.dir;
    if (!directory) {
      throw new Error('sign 需要插件目录');
    }
    if (!args.options.key || !args.options['key-id']) {
      throw new Error('sign 需要 --key 与 --key-id');
    }
    const digest = signPlugin({
      directory,
      keyFile: args.options.key,
      keyId: args.options['key-id'],
      force: args.flags.has('force'),
    });
    return json
      ? { ok: true, digest }
      : `signed ${directory} (digest ${digest})`;
  }
  if (args.command === 'keygen') {
    if (!args.options.out) {
      throw new Error('keygen 需要 --out');
    }
    const keyId = args.options['key-id'] ?? 'local-dev';
    generateKeyPair({ directory: args.options.out, keyId });
    return json
      ? { ok: true, keyId, directory: args.options.out }
      : `generated ${keyId} in ${args.options.out}`;
  }
  throw new Error(`未知命令：${args.command}`);
};

/** CLI 入口 */
const main = async (): Promise<void> => {
  try {
    const json = process.argv.includes('--json');
    const result = await run(process.argv.slice(2));
    print(result, json);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
};

void main();
