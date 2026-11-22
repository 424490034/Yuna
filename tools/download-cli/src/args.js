import { parseArgs } from 'node:util';
import {
  DUPLICATE_POLICIES,
  LIST_STATUSES,
} from './constants.js';
import { usageError } from './errors.js';

// 全部支持的选项定义
const OPTION_DEFINITIONS = {
  host: { type: 'string' },
  port: { type: 'string' },
  token: { type: 'string' },
  'token-stdin': { type: 'boolean' },
  config: { type: 'string' },
  'endpoint-file': { type: 'string' },
  timeout: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
  dir: { type: 'string' },
  out: { type: 'string', multiple: true },
  'duplicate-policy': { type: 'string' },
  status: { type: 'string' },
  stats: { type: 'boolean' },
  interval: { type: 'string' },
  duration: { type: 'string' },
  once: { type: 'boolean' },
  mdxp: { type: 'boolean' },
  remote: { type: 'boolean' },
  protocol: { type: 'string' },
  'allow-insecure': { type: 'boolean' },
  apply: { type: 'boolean' },
  manager: { type: 'string' },
};

// 配对管理动作
const PAIR_ACTIONS = ['pending', 'approve', 'deny'];
// 安装时允许使用的包管理器
const INSTALL_MANAGERS = ['npm', 'pnpm'];

// 各命令共用的连接类选项
const COMMON_OPTIONS = [
  'host',
  'port',
  'token',
  'token-stdin',
  'config',
  'endpoint-file',
  'timeout',
  'json',
  'help',
  'version',
  'mdxp',
  'remote',
  'protocol',
  'allow-insecure',
];

// 各命令允许的选项白名单
const COMMAND_OPTIONS = {
  add: [...COMMON_OPTIONS, 'dir', 'out', 'duplicate-policy'],
  list: [...COMMON_OPTIONS, 'status'],
  status: [...COMMON_OPTIONS],
  watch: [...COMMON_OPTIONS, 'stats', 'interval', 'duration', 'once'],
  pause: [...COMMON_OPTIONS],
  resume: [...COMMON_OPTIONS],
  remove: [...COMMON_OPTIONS],
  pair: [...COMMON_OPTIONS],
  install: [...COMMON_OPTIONS, 'apply', 'manager'],
  help: [...COMMON_OPTIONS],
};

// 命令名集合
const COMMANDS = new Set(Object.keys(COMMAND_OPTIONS));

// 将字符串选项解析为整数并限制范围
function parseInteger(value, label, min, max) {
  const number = Number(String(value).trim());
  if (!Number.isInteger(number) || number < min || number > max) {
    throw usageError(`${label} 无效：${value}（应为 ${min}-${max} 的整数）`);
  }
  return number;
}

// 规范化并校验选项值
function normalizeOptions(values) {
  const options = { ...values };

  if (options.port !== undefined) {
    options.port = parseInteger(options.port, '--port', 1, 65535);
  }
  if (options.timeout !== undefined) {
    options.timeout = parseInteger(options.timeout, '--timeout', 1, 300000);
  }
  if (options.interval !== undefined) {
    options.interval = parseInteger(options.interval, '--interval', 100, 3600000);
  }
  if (options.duration !== undefined) {
    options.duration = parseInteger(options.duration, '--duration', 1, 86400000);
  }
  if (options.status !== undefined && !LIST_STATUSES.includes(options.status)) {
    throw usageError(`--status 无效：${options.status}（可选 ${LIST_STATUSES.join(' / ')}）`);
  }
  if (
    options['duplicate-policy'] !== undefined &&
    !DUPLICATE_POLICIES.includes(options['duplicate-policy'])
  ) {
    throw usageError(
      `--duplicate-policy 无效：${options['duplicate-policy']}（可选 ${DUPLICATE_POLICIES.join(' / ')}）`,
    );
  }
  if (options.token !== undefined && options['token-stdin']) {
    throw usageError('不能同时使用 --token 和 --token-stdin');
  }
  if (
    options.protocol !== undefined &&
    options.protocol !== 'http' &&
    options.protocol !== 'https'
  ) {
    throw usageError(`--protocol 无效：${options.protocol}（可选 http / https）`);
  }
  if (
    options.manager !== undefined &&
    !INSTALL_MANAGERS.includes(options.manager)
  ) {
    throw usageError(
      `--manager 无效：${options.manager}（可选 ${INSTALL_MANAGERS.join(' / ')}）`,
    );
  }

  return options;
}

// 校验位置参数数量
function validatePositionals(command, positionals) {
  if (command === 'add' && positionals.length === 0) {
    throw usageError('add 至少需要一个下载源（URL、magnet 或 .torrent 文件）');
  }
  if (command === 'status' && positionals.length === 0) {
    throw usageError('status 至少需要一个 GID');
  }
  if (command === 'pause' && positionals.length === 0) {
    throw usageError('pause 至少需要一个 GID');
  }
  if (command === 'resume' && positionals.length === 0) {
    throw usageError('resume 至少需要一个 GID');
  }
  if (command === 'remove' && positionals.length === 0) {
    throw usageError('remove 至少需要一个 GID');
  }
  if (command === 'pair') {
    const [action, ...rest] = positionals;
    if (!action) {
      return;
    }
    if (!PAIR_ACTIONS.includes(action)) {
      throw usageError(
        `pair 子命令无效：${action}（可选 ${PAIR_ACTIONS.join(' / ')}）`,
      );
    }
    if (action === 'pending' && rest.length > 0) {
      throw usageError('pair pending 不接受位置参数');
    }
    if ((action === 'approve' || action === 'deny') && rest.length !== 1) {
      throw usageError(`pair ${action} 需要一个 requestId`);
    }
    return;
  }
  if (command === 'install' && positionals.length > 0) {
    throw usageError('install 不接受位置参数');
  }
}

// 解析命令行参数
export function parseArgv(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: OPTION_DEFINITIONS,
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    throw usageError(`参数解析失败：${error.message}`);
  }

  const { values, positionals } = parsed;

  // 帮助和版本可以脱离命令单独使用
  if (values.help) {
    return { command: 'help', positionals, options: values };
  }
  if (values.version) {
    return { command: 'version', positionals, options: values };
  }

  const [command, ...rest] = positionals;
  if (!command) {
    throw usageError('缺少命令，使用 --help 查看用法');
  }
  if (!COMMANDS.has(command)) {
    throw usageError(`未知命令：${command}，使用 --help 查看用法`);
  }

  // 校验当前命令是否允许出现的选项
  const allowed = new Set(COMMAND_OPTIONS[command]);
  for (const key of Object.keys(values)) {
    if (!allowed.has(key)) {
      throw usageError(`命令 ${command} 不支持选项 --${key}`);
    }
  }

  const options = normalizeOptions(values);
  validatePositionals(command, rest);

  // watch 必须显式声明统计流模式
  if (command === 'watch' && !options.stats) {
    throw usageError('watch 需要 --stats 以输出 NDJSON 统计流');
  }

  return { command, positionals: rest, options };
}
