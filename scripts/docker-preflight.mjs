import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import process from 'node:process';

/**
 * 解析命令行参数
 * @param {string[]} argv 参数列表
 * @returns {{ root: string, json: boolean, skipDocker: boolean, help: boolean }}
 */
export const parseArgs = (argv) => {
  const result = {
    root: process.cwd(),
    json: false,
    skipDocker: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') {
      result.json = true;
    } else if (arg === '--skip-docker') {
      result.skipDocker = true;
    } else if (arg === '--help' || arg === '-h') {
      result.help = true;
    } else if (arg === '--root') {
      index += 1;
      result.root = path.resolve(argv[index] || process.cwd());
    } else if (arg.startsWith('--root=')) {
      result.root = path.resolve(arg.slice('--root='.length));
    }
  }
  return result;
};

/**
 * 读取文件文本
 * @param {string} file 文件路径
 * @returns {string}
 */
const readText = (file) => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};

/**
 * 解析 .env 文本
 * @param {string} text 文件内容
 * @returns {Record<string, string>} 键值映射
 */
export const parseDotEnv = (text) => {
  const result = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const normalized = line.startsWith('export ')
      ? line.slice('export '.length).trim()
      : line;
    const separator = normalized.indexOf('=');
    if (separator <= 0) {
      continue;
    }
    const name = normalized.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      continue;
    }
    let value = normalized.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      const commentIndex = value.indexOf(' #');
      if (commentIndex >= 0) {
        value = value.slice(0, commentIndex).trim();
      }
    }
    result[name] = value;
  }
  return result;
};

/**
 * 从 compose 中提取必填环境变量
 * @param {string} compose compose 文本
 * @returns {string[]}
 */
export const extractRequiredEnv = (compose) => {
  const names = new Set();
  const required = /\$\{([A-Z0-9_]+):\?[^}]*\}/g;
  let match = required.exec(compose);
  while (match) {
    names.add(match[1]);
    match = required.exec(compose);
  }
  return [...names].sort();
};

/**
 * 检查 Docker CLI 与 Compose 插件
 * @returns {string[]}
 */
export const checkDockerCli = () => {
  const issues = [];
  try {
    execFileSync('docker', ['--version'], { stdio: 'ignore' });
  } catch {
    issues.push(
      'Docker CLI 不可用：请安装 Docker Desktop 或 docker engine，并确认 docker 已加入 PATH；安装后重新打开终端再执行 docker compose up。',
    );
    return issues;
  }
  try {
    execFileSync('docker', ['compose', 'version'], { stdio: 'ignore' });
  } catch {
    issues.push(
      'Docker Compose 插件不可用：请升级 Docker 到包含 compose 插件的版本，或改用 docker-compose 后重新执行。',
    );
    return issues;
  }
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' });
  } catch {
    issues.push(
      'Docker daemon 未运行：请启动 Docker Desktop/daemon，确认当前用户有权限访问 socket，然后重新执行 docker compose up -d --wait。',
    );
  }
  return issues;
};

/**
 * 执行构建前置检查
 * @param {{ root?: string, skipDocker?: boolean }} options 选项
 * @returns {{ ok: boolean, root: string, requiredEnv: string[], missingEnv: string[], issues: string[], guidance: string[] }}
 */
export const runPreflight = (options = {}) => {
  const root = path.resolve(options.root || process.cwd());
  const composePath = path.join(root, 'docker-compose.yml');
  const requiredFiles = [
    'Dockerfile',
    'docker-compose.yml',
    'deploy/nas/server-dependencies.json',
    'deploy/nas/aria2-entrypoint.sh',
    'deploy/nas/generate-sbom.mjs',
    'src/server/web/index.html',
    '.env.example',
  ];
  const issues = [];
  const guidance = [];
  const missingFiles = requiredFiles.filter(
    (file) => !existsSync(path.join(root, file)),
  );
  missingFiles.forEach((file) => {
    issues.push(`缺少构建所需文件：${file}`);
  });
  if (missingFiles.length > 0) {
    guidance.push(
      '请在仓库根目录执行本检查，或使用 --root 指向完整检出目录，避免在裁剪后的构建上下文里运行。',
    );
  }

  const compose = readText(composePath);
  const requiredEnv = extractRequiredEnv(compose);
  const envExample = readText(path.join(root, '.env.example'));
  const dotEnv = parseDotEnv(readText(path.join(root, '.env')));
  const resolveEnvValue = (name) => {
    const processValue = process.env[name];
    if (processValue && String(processValue).trim() !== '') {
      return String(processValue);
    }
    return dotEnv[name] ?? '';
  };
  const missingEnv = requiredEnv.filter(
    (name) => String(resolveEnvValue(name)).trim() === '',
  );
  missingEnv.forEach((name) => {
    issues.push(`缺少必填环境变量：${name}`);
  });
  if (missingEnv.length > 0) {
    guidance.push(
      '复制 .env.example 为 .env 并填写 ARIA2_SECRET 与 YUNA_AUTH_TOKEN，或设置真实进程环境变量后重新执行；不要复用示例默认值。',
    );
    const absentExample = missingEnv.filter(
      (name) => !new RegExp(`^${name}=`, 'm').test(envExample),
    );
    absentExample.forEach((name) => {
      issues.push(`.env.example 未声明 ${name}，请补充后再分发部署说明`);
    });
  }

  if (requiredEnv.length === 0) {
    issues.push('docker-compose.yml 未声明任何必填环境变量，无法阻止空密钥部署');
    guidance.push(
      '在 compose 中使用 ${VAR:?错误提示} 声明密钥，确保缺失时立即失败并输出恢复指引。',
    );
  }

  if (!options.skipDocker) {
    issues.push(...checkDockerCli());
  }

  return {
    ok: issues.length === 0,
    root,
    requiredEnv,
    missingEnv,
    issues,
    guidance,
  };
};

/**
 * 输出帮助
 */
const printHelp = () => {
  process.stdout.write(
    [
      '用法：node scripts/docker-preflight.mjs [--root <dir>] [--json] [--skip-docker]',
      '',
      '检查 Dockerfile、compose、构建上下文文件与必填密钥，失败时输出恢复指引。',
      '--skip-docker 仅校验文件与环境变量，不探测本机 Docker。',
      '',
    ].join('\n'),
  );
};

/**
 * 主入口
 */
const main = () => {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }
  const report = runPreflight(args);
  if (args.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (report.ok) {
    process.stdout.write(
      `Docker 构建前置检查通过：${report.requiredEnv.join(', ') || '无必填变量'}\n`,
    );
  } else {
    process.stdout.write('Docker 构建前置检查失败：\n');
    report.issues.forEach((issue) => {
      process.stdout.write(`- ${issue}\n`);
    });
    if (report.guidance.length > 0) {
      process.stdout.write('\n恢复指引：\n');
      report.guidance.forEach((item) => {
        process.stdout.write(`- ${item}\n`);
      });
    }
  }
  if (!report.ok) {
    process.exitCode = 1;
  }
};

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  main();
}
