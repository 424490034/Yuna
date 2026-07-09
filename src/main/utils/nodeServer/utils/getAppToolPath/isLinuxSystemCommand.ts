/**
 * 判断是否为Linux系统命令
 */
export function isLinuxSystemCommand(commandName: string): boolean {
  const systemCommands = [
    'ls',
    'cd',
    'pwd',
    'mkdir',
    'rmdir',
    'rm',
    'cp',
    'mv',
    'cat',
    'grep',
    'find',
    'chmod',
    'chown',
    'ps',
    'kill',
    'top',
    'df',
    'du',
    'mount',
    'umount',
    'tar',
    'gzip',
    'gunzip',
    'ssh',
    'scp',
    'wget',
    'curl',
  ];

  return systemCommands.includes(commandName);
}
