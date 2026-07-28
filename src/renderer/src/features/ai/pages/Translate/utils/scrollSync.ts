// info 滚动同步工具函数
// info 按比例同步输入和输出面板的滚动位置

// info 处理滚动同步
export function handleScrollSync(
  source: HTMLElement,
  target: HTMLElement,
): void {
  if (!source || !target) return;

  const sourceRatio = source.scrollTop / (source.scrollHeight - source.clientHeight);
  const targetScrollMax = target.scrollHeight - target.clientHeight;

  if (targetScrollMax > 0) {
    target.scrollTop = sourceRatio * targetScrollMax;
  }
}

// info 创建输入滚动处理函数
export function createInputScrollHandler(
  inputRef: React.RefObject<HTMLDivElement | null>,
  outputRef: React.RefObject<HTMLDivElement | null>,
): (() => void) | undefined {
  if (!inputRef.current || !outputRef.current) return undefined;

  return () => {
    if (inputRef.current && outputRef.current) {
      handleScrollSync(inputRef.current, outputRef.current);
    }
  };
}

// info 创建输出滚动处理函数
export function createOutputScrollHandler(
  outputRef: React.RefObject<HTMLDivElement | null>,
  inputRef: React.RefObject<HTMLDivElement | null>,
): (() => void) | undefined {
  if (!outputRef.current || !inputRef.current) return undefined;

  return () => {
    if (outputRef.current && inputRef.current) {
      handleScrollSync(outputRef.current, inputRef.current);
    }
  };
}