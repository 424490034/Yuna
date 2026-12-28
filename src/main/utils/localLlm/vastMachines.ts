/**
 * vast.ai 机器的忽略 / 收藏列表（`vast-machines.json`，version 1）。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  FavoriteMachine,
  IgnoredMachine,
  MachineLists,
  RemoteOffer,
} from '../../../shared/localLlm/remote';

// 应用标识
export const IGNORE_APP_ID = 'local-llm';
const FILE_NAME = 'vast-machines.json';
// 自动挑选时收藏机器允许比最低价贵出的比例
export const FAVORITE_PRICE_MARGIN = 0.15;
const MAX_NOTE = 200;
const SUPPORTED_VERSION = 1;

// 列表文件路径
export function ignoreFilePath(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): string {
  const own = env.LOCAL_LLM_VAST_MACHINES_FILE;
  if (own && own.trim()) return own;
  // info 应用运行期会设置 YUNA_USER_DATA_DIR；存在时跟随当前 userData 目录
  const userDataDir = env.YUNA_USER_DATA_DIR?.trim();
  if (userDataDir) {
    return path.join(userDataDir, 'local-llm', FILE_NAME);
  }
  if (platform === 'win32') {
    return path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'local-llm', FILE_NAME);
  }
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'local-llm', FILE_NAME);
}

// 合法的机器 id
export function machineKey(v: unknown): number | null {
  if (typeof v === 'string') {
    if (!/^[0-9]+$/.test(v)) return null;
    v = Number(v);
  }
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

type Parsed = { ok: true; doc: Record<string, unknown> } | { ok: false; reason: string };

// 解析文件
function parseFile(text: string): Parsed {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { ok: false, reason: 'the file is not valid JSON' };
  }
  if (!isObject(json)) return { ok: false, reason: 'the file is not a JSON object' };
  const v = json.version;
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    return { ok: false, reason: 'the file has no version number' };
  }
  if (v > SUPPORTED_VERSION) {
    return {
      ok: false,
      reason: `the file is version ${v}, newer than this app understands (${SUPPORTED_VERSION})`,
    };
  }
  for (const k of ['ignored', 'favorites']) {
    if (k in json && !isObject(json[k])) return { ok: false, reason: `the ${k} entry is not an object` };
  }
  return { ok: true, doc: json };
}

// 解析条目
function entriesOf(map: unknown): FavoriteMachine[] {
  const out: FavoriteMachine[] = [];
  for (const [k, raw] of Object.entries(isObject(map) ? map : {})) {
    const machineId = machineKey(k);
    if (machineId === null || !isObject(raw)) continue;
    const host = typeof raw.host_id === 'number' && Number.isSafeInteger(raw.host_id) ? raw.host_id : null;
    out.push({
      machineId,
      added: typeof raw.added === 'string' ? raw.added : '',
      note: typeof raw.note === 'string' ? raw.note.slice(0, MAX_NOTE) : '',
      app: typeof raw.app === 'string' ? raw.app : '',
      gpu: typeof raw.gpu === 'string' ? raw.gpu : '',
      hostId: host,
      dph: typeof raw.dph === 'number' && Number.isFinite(raw.dph) && raw.dph >= 0 ? raw.dph : null,
    });
  }
  return out.sort((a, b) => a.machineId - b.machineId);
}

// 文件里的两个列表；同时在两边的只算忽略
function listsOf(doc: Record<string, unknown>): MachineLists {
  const ignored: IgnoredMachine[] = entriesOf(doc.ignored).map(({ dph: _d, ...m }) => m);
  const ids = new Set(ignored.map((m) => m.machineId));
  return {
    ignored,
    favorites: entriesOf(doc.favorites).filter((m) => !ids.has(m.machineId)),
    error: null,
  };
}

const EMPTY: MachineLists = { ignored: [], favorites: [], error: null };

// 读取列表（每次搜索都读新的；不抛错，损坏时返回空列表与原因）
export async function readMachines(filePath: string = ignoreFilePath()): Promise<MachineLists> {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await fs.readFile(filePath));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY;
    return {
      ...EMPTY,
      error: `The vast.ai machine list could not be read: the file could not be opened (${(error as Error).message})`,
    };
  }
  const parsed = parseFile(text);
  if (!parsed.ok) {
    return { ...EMPTY, error: `The vast.ai machine list could not be read: ${parsed.reason}` };
  }
  return listsOf(parsed.doc);
}

// 更新请求
export interface IgnoreRequest {
  machineId: number;
  note?: string;
  gpu?: string;
  hostId?: number | null;
  dph?: number | null;
}

const keyOf = (map: Record<string, unknown>, id: number): string =>
  Object.keys(map).find((k) => machineKey(k) === id) ?? String(id);
const dropId = (map: Record<string, unknown>, id: number): void => {
  for (const k of Object.keys(map)) if (machineKey(k) === id) delete map[k];
};

// 加入一个列表并移出另一个
function mark(
  target: Record<string, unknown>,
  other: Record<string, unknown>,
  req: IgnoreRequest,
  id: number,
  note: string,
  favorite: boolean,
): void {
  dropId(other, id);
  const key = keyOf(target, id);
  const old = target[key];
  if (isObject(old)) {
    if (note) target[key] = { ...old, note };
    return;
  }
  const entry: Record<string, unknown> = {
    added: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    note,
    app: IGNORE_APP_ID,
  };
  if (req.gpu && req.gpu.trim()) entry.gpu = req.gpu.trim().slice(0, 80);
  const host = machineKey(req.hostId);
  if (host !== null) entry.host_id = host;
  if (favorite && typeof req.dph === 'number' && Number.isFinite(req.dph) && req.dph >= 0) {
    entry.dph = req.dph;
  }
  target[key] = entry;
}

// 校验请求
function checked(req: IgnoreRequest): { id: number; note: string } {
  const id = machineKey(req.machineId);
  if (id === null) throw new Error('That machine id is not valid, so it cannot be marked.');
  const note = (req.note ?? '').trim();
  if (note.length > MAX_NOTE) {
    throw new Error(`The note is too long (at most ${MAX_NOTE} characters).`);
  }
  return { id, note };
}

// 读取 → 修改 → 写回
async function update(
  filePath: string,
  change: (ignored: Record<string, unknown>, favorites: Record<string, unknown>) => void,
): Promise<MachineLists> {
  let doc: Record<string, unknown> = { version: SUPPORTED_VERSION, ignored: {}, favorites: {} };
  try {
    const text = await fs.readFile(filePath, 'utf8');
    const parsed = parseFile(text);
    if (!parsed.ok) {
      throw new Error(`The vast.ai machine list could not be read, so it was left as it is: ${parsed.reason}`);
    }
    doc = parsed.doc;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const ignored = isObject(doc.ignored) ? { ...doc.ignored } : {};
  const favorites = isObject(doc.favorites) ? { ...doc.favorites } : {};
  change(ignored, favorites);
  const next = { ...doc, version: SUPPORTED_VERSION, ignored, favorites };
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return listsOf(next);
}

// 忽略一台机器（同时移出收藏）
export async function addIgnored(req: IgnoreRequest, filePath: string = ignoreFilePath()): Promise<MachineLists> {
  const { id, note } = checked(req);
  return update(filePath, (ignored, favorites) => mark(ignored, favorites, req, id, note, false));
}

// 收藏一台机器（同时移出忽略）
export async function addFavorite(req: IgnoreRequest, filePath: string = ignoreFilePath()): Promise<MachineLists> {
  const { id, note } = checked(req);
  return update(filePath, (ignored, favorites) => mark(favorites, ignored, req, id, note, true));
}

// 取消忽略
export async function removeIgnored(machineId: number, filePath: string = ignoreFilePath()): Promise<MachineLists> {
  const id = machineKey(machineId);
  if (id === null) throw new Error('That machine id is not valid.');
  return update(filePath, (ignored) => dropId(ignored, id));
}

// 取消收藏
export async function removeFavorite(machineId: number, filePath: string = ignoreFilePath()): Promise<MachineLists> {
  const id = machineKey(machineId);
  if (id === null) throw new Error('That machine id is not valid.');
  return update(filePath, (_ignored, favorites) => dropId(favorites, id));
}

// 收藏在前，各组保持原顺序；并标上 favorite
export function pinFavorites(offers: RemoteOffer[], favorites: ReadonlySet<number>): RemoteOffer[] {
  const flagged = offers.map((o) =>
    o.machineId > 0 && favorites.has(o.machineId) ? { ...o, favorite: true } : o,
  );
  return [...flagged.filter((o) => o.favorite), ...flagged.filter((o) => !o.favorite)];
}

// 自动挑选：在最低价 (1 + 15%) 以内的最便宜收藏机器胜出，否则用 base
export function pickWithFavorites(
  candidates: RemoteOffer[],
  base: RemoteOffer | null,
  favorites: ReadonlySet<number>,
): RemoteOffer | null {
  if (!base) return null;
  const limit = base.dollarsPerHour > 0 ? base.dollarsPerHour * (1 + FAVORITE_PRICE_MARGIN) : base.dollarsPerHour;
  let best: RemoteOffer | null = null;
  for (const o of candidates) {
    if (o.machineId <= 0 || !favorites.has(o.machineId) || o.dollarsPerHour > limit + 1e-9) continue;
    if (!best || o.dollarsPerHour < best.dollarsPerHour) best = o;
  }
  return best ?? base;
}
