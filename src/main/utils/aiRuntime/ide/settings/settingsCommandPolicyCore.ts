// info 设置命令只读策略：按命令声明允许的只读动作，拒绝破坏性与写操作
// info 位置参数模式：跳过前导选项后按序定位首个读写动作，命中写动作即拒绝
// info 标记模式：gpg/sops 等以 flag 表达动作的命令，要求命中只读 flag 且不含写 flag
import { WRITE_PREFIXES, WRITE_VERBS } from './settingsCommandWriteActionsCore';

// info 单个命令的只读策略
export interface SettingCommandReadPolicy {
  // info 参数解析模式（位置参数 / 标记）
  mode: 'positional' | 'token';
  // info 允许的只读动作（精确匹配，小写）
  readVerbs?: readonly string[];
  // info 允许的只读动作前缀（如 get-/list-）
  readPrefixes?: readonly string[];
  // info 允许的只读标记（标记模式，精确匹配）
  readFlags?: readonly string[];
  // info 禁止出现的标记（任意位置命中即拒绝）
  forbiddenFlags?: readonly string[];
  // info 前导全局选项（需要跳过其值以定位位置参数）
  valueOptions?: readonly string[];
}

// info 各 CLI 的只读策略（白名单命令必须在此声明，缺席按失败关闭处理）
const COMMAND_POLICIES: Record<string, SettingCommandReadPolicy> = {
  op: {
    mode: 'positional',
    readVerbs: ['read', 'get', 'list'],
    valueOptions: ['--account', '--session', '--config'],
  },
  bw: {
    mode: 'positional',
    readVerbs: ['get', 'list'],
    valueOptions: ['--session', '--config'],
  },
  pass: {
    mode: 'positional',
    readVerbs: ['show', 'ls', 'list', 'find', 'grep'],
  },
  'secret-tool': {
    mode: 'positional',
    readVerbs: ['lookup', 'search'],
  },
  security: {
    mode: 'positional',
    readVerbs: ['list-keychains', 'show-keychain-info', 'dump-keychain'],
    readPrefixes: ['find-'],
  },
  vault: {
    mode: 'positional',
    readVerbs: ['read', 'list', 'get', 'lookup', 'ls'],
    valueOptions: ['--address', '-address', '--namespace', '-namespace', '--format', '-format'],
  },
  aws: {
    mode: 'positional',
    readVerbs: ['ls'],
    readPrefixes: ['get-', 'list-', 'describe-', 'show-'],
    valueOptions: [
      '--region',
      '--profile',
      '--output',
      '--query',
      '--endpoint-url',
      '--ca-bundle',
      '--cli-read-timeout',
      '--cli-connect-timeout',
      '--color',
      '--bucket',
      '--key',
      '--secret-id',
      '--name',
    ],
  },
  az: {
    mode: 'positional',
    readVerbs: ['get', 'list', 'describe', 'show'],
    readPrefixes: ['get-', 'list-', 'describe-', 'show-'],
    valueOptions: [
      '--subscription',
      '--output',
      '--query',
      '--tenant',
      '--resource-group',
      '-g',
      '--location',
      '-l',
      '--name',
      '-n',
      '--ids',
    ],
  },
  gcloud: {
    mode: 'positional',
    readVerbs: ['access', 'get', 'list', 'describe', 'show'],
    readPrefixes: ['get-', 'list-', 'describe-', 'show-'],
    valueOptions: [
      '--project',
      '--account',
      '--configuration',
      '--verbosity',
      '--format',
      '--impersonate-service-account',
      '--region',
      '--zone',
      '--location',
      '--filter',
      '--limit',
      '--sort-by',
    ],
  },
  gpg: {
    mode: 'token',
    readFlags: ['-d', '--decrypt', '-k', '--list-keys', '-K', '--list-secret-keys', '--verify', '--fingerprint'],
    forbiddenFlags: [
      '-e',
      '--encrypt',
      '-s',
      '--sign',
      '-b',
      '--detach-sign',
      '-o',
      '--output',
      '--delete-keys',
      '--delete-secret-keys',
      '--gen-key',
      '--quick-gen-key',
      '--quick-add-key',
      '--quick-revoke-key',
      '--quick-set-expire',
      '--passwd',
    ],
  },
  sops: {
    mode: 'token',
    readFlags: ['-d', '--decrypt'],
    forbiddenFlags: ['-e', '--encrypt', '-o', '--output', '-i', '--in-place', '--set', '--unset', '--rotate'],
  },
  'kwallet-query': {
    mode: 'token',
    readFlags: ['-l', '-r', '--list', '--read'],
    forbiddenFlags: ['-w', '--write', '-d', '--delete'],
  },
  keychain: {
    mode: 'token',
    readFlags: ['--show', '--list', '-l', '--status'],
    forbiddenFlags: ['--clear', '--delete', '-d', '--purge'],
  },
};

