type Handler = (payload: unknown) => void;

export const EventEmitter = {
  emit: (event: string, payload?: unknown) => {
    window.dispatchEvent(new CustomEvent(event, { detail: payload }));
  },
  on: (event: string, handler: Handler): (() => void) => {
    const wrapper = (e: Event) => handler((e as CustomEvent).detail);
    window.addEventListener(event, wrapper);
    return () => window.removeEventListener(event, wrapper);
  },
};