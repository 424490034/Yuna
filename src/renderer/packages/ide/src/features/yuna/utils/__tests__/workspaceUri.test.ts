import { externalFileUrlString, workspaceRelativeFileUrl } from '../../../../../../agent-chat/src/utils/workspaceUri';

describe('workspaceUri 模型标识换算', () => {
  it('工作区相对路径按根拼接（缺根返回 null）', () => {
    expect(workspaceRelativeFileUrl('D:\\work\\main', 'src\\a.ts')).toBe('file:///D:/work/main/src/a.ts');
    expect(workspaceRelativeFileUrl(null, 'src/a.ts')).toBeNull();
  });

  it('外部文件绝对路径直接转 file URL（与相对路径链路同出口）', () => {
    expect(externalFileUrlString('D:\\outside\\a.ts')).toBe('file:///D:/outside/a.ts');
    expect(externalFileUrlString('  /tmp/outside/a.ts  ')).toBe('file:///tmp/outside/a.ts');
  });
});
