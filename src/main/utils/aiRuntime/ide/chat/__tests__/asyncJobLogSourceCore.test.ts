/** asyncJobLogSourceCore 测试：重定向文件与管道日志来源标注。 */

import {
  parseRedirectTarget,
  resolveJobLogSource,
} from '../asyncJobLogSourceCore';

describe('parseRedirectTarget', () => {
  it('解析标准输出重定向并忽略 FD 复制', () => {
    expect(parseRedirectTarget('npm run build > build.log 2>&1')).toBe('build.log');
  });

  it('排除空设备与直接回复通道', () => {
    expect(parseRedirectTarget('node x.js > /dev/null')).toBeUndefined();
    expect(parseRedirectTarget('deploy > out://done')).toBeUndefined();
  });

  it('解析错误输出追加与带引号目标', () => {
    expect(parseRedirectTarget('cmd 2> err.log')).toBe('err.log');
    expect(parseRedirectTarget('echo hi >> "out file.log" 2>&1')).toBe('out file.log');
  });

  it('纯管道不视为重定向文件', () => {
    expect(parseRedirectTarget('cat a | grep b')).toBeUndefined();
  });
});

describe('resolveJobLogSource', () => {
  it('有文件重定向时标注文件路径', () => {
    expect(resolveJobLogSource('make > build.log')).toEqual({
      kind: 'file',
      path: 'build.log',
    });
  });

  it('无重定向时标注 stdout/stderr 管道', () => {
    expect(resolveJobLogSource('npm test')).toEqual({
      kind: 'pipe',
      producer: 'command stdout/stderr',
      consumer: 'job output buffer',
    });
  });

  it('缺省命令文本按管道处理', () => {
    expect(resolveJobLogSource(undefined).kind).toBe('pipe');
  });
});
