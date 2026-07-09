import { ChildProcess } from 'child_process';
import semver from 'semver';
import kill from 'tree-kill';
import { dialog } from 'electron';
import { cmdMap } from './config';
import {
  execSh,
  execPromise,
  execPathSh,
  execPromisePathStr,
  type ExecOutput,
  type OutputStrFn,
} from './execsh';

/** 版本校验结果项 */
type ExecResultItem = {
  success: boolean;
  out: unknown;
  tag: string;
};

/**
 * @file 基础
 */
/**
 * @function 版本校验-默认函数
 */
export async function xlOrderRun() {
  execPromise([
    { cmd: 'node -v', log: '>未检测到node，请安装node>=10！', tag: 'node' },
    { cmd: 'npm -v', log: '>未检测到npm，请安装npm>=6！', tag: 'npm' },
    // { cmd: 'test', log: '>未检测到test，请安装较新版本的test！' },
  ]).then(async (outs: ExecResultItem[] = []) => {
    /**
     * @function outs 这里返回的参数参考以下
     *  [ // 主要返回的是对应npm node的版本
     *      { success: true, out: 'v14.0.0\r\n', tag: 'node' },
     *      { success: true, out: '6.14.4\n', tag: 'npm' }
     *  ]
     */
    const logs = outs.reduce((acc: string[], cur: ExecResultItem) => {
      const { success, tag, out } = cur;
      const version = cmdMap[tag as keyof typeof cmdMap];
      if (success && semver.satisfies(String(out), `< ${version}`)) {
        acc.push(`${tag}版本应该>=${version},请更新后重新运行！`);
      }
      return acc;
    }, []);
    if (outs.some((item: ExecResultItem) => !item.success)) {
      if (logs.length > 0) {
        const strs = logs.join(';');
        dialog.showErrorBox('版本校验失败', strs);
      }
    }
  });
}
/**
 * .@function 指令执行函数
 * @param orderName 指令名称
 * @param commands 指令队列
 * @param path 指令路径
 */
export async function executeOrder(
  orderName: string,
  commands: string,
  outputStr: OutputStrFn,
  path?: string,
) {
  let pathStr = path || '';
  let child: ChildProcess | undefined = undefined;
  if (commands) {
    if (commands.indexOf('&&') === -1) {
      // 单一语句
      // 如果存在路径 调用专用方法
      if (pathStr) {
        pathStr = pathStr.replace(':/', ':');
        child = await execPathSh(
          commands,
          orderName + '执行失败',
          pathStr,
          { stdio: 'pipe' },
          () => {
            outputStr(`Error:${orderName}-${commands}执行终止`, child);
          },
        );
      } else {
        child = await execSh(commands, orderName + '执行失败', () => {
          outputStr(`Error:${orderName}-${commands}执行终止`, child);
        });
      }
      if (child) {
        const runningChild = child;
        let isEnd: boolean = false;
        runningChild.stdout?.on('data', (data: Buffer | string) => {
          isEnd = isOkEnd(runningChild, data && data.toString());
          outputStr(data && data.toString(), runningChild);
        });
        runningChild.stdout?.on('message', (data: unknown) => {
          console.log(data);
        });
        runningChild.stderr?.on('data', (data: Buffer | string) => {
          outputStr(data && data.toString(), runningChild);
        });
        // 子进程关闭事件 保存信息 更新状态
        runningChild.on('close', (code: number) => {
          if (isEnd) {
            outputStr(`子进程退出，退出码 0, 运行成功`, runningChild, true);
            return;
          }
          outputStr(
            `子进程退出，退出码 ${code}, 运行${code === 0 ? '成功' : '失败'}`,
            runningChild,
            true,
          );
        });
        // 子进程关闭事件 保存信息 更新状态
        runningChild.on('message', (code: unknown) => {
          console.log(code);

          // outputStr(
          //   `子进程退出，退出码 ${code}, 运行${code === 0 ? '成功' : '失败'}`,
          //   child,
          //   true
          // );
        });
      }
    } else {
      // 多重语句
      const works = commands.split('&&');
      const cmds = works.map((data) => {
        return {
          cmd: data,
          log: '执行' + data + '终止',
          tag: orderName,
        };
      });
      if (path) {
        pathStr = path.replace(':/', ':');
        await execPromisePathStr(
          outputStr,
          cmds,
          async (_out: ExecOutput, _cmd?: string) => {},
          pathStr,
        );
      } else {
        execPromise(
          cmds,
          async (_out: ExecOutput, _cmd?: string) => {},
          { stdio: 'pipe' },
          outputStr,
        );
      }
    }
  } else {
    dialog.showErrorBox('指令错误', '指令丢失');
  }
  return child;
}
// 额外判断
function isOkEnd(child: ChildProcess, data: string) {
  if (data.indexOf('success Saved lockfile.') !== -1) {
    // 5s后杀死进程
    setTimeout(() => {
      if (child.pid) {
        kill(child.pid, 'SIGKILL');
      }
    }, 5000);
    return true;
  } else if (
    data.indexOf('npm audit fix') !== -1 &&
    data.indexOf('npm audit') !== -1 &&
    data.indexOf('for details') !== -1
  ) {
    // 5s后杀死进程
    setTimeout(() => {
      if (child.pid) {
        kill(child.pid, 'SIGKILL');
      }
    }, 5000);
    return true;
  } else {
    return false;
  }
}
