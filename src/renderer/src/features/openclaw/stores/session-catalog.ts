// 会话目录索引 store

export interface SessionCatalogEntry {
  sessionKey: string;
  title: string;
  lastInteractedAt: string;
  status?: string;
}

export type CatalogGroupLabel = '今天' | '昨天' | '本周' | '更早';

export function groupSessionsByTime(sessions: SessionCatalogEntry[]): Map<CatalogGroupLabel, SessionCatalogEntry[]> {
  const groups = new Map<CatalogGroupLabel, SessionCatalogEntry[]>();
  groups.set('今天', []);
  groups.set('昨天', []);
  groups.set('本周', []);
  groups.set('更早', []);

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterdayStart = new Date(todayStart.getTime() - 86400000);
  const weekStart = new Date(todayStart.getTime() - todayStart.getDay() * 86400000);

  for (const session of sessions) {
    const date = new Date(session.lastInteractedAt);
    if (date >= todayStart) {
      groups.get('今天')!.push(session);
    } else if (date >= yesterdayStart) {
      groups.get('昨天')!.push(session);
    } else if (date >= weekStart) {
      groups.get('本周')!.push(session);
    } else {
      groups.get('更早')!.push(session);
    }
  }

  return groups;
}