// info 读取 PATH 无关的位置参数：跳过前导选项及其值，遇到选项即停止收集
function leadingPositionals(args: readonly string[], valueOptions: readonly string[]): string[] {
  const positionals: string[] = [];
  let index = 0;
  // info 前导全局选项：带 = 的只跳自身，声明了值的跳过下一个 token
  while (index < args.length) {
    const token = args[index];
    if (!token.startsWith('-')) {
      break;
    }
    if (token === '--') {
      index += 1;
      break;
    }
    index += !token.includes('=') && valueOptions.includes(token) ? 2 : 1;
  }
  // info 连续位置参数：遇到后续选项停止，避免把选项值误判为动作
  while (index < args.length) {
    const token = args[index];
    if (token.startsWith('-')) {
      break;
    }
    positionals.push(token);
    index += 1;
  }
  return positionals;
}

// info 判定动作是否为写操作（精确或复合前缀）
function isWriteAction(token: string): boolean {
  const lower = token.toLowerCase();
  return WRITE_VERBS.includes(lower) || WRITE_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

// info 判定动作是否为允许的只读操作
function isReadAction(token: string, policy: SettingCommandReadPolicy): boolean {
  const lower = token.toLowerCase();
  const verbs = policy.readVerbs ?? [];
  const prefixes = policy.readPrefixes ?? [];
  return verbs.includes(lower) || prefixes.some((prefix) => lower.startsWith(prefix));
}

// info 位置参数模式：任一位置参数命中写动作即拒绝，且必须至少命中一个只读动作
function positionalAllowed(args: readonly string[], policy: SettingCommandReadPolicy): boolean {
  const positionals = leadingPositionals(args, policy.valueOptions ?? []);
  let hasReadAction = false;
  for (const token of positionals) {
    if (isWriteAction(token)) {
      return false;
    }
    if (isReadAction(token, policy)) {
      hasReadAction = true;
    }
  }
  return hasReadAction;
}

// info 标记模式：命中写 flag 即拒绝，必须命中只读 flag
function tokenAllowed(args: readonly string[], policy: SettingCommandReadPolicy): boolean {
  const lower = args.map((token) => token.toLowerCase());
  const forbidden = policy.forbiddenFlags ?? [];
  if (forbidden.some((flag) => lower.includes(flag))) {
    return false;
  }
  const readFlags = policy.readFlags ?? [];
  return readFlags.some((flag) => lower.includes(flag));
}

// info 校验命令参数只读（未知命令或未声明策略按失败关闭拒绝）
export function assertSettingCommandReadOnly(command: string, args: readonly string[]): void {
  const policy = COMMAND_POLICIES[command];
  if (!policy) {
    throw new Error(`command arguments not allowed: ${command}`);
  }
  const allowed = policy.mode === 'token' ? tokenAllowed(args, policy) : positionalAllowed(args, policy);
  if (!allowed) {
    throw new Error(`command arguments not allowed: ${command}`);
  }
}

// info 查询命令只读策略（测试/文档展示）
export function settingCommandReadPolicy(command: string): SettingCommandReadPolicy | undefined {
  return COMMAND_POLICIES[command];
}
