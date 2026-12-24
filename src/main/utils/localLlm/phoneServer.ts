/**
 * 手机访问的 WebSocket 服务：配对码验证、连接限速与锁定、心跳、按通道应答。
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { PHONE_EVENTS, PHONE_PATH, PHONE_PROTOCOL, type PhoneClient } from '../../../shared/localLlm/phone';

// hello 超时
const HELLO_TIMEOUT_MS = 10_000;
// 心跳间隔
const PING_MS = 25_000;
// 落后太多的连接直接断开（手机会重连）
const MAX_BUFFERED = 16 * 1024 * 1024;
// 同一地址允许的错码次数
const MAX_FAILURES = 10;
// 错码过多后的锁定时长
const LOCKOUT_MS = 10 * 60_000;
// 等待 hello 的连接总数上限
const MAX_PENDING = 16;
// 同一地址等待 hello 的连接上限
const MAX_PENDING_PER_ADDRESS = 8;

// 只允许手机应用（本机 WebView）或非浏览器客户端握手
export function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  return /^(https?|capacitor):\/\/localhost(:\d+)?$/i.test(origin);
}

// 服务端要实现的调用面
export interface PhoneHost {
  // 应答一次调用；owner 为 'phone:<clientId>'，拒绝时抛错
  invoke(owner: string, channel: string, args: unknown[]): Promise<unknown>;
  version: string;
  // 显示在手机上的机器名
  name: string;
}

// 一个已配对连接
interface Conn {
  info: PhoneClient;
  ws: WebSocket;
  alive: boolean;
  owner: string;
  // 建立顺序（不是配对顺序）
  opened: number;
  // 进行中的请求
  running: Set<Promise<void>>;
}

// 生成配对码
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

const digest = (s: string): Buffer => createHash('sha256').update(s).digest();

// 定长比较配对码
export function tokenMatches(given: unknown, expected: string): boolean {
  return typeof given === 'string' && !!expected && timingSafeEqual(digest(given), digest(expected));
}

// 手机 WebSocket 服务
export class PhoneServer {
  private servers: Server[] = [];
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  private readonly conns = new Map<string, Conn>();
  // 尚未配对、等待 hello 的连接与来源地址
  private readonly pending = new Map<WebSocket, string>();
  private readonly failures = new Map<string, { count: number; until: number }>();
  private token = '';
  private openedCount = 0;
  private pinger: NodeJS.Timeout | null = null;

  constructor(
    private readonly host: PhoneHost,
    private readonly onClientsChanged: (clients: PhoneClient[]) => void,
  ) {}

  // 是否正在监听
  get listening(): boolean {
    return this.servers.length > 0;
  }

  // 实际监听端口（请求 0 时由系统分配）
  get port(): number | undefined {
    return (this.servers[0]?.address() as AddressInfo | null)?.port;
  }

  // 已连接客户端
  clients(): PhoneClient[] {
    return [...this.conns.values()].map((c) => c.info);
  }

  // 在每个地址上监听（替换旧监听）
  async listen(addresses: string[], port: number, token: string): Promise<void> {
    await this.close();
    this.token = token;
    try {
      for (const address of addresses) this.servers.push(await this.listenOn(address, port));
    } catch (error) {
      await this.close();
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EADDRINUSE') {
        throw new Error(`Port ${port} is already used by another program. Choose another port.`);
      }
      if (code === 'EADDRNOTAVAIL') {
        throw new Error('The listen address is not available on this computer.');
      }
      throw error;
    }
    this.pinger = setInterval(() => this.ping(), PING_MS);
    this.pinger.unref?.();
  }

  // 换配对码：旧码连接的手机全部断开
  setToken(token: string): void {
    this.token = token;
    for (const c of this.conns.values()) c.ws.close(4001, 'The pairing code changed.');
  }

  // 断开一个手机
  disconnect(clientId: string): void {
    this.conns.get(clientId)?.ws.close(4002, 'Disconnected on the computer.');
  }

  // 停止监听
  async close(): Promise<void> {
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
    const gone = [...this.conns.values()];
    for (const c of gone) c.ws.terminate();
    this.conns.clear();
    for (const ws of this.pending.keys()) ws.terminate();
    this.pending.clear();
    const servers = this.servers;
    this.servers = [];
    await Promise.all(
      servers.map(
        (s) =>
          new Promise<void>((resolve) => {
            s.close(() => resolve());
            // 普通 HTTP 长连接不能卡住关闭
            s.closeAllConnections?.();
          }),
      ),
    );
    this.onClientsChanged(this.clients());
  }

  // 在单个地址上开 HTTP + WebSocket
  private listenOn(address: string, port: number): Promise<Server> {
    const server = createServer((req, res) => {
      // 普通请求只回答“这是谁”
      if (req.method === 'GET' && (req.url === '/' || req.url === PHONE_PATH)) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ app: 'local-llm', protocol: PHONE_PROTOCOL }));
      } else {
        res.writeHead(404).end();
      }
    });
    server.on('upgrade', (req, socket, head) => this.upgrade(req, socket, head));
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, address, () => {
        server.off('error', reject);
        resolve(server);
      });
    });
  }

  // 握手检查：路径、Origin、排队上限
  private upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const path = (req.url ?? '').split('?')[0];
    if (path !== PHONE_PATH) {
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
      return;
    }
    if (!originAllowed(req.headers.origin)) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const address = req.socket.remoteAddress ?? '';
    let fromHere = 0;
    for (const a of this.pending.values()) if (a === address) fromHere += 1;
    if (this.pending.size >= MAX_PENDING || fromHere >= MAX_PENDING_PER_ADDRESS) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws, address));
  }

  // 该地址是否被锁定
  private lockedOut(address: string): boolean {
    const f = this.failures.get(address);
    if (!f) return false;
    if (f.until && f.until < Date.now()) {
      this.failures.delete(address);
      return false;
    }
    return f.count >= MAX_FAILURES;
  }

  // 记一次错码
  private failed(address: string): void {
    const f = this.failures.get(address) ?? { count: 0, until: 0 };
    f.count += 1;
    if (f.count >= MAX_FAILURES) f.until = Date.now() + LOCKOUT_MS;
    this.failures.set(address, f);
  }

  // 接受连接：等 hello，验码后登记
  private accept(ws: WebSocket, address: string): void {
    const deny = (reason: 'wrong-code' | 'locked' | 'timeout' | 'bad-hello'): void => {
      this.pending.delete(ws);
      ws.send(JSON.stringify({ t: 'denied', reason }));
      ws.close(4001, reason);
    };
    ws.on('error', () => ws.terminate());
    if (this.lockedOut(address)) return deny('locked');
    this.pending.set(ws, address);
    const opened = ++this.openedCount;
    const timer = setTimeout(() => deny('timeout'), HELLO_TIMEOUT_MS);
    ws.once('close', () => {
      clearTimeout(timer);
      this.pending.delete(ws);
    });
    ws.once('message', (data) => {
      clearTimeout(timer);
      this.pending.delete(ws);
      // hello 来得太晚（socket 已在关闭）时不再处理
      if (ws.readyState !== WebSocket.OPEN) return;
      const msg = parse(data);
      if (msg?.t !== 'hello') return deny('bad-hello');
      // 并发连接可能都绕过上限检查，这里再查一次锁定
      if (this.lockedOut(address)) return deny('locked');
      if (!tokenMatches(msg.token, this.token)) {
        this.failed(address);
        return deny(this.lockedOut(address) ? 'locked' : 'wrong-code');
      }
      this.failures.delete(address);
      const device =
        typeof msg.device === 'string' && msg.device.trim() ? msg.device.trim().slice(0, 60) : 'Phone';
      if (!this.dropEarlier(address, device, opened)) return ws.terminate();
      const id = randomUUID();
      const conn: Conn = {
        info: { id, device, address, connectedAt: Date.now() },
        ws,
        alive: true,
        owner: `phone:${id}`,
        opened,
        running: new Set(),
      };
      this.conns.set(id, conn);
      ws.on('pong', () => {
        conn.alive = true;
      });
      ws.on('message', (d) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const run: Promise<void> = this.request(conn, parse(d)).finally(() => conn.running.delete(run));
        conn.running.add(run);
      });
      ws.on('close', () => {
        if (this.conns.delete(id)) this.onClientsChanged(this.clients());
      });
      ws.send(
        JSON.stringify({ t: 'welcome', protocol: PHONE_PROTOCOL, version: this.host.version, name: this.host.name }),
      );
      this.onClientsChanged(this.clients());
    });
  }

  // 同一设备重连：断开它更早的连接，防止迟到的旧写回覆盖新状态
  private dropEarlier(address: string, device: string, opened: number): boolean {
    const others = [...this.conns.values()].filter(
      (c) => c.info.address === address && c.info.device === device,
    );
    if (others.some((c) => c.opened > opened)) return false;
    for (const c of others) {
      this.conns.delete(c.info.id);
      c.ws.terminate();
    }
    return true;
  }

  // 处理一次 invoke
  private async request(conn: Conn, msg: Record<string, unknown> | null): Promise<void> {
    if (msg?.t !== 'invoke' || typeof msg.id !== 'string' || typeof msg.channel !== 'string') return;
    const { id, channel } = msg;
    const args = Array.isArray(msg.args) ? msg.args : [];
    let reply: object;
    try {
      reply = { t: 'result', id, ok: true, value: await this.host.invoke(conn.owner, channel, args) };
    } catch (error) {
      reply = {
        t: 'result',
        id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    if (conn.ws.readyState === WebSocket.OPEN) conn.ws.send(JSON.stringify(reply));
  }

  // 广播事件（只发白名单通道）
  send(channel: string, payload: unknown): void {
    if (!PHONE_EVENTS.has(channel) || this.conns.size === 0) return;
    const text = JSON.stringify({ t: 'event', channel, payload });
    for (const c of this.conns.values()) {
      if (c.ws.readyState !== WebSocket.OPEN) continue;
      if (c.ws.bufferedAmount > MAX_BUFFERED) c.ws.terminate();
      else c.ws.send(text);
    }
  }

  // 心跳：两轮没回的连接断开
  private ping(): void {
    for (const c of this.conns.values()) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
  }
}

// 解析 JSON 消息
function parse(data: RawData): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(data.toString());
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
