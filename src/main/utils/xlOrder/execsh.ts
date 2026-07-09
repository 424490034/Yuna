import { ChildProcess } from 'child_process';
import ExecSh from 'exec-sh';
import { dialog } from 'electron';

const { promise: execShPromise } = ExecSh;

type IsShowOut = {
  stdio: ['pipe', 'pipe', 'pipe'] | 'pipe';
};

/** execSh Promise 执行输出对象类型 */
export type ExecOutput = {
  stdout: string;
  stderr: string;
};

/** 输出字符串回调函数类型 */
export type OutputStrFn = (
  str: string,
  child?: ChildProcess | ExecOutput,
  isClose?: boolean,
) => void;

/**
 * ExecSh 执行单条指令，允许传入自定义回调
 * @param command 需要执行的语句
 * @param errLog 执行错误提示语句
 * @param callBack 错误时回调函数
 */
export function execSh(
  command: string,
  errLog: string,
  callBack: (err?: Error | null) => void,
  isShowOut: IsShowOut = { stdio: ['pipe', 'pipe', 'pipe'] },
): ChildProcess {
  // 执行指定命令并隐藏命令输出，若存在指定回调，则执行回调函数；反之则执行默认操作
  return ExecSh(command, isShowOut, (err: Error | null) => {
    if (err && callBack) {
      callBack(err);
    } else if (err) {
      dialog.showErrorBox('执行错误', `${errLog || err.message}`);
    }
  });
}

type CommandsPromise = {
  cmd: string;
  log: string;
  tag: string;
};

/**
 * ExecSh promise 执行，用于多命令同时执行，允许传入自定义回调
 * @param commands 需要执行的语句
 * @param callBack 回调函数
 */
export async function execPromise(
  commands: CommandsPromise[],
  callBack?: (str: ExecOutput, cmd?: string) => void,
  isShowOut: IsShowOut = { stdio: ['pipe', 'pipe', 'pipe'] },
  outputStr?: OutputStrFn,
) {
  return Promise.all(
    commands.map(async (command) => {
      const { cmd, log: _log, tag } = command;
      try {
        /**
         * out = { stderr: '', stdout: '' }
         * stderr 指令执行的错误信息
         * stdout 指令执行成功后的输出
         */
        const out: ExecOutput = await execShPromise(cmd, isShowOut || true);
        if (outputStr) {
          outputStr(out.stdout, out);
        }
        if (callBack) {
          callBack(out, cmd);
        }
        return {
          success: true,
          out: out.stdout,
          tag,
        };
      } catch (error) {
        /**
         * error = { code: 1, stderr: '', stdout: '' }
         * code 错误码
         * stderr 指令执行的错误信息
         * stdout 指令执行成功后的输出
         */
        // 输出指令执行的默认错误
        // 输出指令指定的log
        console.log(`Error:${error}`);
        return {
          success: false,
          out: error,
          tag,
        };
      }
    }),
  );
}

/**
 * ExecSh 执行指定路径单条指令，允许传入自定义回调
 * @param command 需要执行的语句
 * @param errLog 执行错误提示语句
 * @param callBack 错误时回调函数
 */
export function execPathSh(
  command: string,
  errLog: string,
  pathStr: string,
  isShowOut: IsShowOut & { silent?: boolean } = { stdio: 'pipe', silent: true },
  callBack?: (err: Error) => void,
): ChildProcess {
  // 执行指定命令并隐藏命令输出，若存在指定回调，则执行回调函数；反之则执行默认操作
  return ExecSh(
    command,
    { cwd: pathStr, ...isShowOut },
    (err: Error | null, _stdout: string, _stderr: string) => {
      if (err && callBack) {
        callBack(err);
      } else {
        const errorCode = (err as NodeJS.ErrnoException | null)?.code;
        if (err && errorCode && errorCode !== '0') {
          dialog.showErrorBox('执行错误', errLog || String(errorCode));
        }
      }
    },
  );
}

/**
 * ExecSh promise 执行，用于多命令同时执行，允许传入自定义回调
 * @param commands 需要执行的语句
 * @param callBack 回调函数
 */
export async function execPromisePathStr(
  outputStr: OutputStrFn,
  commands: CommandsPromise[],
  callBack: (out: ExecOutput, cmd: string) => void,
  pathStr: string,
  isShowOut: IsShowOut = { stdio: 'pipe' },
) {
  if (Array.isArray(commands)) {
    return Promise.all(
      commands.map(async (command) => {
        const { cmd, log: _log, tag } = command;
        try {
          /**
           * out = { stderr: '', stdout: '' }
           * stderr 指令执行的错误信息
           * stdout 指令执行成功后的输出
           */
          const out: ExecOutput = await execShPromise(cmd, {
            cwd: pathStr,
            ...isShowOut,
          });
          if (outputStr) {
            outputStr(out.stdout, out);
          }
          if (callBack) {
            callBack(out, cmd);
          }
          return {
            success: true,
            out: out.stdout,
            tag,
          };
        } catch (error) {
          /**
           * error = { code: 1, stderr: '', stdout: '' }
           * code 错误码
           * stderr 指令执行的错误信息
           * stdout 指令执行成功后的输出
           */
          // 输出指令执行的默认错误
        // 输出指令指定的log
        console.error(`Exit code:${error}`);
        return {
            success: false,
            out: error,
            tag,
          };
        }
      }),
    );
  }
}
