// info 启动副指令安全校验（跨进程共享：主进程启动器与渲染层启动前共用同一白名单）

// info 启动副指令安全白名单（字母数字、空白与 CLI 常见 flag 字符，不含换行与 shell 元字符，防注入）
export const SAFE_LAUNCH_PARAMETERS = /^[A-Za-z0-9 \t\-_.:/=@,]+$/;

/** 判断启动副指令是否安全（空串视为未配置，返回 true） */
export function isSafeLaunchParameters(value: string): boolean {
  return value === '' || SAFE_LAUNCH_PARAMETERS.test(value);
}
