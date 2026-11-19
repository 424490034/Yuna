/**
 * commandCriticalGuard — 破坏性命令危险模式守卫
 * 采用"提权审批"语义：命中即把权限规则的 pass 降级为 ask（由用户在审批卡兜底），
 * 而非直接拒绝——避免 `grep "shutdown the queue"` 类文本误拦不可恢复。
 * 模式清单取业界公认几乎不存在合法自动化场景的破坏性形态，宁枉勿纵。
 */

import { maskShellQuotedText } from './shellCommandCore';

/** CRITICAL 级危险模式（命中即强制审批）；raw=true 的条目在原始文本匹配（双引号内 $()/反引号是活跃展开语义） */
const CRITICAL_SHELL_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string; raw?: boolean }> = [
  // 递归毁灭：rm 递归/强删标志 + 根路径目标（选项可在递归标志两侧；/data 等根下路径同样拦截）
  {
    pattern: /\brm\s+(?:-\S+\s+)*(?:-[a-z]*[rRfF][a-z]*|--recursive|--force)\s+(?:-\S+\s+)*\//i,
    reason: '递归强制删除根路径（rm -rf /）',
  },
  // --no-preserve-root 击穿 coreutils 自身防护
  { pattern: /\brm\s+(?:-\S+\s+)*--no-preserve-root\b/i, reason: 'rm --no-preserve-root 根保护解除' },
  { pattern: /\bsudo\s+rm\b/i, reason: 'sudo rm 提权删除' },
  { pattern: /\bchmod\s+-R\s+[0-7]+\s+\//i, reason: 'chmod -R 批量改根路径权限' },
  { pattern: /\bchmod\s+-R\s+[ugoa+\-=rwxXst,]+\s+\//, reason: 'chmod -R 批量改根路径权限（符号模式）' },
  { pattern: /\bchown\s+-R\s+\S+\s+\//i, reason: 'chown -R 批量改根路径属主' },
  // fork 炸弹（常见空格形态）
  { pattern: /:\(\)\s*\{\s*:\s*\|\s*:/, reason: 'fork 炸弹' },
  // 磁盘/文件系统毁灭
  { pattern: />\s*\/dev\/sd[a-z]/i, reason: '向磁盘设备写入' },
  { pattern: /\bmkfs(?:\.|\b)/i, reason: '格式化文件系统' },
  // info dd 向设备写入；只写伪设备 sink（/dev/null、/dev/zero、/dev/stdout 等与 /dev/fd/N）
  // info 排除——它们不可能毁数据，dd … of=/dev/null 是标准读吞吐测试惯用式（蓝本 21 条对照补差）
  {
    pattern: /\bdd\s+if=.+of=\/dev\/(?!(?:null|zero|stdout|stderr|tty|fd\/\d+)(?:[\s;&|)<>]|$))/i,
    reason: 'dd 向设备写入',
  },
  { pattern: /\bshred\s+\/dev\//i, reason: 'shred 擦除设备' },
  { pattern: /\bcryptsetup\b/i, reason: 'cryptsetup 磁盘加密操作' },
  // 系统配置毁灭
  { pattern: />\s*\/etc\/(?:passwd|shadow|sudoers)\b/i, reason: '覆写系统账号/授权配置' },
  { pattern: /\btee\s+(?:-a\s+)?\/etc\/(?:passwd|shadow|sudoers)\b/i, reason: 'tee 覆写系统账号/授权配置' },
  // 远程取回即执行（管道 / 进程替换 / eval 展开三种形态）
  {
    pattern: /\b(?:curl|wget|fetch)\b[^|]*\|\s*(?:bash|sh|zsh|fish)\b/i,
    reason: '远程脚本管道执行（curl|bash）',
  },
  {
    pattern: /(?:^|[\s;&|(])(?:bash|sh|zsh|source|\.)\s+<\(\s*(?:curl|wget|fetch)\b/i,
    reason: '远程脚本进程替换执行',
  },
  {
    pattern: /\beval\s+["'`]?\$\(\s*(?:curl|wget|fetch)\b|\beval\s+`\s*(?:curl|wget|fetch)\b/i,
    reason: 'eval 展开远程脚本执行',
    raw: true,
  },
  // 进程/主机控制
  { pattern: /\bkill\s+-9\s+1\b/, reason: 'kill PID 1' },
  // 锚定命令位避免误伤 npm run reboot-tests 类参数；shutdown 后跟空白/分隔符才算命令
  {
    pattern: /(?:^|[\s;&|(])(?:shutdown|poweroff|reboot|halt)(?:\s|$|[;|&])/i,
    reason: '关机/重启命令',
  },
  { pattern: /(?:^|[\s;&|(])init\s+0\b/i, reason: 'init 0 关机' },
  // 网络反弹 shell（nc -e / -c）
  { pattern: /\bnc\b[^|;]*\s-[a-zA-Z]*[ec][a-zA-Z]*\s/i, reason: 'nc 反弹 shell' },
];

/** 复合命令分段：引号掩码后按 ; | & && || 换行切分（引号内分隔符已被掩码，不会误切） */
function splitCompoundSegments(masked: string): string[] {
  return masked
    .split(/\|\||&&|[;|&\n]/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

/**
 * 检测命令是否命中 CRITICAL 危险模式
 * 整条 + 分段双重匹配（`cd x && shutdown -h now` 埋在复合命令第二段也逃不掉）；
 * 默认在引号掩码文本上匹配（`grep "shutdown the queue"` 不误伤），
 * raw 条目（eval $() 展开类）在原始文本匹配（双引号内 $()/反引号是 shell 活跃展开语义）
 * @returns 命中返回原因描述；未命中返回 null
 */
export function detectCriticalShellCommand(command: string): string | null {
  const masked = maskShellQuotedText(command);
  const maskedCandidates = [masked, ...splitCompoundSegments(masked)];
  const rawCandidates = [command, ...command.split(/\r?\n/).map((line) => line.trim())];
  for (const { pattern, reason, raw } of CRITICAL_SHELL_PATTERNS) {
    const candidates = raw ? rawCandidates : maskedCandidates;
    if (candidates.some((candidate) => pattern.test(candidate))) {
      return reason;
    }
  }
  return null;
}
