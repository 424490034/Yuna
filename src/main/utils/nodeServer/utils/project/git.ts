import { executeOrder } from '../../../xlOrder';
import { readGitBranchRefs } from './gitRefs';

/**
 * @function git相关操作函数
 * @param gitPath 需要转化的git地址
 * @returns git仓库名称
 */
export function getGitName(gitPath: string) {
  const nameLength = gitPath.lastIndexOf('/');
  const gitLength = gitPath.indexOf('.git');
  return gitPath.slice(nameLength + 1, gitLength);
}

/**
 * @function git对应分支逻辑获取
 * @param localPath 本地项目地址
 */
export async function getGitList(localPath: string): Promise<string[]> {
  if (!localPath) {
    return [];
  }
  // info 先直接读 refs：项目列表会按项目并发调用，子进程冷启动才是 P95 的根因
  try {
    const refs = await readGitBranchRefs(localPath);
    if (refs) {
      return [...refs.locals, ...refs.remotes.map((name) => `remotes/${name}`)];
    }
    // info 没有 .git 的普通目录无需再 spawn git，直接返回空分支列表
    return [];
  } catch {
    // info 读取异常时回退命令行，兼容特殊 gitdir 形态
  }
  return getGitListByCommand(localPath);
}

/** 命令行兜底：仅用于 refs 读取无法识别的仓库 */
function getGitListByCommand(localPath: string): Promise<string[]> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (list: string[]) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(list);
      }
    };

    const timer = setTimeout(() => {
      // 超时兜底，避免长期卡住
      finish([]);
    }, 7000);

    executeOrder(
      `git分支获取`,
      'git branch -a',
      (data: string) => {
        // 进程关闭信息，无论成功或失败都要结束等待
        if (data.indexOf('子进程') !== -1) {
          // 失败返回空数组；成功情况下若之前未解析到输出，也兜底返回空数组
          finish([]);
          return;
        }

        // 非git仓库或错误输出
        if (/fatal|not a git repository/i.test(data)) {
          finish([]);
          return;
        }

        // 兼容 main 分支；若既无 master 也无 main，则按空处理
        if (data.indexOf('master') === -1 && data.indexOf('main') === -1) {
          finish([]);
          return;
        }

        const strAry = formatGitList(data);
        finish(strAry);
      },
      localPath
    );
  });
}

/**
 * @function 转换git命令获取到的所有分支并返回数组
 * @param data 当前项目的所有git分支
 */
function formatGitList(data: string) {
  const str = data.split('').map((item: string) => {
    if (item === ' ') {
      return '烎';
    }
    if (item === '↵') {
      return '烎';
    }
    if (item === '*') {
      return '烎';
    }
    return item;
  });
  let formatAry = str.join('').split('烎');
  const appointIndex = formatAry.indexOf('->');
  formatAry = formatAry.filter((cstr: string, index: number) => {
    if (
      index === appointIndex ||
      index === appointIndex - 1 ||
      index === appointIndex + 1
    ) {
      return false;
    } else {
      return !!cstr.length;
    }
  });
  const strAry = formatAry.map((item: string) => {
    const results = item.split('').map((res: string) => {
      if (res === '烎') {
        return '';
      }
      if (res === '\n') {
        return '';
      }
      return res;
    });
    const endResult = results.join('');
    return endResult;
  });
  return strAry;
}
