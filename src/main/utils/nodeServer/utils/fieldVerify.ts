export function fieldVerify<T>(
  verifyT: { parse: (data: T) => void },
  verifyData: T
): T {
  try {
    return verifyT.parse(verifyData) as T;
  } catch (e) {
    throw (e as { errors: string })?.errors || '参数校验错误';
  }
}
