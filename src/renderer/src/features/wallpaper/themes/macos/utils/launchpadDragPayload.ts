import { App, SystemDockType } from '../consts/dock';

export type LaunchpadDragSource = 'system' | 'yuna' | 'yuan' | 'desktop';

export type LaunchpadDragPayload = {
  app: App;
  source: LaunchpadDragSource;
  sessionId: string;
};

export const LAUNCHPAD_APP_DRAG_MIME = 'application/x-yuna-launchpad-app';

const createDragSessionId = (): string => {
  const cryptoApi = globalThis.crypto;

  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

const LAUNCHPAD_DRAG_SESSION_ID = createDragSessionId();

export const isSystemDockType = (value: string): value is SystemDockType => {
  return Object.values(SystemDockType).includes(value as SystemDockType);
};

export const serializeLaunchpadDragPayload = (params: {
  payload: Omit<LaunchpadDragPayload, 'sessionId'>;
}): string => {
  return JSON.stringify({
    ...params.payload,
    sessionId: LAUNCHPAD_DRAG_SESSION_ID,
  });
};

export const parseLaunchpadDragPayload = (params: {
  rawPayload: string;
}): LaunchpadDragPayload | null => {
  try {
    const parsedPayload = JSON.parse(params.rawPayload) as Partial<LaunchpadDragPayload>;
    const app = parsedPayload.app;

    if (parsedPayload.sessionId !== LAUNCHPAD_DRAG_SESSION_ID) return null;
    if (!app) return null;
    if (typeof app.id !== 'string' || app.id.length === 0 || app.id.length > 500) return null;
    if (typeof app.name !== 'string' || app.name.length === 0 || app.name.length > 120) return null;
    if (typeof app.icon !== 'string' || app.icon.length > 500) return null;
    if (!isSystemDockType(String(app.type))) return null;
    if (parsedPayload.source !== 'system' && parsedPayload.source !== 'yuna' && parsedPayload.source !== 'yuan' && parsedPayload.source !== 'desktop') return null;

    return {
      app: {
        id: app.id,
        name: app.name,
        icon: app.icon,
        isRunning: false,
        isMinimized: false,
        type: app.type,
      },
      source: parsedPayload.source,
      sessionId: parsedPayload.sessionId,
    };
  } catch {
    return null;
  }
};
