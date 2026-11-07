/**
 * fileLifecycleTools 测试 — 基于真实临时目录覆盖删除/移动/复制/建目录与守卫审批行为。
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
  executeCopyPath,
  executeCreateDirectory,
  executeDeletePath,
  executeMovePath,
  type FileLifecycleToolDeps,
} from '../fileLifecycleTools';

/** 本套件独占的临时工作区根 */
let workspaceRoot: string;

/** 构造默认依赖：审批恒放行，可按用例覆写 */
function makeDeps(overrides?: Partial<FileLifecycleToolDeps>): FileLifecycleToolDeps {
  // 基础依赖：工作区根 + 必填审批回调
  const base: FileLifecycleToolDeps = { workspaceRoot, approve: async () => true };
  // 合并用例级覆写
  return { ...base, ...overrides };
}

beforeAll(async () => {
  // 在系统临时目录下创建独立根，避免用例间与真实数据互扰
  workspaceRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'file-lifecycle-tools-'));
});

afterAll(async () => {
  // 套件结束后递归清理临时根
  await fs.promises.rm(workspaceRoot, { recursive: true, force: true });
});

describe('executeDeletePath', () => {
  it('删除文件成功并登记触碰', async () => {
    // 准备目标文件与触碰登记收集器
    const target = path.join(workspaceRoot, 'a.txt');
    await fs.promises.writeFile(target, 'hello');
    const touched: string[] = [];
    const deps = makeDeps({ onFileTouch: (rel) => touched.push(rel) });
    // 执行删除
    const result = await executeDeletePath({ path: 'a.txt' }, deps);
    // 摘要包含相对路径，文件已消失，触碰登记收到相对路径
    expect(result).toContain('deleted file: a.txt');
    expect(fs.existsSync(target)).toBe(false);
    expect(touched).toEqual(['a.txt']);
  });

  it('非空目录未传 recursive 被拒且目录保留', async () => {
    // 准备非空目录
    const dir = path.join(workspaceRoot, 'dense-dir');
    await fs.promises.mkdir(dir);
    await fs.promises.writeFile(path.join(dir, 'inner.txt'), 'x');
    // 不带 recursive 删除
    const result = await executeDeletePath({ path: 'dense-dir' }, makeDeps());
    // 返回 recursive_required 错误，目录仍存在
    expect(result).toContain('error recursive_required:');
    expect(result).toContain('dense-dir');
    expect(fs.existsSync(dir)).toBe(true);
  });

  it('recursive 删除嵌套目录成功', async () => {
    // 准备两层嵌套目录
    const dir = path.join(workspaceRoot, 'nested');
    await fs.promises.mkdir(path.join(dir, 'child'), { recursive: true });
    await fs.promises.writeFile(path.join(dir, 'child', 'leaf.txt'), 'leaf');
    // 递归删除
    const result = await executeDeletePath({ path: 'nested', recursive: true }, makeDeps());
    // 摘要为目录删除且目录已消失
    expect(result).toContain('deleted directory: nested');
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('目标不存在返回 not_found', async () => {
    // 删除不存在的路径
    const result = await executeDeletePath({ path: 'ghost.txt' }, makeDeps());
    // 返回 not_found 错误文本
    expect(result).toContain('error not_found:');
  });
});

describe('executeMovePath', () => {
  it('移动文件成功并登记快照', async () => {
    // 准备源文件与快照收集器
    const from = path.join(workspaceRoot, 'mv-src.txt');
    await fs.promises.writeFile(from, 'payload');
    const snapshots: string[] = [];
    const deps = makeDeps({
      registerSnapshot: async (rel) => {
        snapshots.push(rel);
      },
    });
    // 执行移动
    const result = await executeMovePath({ from: 'mv-src.txt', to: 'mv-dst.txt' }, deps);
    // 摘要含两端相对路径
    expect(result).toContain('moved: mv-src.txt -> mv-dst.txt');
    // 源消失，目标保留原内容
    expect(fs.existsSync(from)).toBe(false);
    expect(await fs.promises.readFile(path.join(workspaceRoot, 'mv-dst.txt'), 'utf8')).toBe('payload');
    // 快照按源相对路径登记
    expect(snapshots).toEqual(['mv-src.txt']);
  });

  it('目标存在且未 overwrite 被拒且两端保留', async () => {
    // 准备源与已存在的目标
    const from = path.join(workspaceRoot, 'cf-src.txt');
    const to = path.join(workspaceRoot, 'cf-dst.txt');
    await fs.promises.writeFile(from, 'src');
    await fs.promises.writeFile(to, 'dst');
    // 不带 overwrite 移动
    const result = await executeMovePath({ from: 'cf-src.txt', to: 'cf-dst.txt' }, makeDeps());
    // 返回 already_exists，两端内容均未被改动
    expect(result).toContain('error already_exists:');
    expect(result).toContain('cf-dst.txt');
    expect(await fs.promises.readFile(from, 'utf8')).toBe('src');
    expect(await fs.promises.readFile(to, 'utf8')).toBe('dst');
  });
});

describe('executeCopyPath', () => {
  it('复制文件成功且摘要附字节数', async () => {
    // 准备 12 字节源文件
    await fs.promises.writeFile(path.join(workspaceRoot, 'cp-src.txt'), 'copy-payload');
    // 执行复制
    const result = await executeCopyPath({ from: 'cp-src.txt', to: 'cp-dst.txt' }, makeDeps());
    // 摘要含两端相对路径与字节数
    expect(result).toContain('copied: cp-src.txt -> cp-dst.txt (12 bytes)');
    // 目标内容与源一致
    expect(await fs.promises.readFile(path.join(workspaceRoot, 'cp-dst.txt'), 'utf8')).toBe('copy-payload');
  });

  it('递归复制目录成功', async () => {
    // 准备嵌套源目录
    const srcDir = path.join(workspaceRoot, 'cp-dir-src');
    await fs.promises.mkdir(path.join(srcDir, 'child'), { recursive: true });
    await fs.promises.writeFile(path.join(srcDir, 'child', 'leaf.txt'), 'leaf');
    // 执行目录复制
    const result = await executeCopyPath({ from: 'cp-dir-src', to: 'cp-dir-dst' }, makeDeps());
    // 目录摘要不含字节数，目标嵌套文件存在
    expect(result).toContain('copied: cp-dir-src -> cp-dir-dst');
    expect(result).not.toContain('bytes');
    expect(fs.existsSync(path.join(workspaceRoot, 'cp-dir-dst', 'child', 'leaf.txt'))).toBe(true);
  });
});

describe('executeCreateDirectory', () => {
  it('已存在目录幂等返回摘要', async () => {
    // 预先创建目标目录
    await fs.promises.mkdir(path.join(workspaceRoot, 'mkdir-d'));
    // 重复建目录
    const result = await executeCreateDirectory({ path: 'mkdir-d' }, makeDeps());
    // 幂等返回创建摘要而非错误
    expect(result).toContain('created directory: mkdir-d');
    expect(result).not.toContain('error ');
  });

  it('默认递归创建缺失父目录', async () => {
    // 一次创建两层目录
    const result = await executeCreateDirectory({ path: 'outer/inner' }, makeDeps());
    // 摘要使用 POSIX 相对路径
    expect(result).toContain('created directory: outer/inner');
    // 两层目录均已落盘
    expect(fs.existsSync(path.join(workspaceRoot, 'outer', 'inner'))).toBe(true);
  });
});

describe('守卫与审批', () => {
  it('越界路径被拒', async () => {
    // 构造工作区之外的绝对路径
    const outside = path.resolve(workspaceRoot, '..', 'yuna-outside-probe.txt');
    // 删除越界路径
    const result = await executeDeletePath({ path: outside }, makeDeps());
    // 返回 outside_workspace 错误且未触达目标
    expect(result).toContain('error outside_workspace:');
    expect(fs.existsSync(outside)).toBe(false);
  });

  it('approve=false 返回 approval_denied 且文件保留', async () => {
    // 准备目标文件与拒绝审批依赖
    const target = path.join(workspaceRoot, 'deny.txt');
    await fs.promises.writeFile(target, 'keep');
    const deps = makeDeps({ approve: async () => false });
    // 执行删除
    const result = await executeDeletePath({ path: 'deny.txt' }, deps);
    // 返回审批拒绝错误，文件未被删除
    expect(result).toContain('error approval_denied:');
    expect(result).toContain('deny.txt');
    expect(fs.existsSync(target)).toBe(true);
  });

  it('非字符串路径返回 invalid_path 而非底层异常', async () => {
    // 模拟外部设备传入错误参数名导致 path 缺失
    const result = await executeDeletePath(
      { path: undefined as unknown as string },
      makeDeps(),
    );
    // 返回结构化 invalid_path，而不是 path.resolve 抛出的 TypeError
    expect(result).toContain('error invalid_path:');
  });
});
