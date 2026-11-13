/**
 * 分享测试样例
 *
 * 口径：覆盖路径、URL、密钥、主机名、用户名五类字段，供密封包与脱敏用例复用。
 */
import type { ShareSnapshot } from '../../shareTypes';

/** 构造包含敏感字段的样例快照 */
export function createSampleSnapshot(): ShareSnapshot {
  return {
    schema: 'yuna-session-share',
    schemaVersion: 1,
    title: '排查登录问题',
    createdAt: 1700000000000,
    context: {
      cwd: 'C:\\Users\\alice\\work\\project',
      hostname: 'api.dev.example.com',
      username: 'alice',
      urls: ['https://bob:pw@10.0.0.8/api?token=sk-abcdefghijklmnopqrstuvwxyz&page=2'],
    },
    messages: [
      {
        role: 'user',
        content: '请检查 token=sk-abcdefghijklmnopqrstuvwxyz 的配置',
        at: 1700000001000,
      },
      {
        role: 'assistant',
        content: '读取文件',
        at: 1700000002000,
        toolName: 'read',
        toolArguments: {
          file_path: 'C:\\Users\\alice\\work\\project\\src\\main.ts',
          workspace: 'D:\\code\\project\\src\\index.ts',
          url: 'https://api.dev.example.com/v1?key=abc123&page=2',
          token: 'super-secret-value',
          hostname: 'localhost',
          username: 'alice',
          nested: { password: 'p@ss', note: 'ok' },
        },
        toolResult: '输出 token sk-abcdefghijklmnopqrstuvwxyz',
      },
    ],
  };
}
