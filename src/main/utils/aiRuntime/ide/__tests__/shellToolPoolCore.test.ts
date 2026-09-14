import {
  checkCommandSideEffects,
  clampCommandTimeout,
  truncateCommandOutput,
} from '../chat/shellCommandCore';
import { buildSpecialistToolNames } from '../team/teamToolPoolCore';

describe('shellCommandCore 命令执行纯核心', () => {
  it('checkCommandSideEffects 阻断重定向/tee/sed -i', () => {
    expect(checkCommandSideEffects('')).toContain('命令为空');
    expect(checkCommandSideEffects('echo hi > out.txt')).toContain('重定向');
    expect(checkCommandSideEffects('cat a >> b')).toContain('重定向');
    // info fd 前缀重定向（旧正则 ^|[\s;|&]> 对数字前缀失守）
    expect(checkCommandSideEffects('xxx 2>err.txt')).toContain('重定向');
    expect(checkCommandSideEffects('xxx 1>out.log')).toContain('重定向');
    expect(checkCommandSideEffects('cmd 2>&1 > /tmp/x')).toContain('重定向');
    expect(checkCommandSideEffects('cmd > "out.txt"')).toContain('重定向');
    expect(checkCommandSideEffects('ps aux | tee log.txt')).toContain('tee');
    expect(checkCommandSideEffects("sed -i 's/a/b/' f.ts")).toContain('sed -i');
    expect(checkCommandSideEffects('git status')).toBeNull();
    expect(checkCommandSideEffects('npm test')).toBeNull();
    expect(checkCommandSideEffects('echo "a > b"')).toBeNull();
    // info 无副作用重定向目标放行（对齐 Async allowedRedirectTarget）
    expect(checkCommandSideEffects('npm test >/dev/null 2>&1')).toBeNull();
    expect(checkCommandSideEffects('node build.js > NUL')).toBeNull();
    expect(checkCommandSideEffects('prog 2>/dev/null')).toBeNull();
  });

  it('clampCommandTimeout 钳制到默认/下限/上限', () => {
    expect(clampCommandTimeout(undefined)).toBe(120_000);
    expect(clampCommandTimeout(-1)).toBe(120_000);
    expect(clampCommandTimeout(Number.NaN)).toBe(120_000);
    expect(clampCommandTimeout(1)).toBe(500);
    expect(clampCommandTimeout(5_000)).toBe(5_000);
    expect(clampCommandTimeout(999_999)).toBe(600_000);
  });

  it('truncateCommandOutput 保尾部并附省略提示', () => {
    expect(truncateCommandOutput('short')).toBe('short');
    const long = `${'x'.repeat(99_999)}tail`;
    const truncated = truncateCommandOutput(long);
    // info 保尾部语义（对齐 Async 环形缓冲）：尾部原文保留 + 头部省略提示（英文，对齐工具输出语言约定）
    expect(truncated).toContain('head');
    expect(truncated).toContain('omitted');
    expect(truncated).toContain('tail');
  });
});

describe('teamToolPoolCore 专家工具池', () => {
  const base = [
    'read_file',
    'glob',
    'grep',
    'write_file',
    'edit_file',
    'run_command',
    'web__search',
    'request_from_peer',
    'escalate_to_lead',
  ];

  it('白名单非空才过滤，缺省全量', () => {
    expect(buildSpecialistToolNames(base, undefined).length).toBe(base.length);
    expect(buildSpecialistToolNames(base, []).length).toBe(base.length);
    const filtered = buildSpecialistToolNames(base, ['read_file', 'grep']);
    // info 通信工具强制补回
    expect(filtered).toContain('request_from_peer');
    expect(filtered).toContain('escalate_to_lead');
    expect(filtered).not.toContain('write_file');
  });

  it('discuss 任务强制只读子集', () => {
    const discuss = buildSpecialistToolNames(base, undefined, 'discuss');
    expect(discuss).toContain('read_file');
    expect(discuss).toContain('request_from_peer');
    expect(discuss).not.toContain('write_file');
    expect(discuss).not.toContain('run_command');
  });

  it('discuss 只读子集含 view_image（图片证据可读）', () => {
    const withImage = [...base, 'view_image'];
    const discuss = buildSpecialistToolNames(withImage, undefined, 'discuss');
    expect(discuss).toContain('view_image');
  });

  it('deliver 任务白名单含写工具时保留', () => {
    const deliver = buildSpecialistToolNames(base, ['read_file', 'write_file'], 'deliver');
    expect(deliver).toContain('write_file');
    expect(deliver).not.toContain('run_command');
  });

  it('主对话专属工具强制剥离（plan_submit_draft）', () => {
    const withPlanTool = [...base, 'plan_submit_draft'];
    // info 空白名单全量路径同样剥离（对齐 Async 团队专家工具面）
    expect(buildSpecialistToolNames(withPlanTool, undefined)).not.toContain('plan_submit_draft');
    // info 白名单显式携带也无法进入（强制剥离优先于白名单）
    expect(buildSpecialistToolNames(withPlanTool, ['plan_submit_draft'])).not.toContain(
      'plan_submit_draft',
    );
  });
});
