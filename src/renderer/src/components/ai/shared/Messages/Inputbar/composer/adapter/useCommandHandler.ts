import { useEffect } from 'react';

export function useCommandHandler(
  command: string,
  handler: () => void,
  _options?: { enabled?: boolean },
): void {
  useEffect(() => {
    const wrapper = () => handler();
    window.addEventListener(command, wrapper);
    return () => window.removeEventListener(command, wrapper);
  }, [command, handler]);
}