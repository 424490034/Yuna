import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import {
  NATIVE_HOST_LINUX_CONFIG_SEGMENT,
  NATIVE_HOST_LINUX_MANIFEST_DIRECTORIES,
  NATIVE_HOST_MANIFEST_FILENAMES,
} from '../src/main/utils/downloadBridge/nativeHost/constants';

/** 目标平台 */
type TargetPlatform = 'win' | 'mac' | 'linux';

/** 期望状态 */
type ExpectMode = 'probe' | 'installed' | 'removed';

/** 单项检查结果 */
interface InstallCheck {
  /** 检查标识 */
  id: string;
  /** 是否通过 */
  ok: boolean;
  /** 说明 */
  detail: string;
  /** 环境不适用时跳过 */
  skipped?: boolean;
}

/** 命令行选项 */
interface CliOptions {
  /** 目标平台 */
  platform: TargetPlatform;
  /** 安装包路径 */
  installer?: string;
  /** 应用或安装目录 */
  appDir?: string;
  /** 期望状态 */
  expect: ExpectMode;
  /** JSON 输出 */
  json: boolean;
  /** 未签名时失败 */
  requireSignature: boolean;
  /** 允许平台与主机不一致 */
  allowPlatformMismatch: boolean;
}

/** 命令执行结果 */
interface CommandResult {
  /** 退出码 */
  status: number | null;
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
  /** 启动失败原因 */
  error?: string;
}

/** 主机平台映射 */
const HOST_PLATFORM: Record<string, TargetPlatform> = {
  win32: 'win',
  darwin: 'mac',
  linux: 'linux',
};

/** 读取命令行参数值 */
const readArgValue = (args: string[], name: string): string | undefined => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

/** 解析目标平台 */
const resolvePlatform = (value: string | undefined): TargetPlatform => {
  const normalized = (value ?? 'auto').toLowerCase();
  if (normalized === 'auto') {
    const host = HOST_PLATFORM[process.platform];
    if (!host) {
      throw new Error(`不支持的主机平台：${process.platform}`);
    }
    return host;
  }
  if (normalized === 'win' || normalized === 'win32') return 'win';
  if (normalized === 'mac' || normalized === 'darwin') return 'mac';
  if (normalized === 'linux') return 'linux';
  throw new Error(`不支持的目标平台：${value}`);
};

/** 解析命令行选项 */
const parseOptions = (args: string[]): CliOptions => {
  const expectValue = (readArgValue(args, '--expect') ?? 'probe').toLowerCase();
  if (!['probe', 'installed', 'removed'].includes(expectValue)) {
    throw new Error('--expect 只接受 probe、installed 或 removed');
  }
  const installer = readArgValue(args, '--installer');
  const appDir = readArgValue(args, '--app-dir');
  return {
    platform: resolvePlatform(readArgValue(args, '--platform')),
    installer: installer ? path.resolve(installer) : undefined,
    appDir: appDir ? path.resolve(appDir) : undefined,
    expect: expectValue as ExpectMode,
    json: args.includes('--json'),
    requireSignature: args.includes('--require-signature'),
    allowPlatformMismatch: args.includes('--allow-platform-mismatch'),
  };
};

