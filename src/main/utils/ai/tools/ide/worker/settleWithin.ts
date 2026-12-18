// info 有界等待工具：释放路径的有界收口，避免浏览器标签 worker 卡住时挂起会话释放

/** 等待 Promise 在时限内结算；超时或失败时返回 undefined */
export async function settleWithin<T>(promise: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  // info 超时触发后原 Promise 仍可能后台继续，但调用方不再等待
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
