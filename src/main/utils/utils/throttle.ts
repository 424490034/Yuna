type ThrottleOptions = {
  leading?: boolean;
  trailing?: boolean;
};

export function throttle<Arguments extends Array<unknown>, ReturnType, This>(
  func: (this: This, ...args: Arguments) => ReturnType,
  wait: number,
  options: ThrottleOptions = {}
): <T extends This>(this: T, ...args: Arguments) => void {
  let timeout: number | null;
  let context: This | null;
  let args: Arguments | null;
  let previous = 0;

  const later = () => {
    previous = options.leading === false ? 0 : +new Date();
    timeout = null;
    func.apply(context as This, args as Arguments);
    if (!timeout) {
      context = null;
      args = null;
    }
  };

  const throttled = function throttled<T extends This>(
    this: T,
    ...rest: Arguments
  ) {
    const now = +new Date();
    if (!previous && options.leading === false) {
      previous = now;
    }
    const remaining = wait - (now - previous);

    // eslint-disable-next-line  @typescript-eslint/no-this-alias
    context = this;

    args = rest;

    if (remaining <= 0 || remaining > wait) {
      if (timeout) {
        clearTimeout(timeout);
        timeout = null;
      }

      previous = now;

      func.apply(context as This, args as Arguments);

      if (!timeout) {
        context = null;
        args = null;
      }
    } else if (!timeout && options.trailing !== false) {
      timeout = setTimeout(later, remaining) as unknown as number;
    }
  };

  return throttled;
}