/** 执行只读命令 */
const runCommand = (file: string, args: string[]): CommandResult => {
  const result = spawnSync(file, args, {
    encoding: 'utf8',
    windowsHide: true,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error?.message,
  };
};

/** 判断命令是否存在 */
const commandAvailable = (file: string): boolean => {
  const result = runCommand(file, ['--version']);
  return !result.error;
};

/** 计算文件 SHA-256 */
const hashFile = (filePath: string): string =>
  createHash('sha256').update(readFileSync(filePath)).digest('hex');

/** 判断文件是否存在且非空 */
const isNonEmptyFile = (filePath: string): boolean => {
  try {
    const stat = statSync(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
};

/** 追加文件存在性检查 */
const addFileCheck = (
  checks: InstallCheck[],
  id: string,
  filePath: string | undefined,
  description: string,
): void => {
  if (!filePath) {
    checks.push({
      id,
      ok: true,
      skipped: true,
      detail: `${description}：未提供路径`,
    });
    return;
  }
  checks.push({
    id,
    ok: isNonEmptyFile(filePath),
    detail: `${description}：${filePath}`,
  });
};

/** 根据期望状态判断存在性 */
const judgePresence = (
  expect: ExpectMode,
  present: boolean,
): { ok: boolean; label: string } => {
  if (expect === 'installed') {
    return { ok: present, label: present ? '已存在' : '缺失' };
  }
  if (expect === 'removed') {
    return { ok: !present, label: present ? '仍存在（残留）' : '已清理' };
  }
  return { ok: true, label: present ? '检测到' : '未检测到' };
};

/** 读取注册表默认值文本 */
const queryRegistryText = (key: string): string => {
  const result = runCommand('reg', ['query', key, '/ve']);
  if (result.status !== 0) {
    return '';
  }
  const line = result.stdout
    .split(/\r?\n/)
    .find((item) => item.includes('REG_'));
  return line ? line.replace(/^.*?REG_[A-Z_]+\s+/, '').trim() : '';
};

/** 查询注册表键是否存在 */
const queryRegistry = (key: string, value?: string): boolean => {
  const args = value ? ['query', key, '/v', value] : ['query', key, '/ve'];
  const result = runCommand('reg', args);
  return result.status === 0 && result.stdout.includes('REG_');
};

/** 查询开机启动项中的 Yuna 值 */
const queryRunValue = (): string => {
  const result = runCommand('reg', [
    'query',
    'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
  ]);
  if (result.status !== 0) {
    return '';
  }
  return result.stdout
    .split(/\r?\n/)
    .filter((line) => /yuna/i.test(line))
    .join('; ')
    .trim();
};

/** 查询卸载记录中的 Yuna 条目 */
const queryUninstallEntry = (): string => {
  const script = [
    "$paths=@('HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',",
    "'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',",
    "'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall');",
    'Get-ChildItem $paths -ErrorAction SilentlyContinue |',
    'ForEach-Object { $p=Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue;',
    "if ($p.DisplayName -like '*Yuna*') { $p.DisplayName } }",
  ].join(' ');
  const result = runCommand('powershell', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    script,
  ]);
  return result.status === 0 ? result.stdout.trim() : '';
};

/** 校验 Windows 安装状态与残留 */
const verifyWindows = (options: CliOptions): InstallCheck[] => {
  const checks: InstallCheck[] = [];
  addFileCheck(checks, 'win-installer', options.installer, 'Windows 安装包');
  if (options.installer && isNonEmptyFile(options.installer)) {
    checks.push({
      id: 'win-installer-hash',
      ok: true,
      detail: `SHA-256：${hashFile(options.installer)}`,
    });
    const signature = runCommand('powershell', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `(Get-AuthenticodeSignature -LiteralPath '${options.installer.replace(/'/g, "''")}').Status`,
    ]);
    const status = signature.stdout.trim() || signature.stderr.trim() || '未知';
    checks.push({
      id: 'win-signature',
      ok: !options.requireSignature || status === 'Valid',
      detail: `Authenticode 状态：${status}`,
    });
  }

  const appExe = options.appDir
    ? path.join(options.appDir, 'yuna.exe')
    : undefined;
  addFileCheck(checks, 'win-app-exe', appExe, '安装目录 yuna.exe');
  if (options.appDir) {
    const appExists = existsSync(options.appDir);
    const judged = judgePresence(options.expect, appExists);
    checks.push({
      id: 'win-app-dir',
      ok: judged.ok,
      detail: `安装目录${judged.label}：${options.appDir}`,
    });
  }

  const protocolChecks: Array<{
    id: string;
    label: string;
    machineKey: string;
    userKey: string;
  }> = [
    {
      id: 'win-registry-yuna',
      label: 'yuna 协议',
      machineKey: 'HKCR\\yuna\\shell\\open\\command',
      userKey: 'HKCU\\Software\\Classes\\yuna\\shell\\open\\command',
    },
    {
      id: 'win-registry-magnet',
      label: 'magnet 协议',
      machineKey: 'HKCR\\magnet\\shell\\open\\command',
      userKey: 'HKCU\\Software\\Classes\\magnet\\shell\\open\\command',
    },
  ];
  const expectedCommand = options.appDir
    ? path.join(options.appDir, 'yuna.exe').toLowerCase()
    : '';
  for (const item of protocolChecks) {
    const machineCommand = queryRegistryText(item.machineKey);
    const userCommand = queryRegistryText(item.userKey);
    const commandMatches = (value: string): boolean =>
      Boolean(value) &&
      (!expectedCommand || value.toLowerCase().includes(expectedCommand));
    const present =
      commandMatches(machineCommand) || commandMatches(userCommand);
    const judged = judgePresence(options.expect, present);
    checks.push({
      id: item.id,
      ok: judged.ok,
      detail: `${item.label}：${judged.label}，HKCR=${machineCommand || '无'}，HKCU=${userCommand || '无'}`,
    });
  }

  const extraRegistryChecks: Array<{
    id: string;
    key: string;
    value?: string;
    label: string;
  }> = [
    {
      id: 'win-registry-torrent-association',
      key: 'HKCR\\.torrent',
      label: '.torrent 默认关联',
    },
    {
      id: 'win-registry-torrent-command',
      key: 'HKCR\\Torrent\\shell\\open\\command',
      label: '.torrent 打开命令',
    },
    {
      id: 'win-registry-native-host',
      key: 'HKCU\\SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\com.yuna.download_host',
      label: 'Chrome 原生消息主机',
    },
  ];
  for (const item of extraRegistryChecks) {
    const present = queryRegistry(item.key, item.value);
    const judged = judgePresence(options.expect, present);
    checks.push({
      id: item.id,
      ok: judged.ok,
      detail: `${item.label}：${judged.label}`,
    });
  }

  const uninstallEntry = queryUninstallEntry();
  const uninstallJudged = judgePresence(
    options.expect,
    uninstallEntry.length > 0,
  );
  checks.push({
    id: 'win-uninstall-entry',
    ok: uninstallJudged.ok,
    detail: `卸载记录：${uninstallJudged.label}${uninstallEntry ? `（${uninstallEntry}）` : ''}`,
  });

  const runValue = queryRunValue();
  const runJudged = judgePresence(options.expect, runValue.length > 0);
  checks.push({
    id: 'win-autostart-residue',
    ok: options.expect === 'installed' ? true : runJudged.ok,
    detail: `自启注册表：${runJudged.label}${runValue ? `：${runValue}` : ''}`,
  });
  return checks;
};

/** 读取第一个存在的桌面文件 */
const findLinuxDesktopFile = (): string | undefined => {
  const dir = path.join(homedir(), '.local', 'share', 'applications');
  if (!existsSync(dir)) return undefined;
  const candidates = readdirSync(dir).filter(
    (name) => name.endsWith('.desktop') && /yuna/i.test(name),
  );
  return candidates.length > 0 ? path.join(dir, candidates[0]) : undefined;
};

/** 校验 Linux 桌面集成与残留 */
const verifyLinux = (options: CliOptions): InstallCheck[] => {
  const checks: InstallCheck[] = [];
  addFileCheck(checks, 'linux-installer', options.installer, 'Linux 安装包');
  const desktopFile = findLinuxDesktopFile();
  const desktopJudged = judgePresence(options.expect, Boolean(desktopFile));
  checks.push({
    id: 'linux-desktop-file',
    ok: desktopJudged.ok,
    detail: `桌面集成文件：${desktopJudged.label}${desktopFile ? `：${desktopFile}` : ''}`,
  });
  if (desktopFile) {
    const content = readFileSync(desktopFile, 'utf8');
    const requiredMime = [
      'application/x-bittorrent',
      'x-scheme-handler/magnet',
      'x-scheme-handler/yuna',
    ];
    const missing = requiredMime.filter((mime) => !content.includes(mime));
    checks.push({
      id: 'linux-desktop-mime',
      ok: missing.length === 0,
      detail:
        missing.length === 0
          ? '桌面入口 MimeType 完整'
          : `桌面入口缺少 ${missing.join(', ')}`,
    });
    checks.push({
      id: 'linux-desktop-exec',
      ok: /^Exec=.+/m.test(content),
      detail: '桌面入口必须包含 Exec 行',
    });
  }
  const iconPath = path.join(
    homedir(),
    '.local',
    'share',
    'icons',
    'hicolor',
    '256x256',
    'apps',
    'yuna-desktop-integration.png',
  );
  const iconExists = existsSync(iconPath);
  checks.push({
    id: 'linux-desktop-icon',
    ok: !desktopFile || iconExists,
    skipped: !desktopFile,
    detail: desktopFile
      ? `桌面图标${iconExists ? '存在' : '缺失'}：${iconPath}`
      : '桌面集成文件不存在，跳过图标检查',
  });
  const configRoot =
    (process.env.XDG_CONFIG_HOME || '').trim() ||
    path.join(homedir(), NATIVE_HOST_LINUX_CONFIG_SEGMENT);
  const nativeHosts = (
    Object.keys(NATIVE_HOST_LINUX_MANIFEST_DIRECTORIES) as Array<
      keyof typeof NATIVE_HOST_LINUX_MANIFEST_DIRECTORIES
    >
  ).map((browser) => {
    const location = NATIVE_HOST_LINUX_MANIFEST_DIRECTORIES[browser];
    const root = location.root === 'config' ? configRoot : homedir();
    return path.join(
      root,
      location.segments,
      NATIVE_HOST_MANIFEST_FILENAMES[browser],
    );
  });
  const foundHost = nativeHosts.find((item) => existsSync(item));
  const hostJudged = judgePresence(options.expect, Boolean(foundHost));
  checks.push({
    id: 'linux-native-host',
    ok: hostJudged.ok,
    detail: `原生消息主机：${hostJudged.label}${foundHost ? `：${foundHost}` : ''}`,
  });
  if (commandAvailable('xdg-mime')) {
    const result = runCommand('xdg-mime', [
      'query',
      'default',
      'x-scheme-handler/yuna',
    ]);
    const handler = result.stdout.trim();
    const present = result.status === 0 && /yuna/i.test(handler);
    const judged = judgePresence(options.expect, present);
    checks.push({
      id: 'linux-default-handler',
      ok: judged.ok,
      detail: `系统默认 yuna 处理器：${judged.label}（${handler || '未设置'}）`,
    });
  } else {
    checks.push({
      id: 'linux-default-handler',
      ok: true,
      skipped: true,
      detail: '当前环境没有 xdg-mime，跳过默认处理器查询',
    });
  }
  return checks;
};

/** 从对象中读取字符串数组 */
const readStringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

/** 校验 macOS 应用包与残留 */
const verifyMac = (options: CliOptions): InstallCheck[] => {
  const checks: InstallCheck[] = [];
  addFileCheck(checks, 'mac-installer', options.installer, 'macOS 安装包');
  const appPath =
    options.appDir ?? (options.installer?.endsWith('.app')
      ? options.installer
      : undefined);
  if (!appPath) {
    checks.push({
      id: 'mac-app-bundle',
      ok: options.expect !== 'installed',
      skipped: options.expect !== 'installed',
      detail: '未提供 --app-dir；DMG 需挂载或安装后提供 .app 路径',
    });
  } else {
    const present = existsSync(appPath);
    const judged = judgePresence(options.expect, present);
    checks.push({
      id: 'mac-app-bundle',
      ok: judged.ok,
      detail: `应用包${judged.label}：${appPath}`,
    });
    const plistPath = path.join(appPath, 'Contents', 'Info.plist');
    if (present && isNonEmptyFile(plistPath)) {
      const converted = runCommand('plutil', [
        '-convert',
        'json',
        '-o',
        '-',
        plistPath,
      ]);
      let parsed: Record<string, unknown> | null = null;
      if (converted.status === 0) {
        try {
          parsed = JSON.parse(converted.stdout) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }
      if (parsed) {
        const urlTypes: unknown[] = Array.isArray(parsed.CFBundleURLTypes)
          ? parsed.CFBundleURLTypes
          : [];
        const schemes = urlTypes.flatMap((item) => {
          if (typeof item !== 'object' || item === null) return [];
          const record = item as Record<string, unknown>;
          return readStringList(record.CFBundleURLSchemes);
        });
        const docs: unknown[] = Array.isArray(parsed.CFBundleDocumentTypes)
          ? parsed.CFBundleDocumentTypes
          : [];
        const extensions = docs.flatMap((item) => {
          if (typeof item !== 'object' || item === null) return [];
          const record = item as Record<string, unknown>;
          return readStringList(record.CFBundleTypeExtensions);
        });
        const missing = ['yuna', 'magnet'].filter(
          (scheme) => !schemes.includes(scheme),
        );
        checks.push({
          id: 'mac-url-schemes',
          ok: missing.length === 0,
          detail:
            missing.length === 0
              ? 'Info.plist 协议声明完整'
              : `Info.plist 缺少协议：${missing.join(', ')}`,
        });
        checks.push({
          id: 'mac-torrent-association',
          ok: extensions.includes('torrent'),
          detail: extensions.includes('torrent')
            ? 'Info.plist 已声明 .torrent'
            : 'Info.plist 缺少 .torrent 文档类型',
        });
      } else {
        checks.push({
          id: 'mac-info-plist',
          ok: true,
          skipped: true,
          detail: '当前环境无法解析 Info.plist（需要 macOS plutil）',
        });
      }
    }
    if (commandAvailable('codesign')) {
      const signed = runCommand('codesign', ['-dv', '--verbose=2', appPath]);
      const text = `${signed.stdout}\n${signed.stderr}`.trim();
      const valid = signed.status === 0;
      checks.push({
        id: 'mac-signature',
        ok: !options.requireSignature || valid,
        detail: `codesign 状态：${valid ? '已签名' : '未签名或校验失败'}${text ? ` (${text.split(/\r?\n/)[0]})` : ''}`,
      });
    }
  }
  const launchDir = path.join(homedir(), 'Library', 'LaunchAgents');
  const launchEntries = existsSync(launchDir)
    ? readdirSync(launchDir).filter((name) => /yuna/i.test(name))
    : [];
  const launchJudged = judgePresence(
    options.expect,
    launchEntries.length > 0,
  );
  checks.push({
    id: 'mac-launch-agent-residue',
    ok: options.expect === 'installed' ? true : launchJudged.ok,
    detail: `LaunchAgents：${launchJudged.label}${launchEntries.length > 0 ? `：${launchEntries.join(', ')}` : ''}`,
  });
  return checks;
};

/** 汇总校验 */
const runChecks = (options: CliOptions): InstallCheck[] => {
  const host = HOST_PLATFORM[process.platform];
  const checks: InstallCheck[] = [
    {
      id: 'platform-host',
      ok: options.allowPlatformMismatch || host === options.platform,
      detail: `主机平台：${host ?? process.platform}；目标平台：${options.platform}`,
    },
  ];
  if (!options.allowPlatformMismatch && host !== options.platform) {
    return checks;
  }
  if (options.platform === 'win') {
    return [...checks, ...verifyWindows(options)];
  }
  if (options.platform === 'mac') {
    return [...checks, ...verifyMac(options)];
  }
  return [...checks, ...verifyLinux(options)];
};

/** 输出结果 */
const printResult = (options: CliOptions, checks: InstallCheck[]): void => {
  const failed = checks.filter((item) => !item.ok);
  const skipped = checks.filter((item) => item.skipped);
  if (options.json) {
    process.stdout.write(
      `${JSON.stringify({ options, checks, failed: failed.length, skipped: skipped.length }, null, 2)}\n`,
    );
  } else {
    checks.forEach((item) => {
      const mark = item.skipped ? 'SKIP' : item.ok ? 'PASS' : 'FAIL';
      process.stdout.write(`${mark}\t${item.id}\t${item.detail}\n`);
    });
    process.stdout.write(
      `桌面安装/卸载校验：${checks.length - failed.length - skipped.length} 通过，${failed.length} 失败，${skipped.length} 跳过\n`,
    );
    if (skipped.length > 0) {
      process.stdout.write(
        '跳过项未执行实机验证，不得在发布记录中标记为通过。\n',
      );
    }
  }
  if (failed.length > 0) {
    process.exitCode = 1;
  }
  if (options.expect !== 'probe' && skipped.length > 0) {
    process.stderr.write(
      `预期 ${options.expect} 时存在未执行检查，不能判定通过\n`,
    );
    process.exitCode = 1;
  }
};

/** 入口 */
const main = (): void => {
  const options = parseOptions(process.argv.slice(2));
  const checks = runChecks(options);
  printResult(options, checks);
};

try {
  main();
} catch (error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}
