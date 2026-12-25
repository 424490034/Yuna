/* eslint-disable no-console */
/**
 * @file electron对外提供的服务接口
 */
import { BrowserWindow } from 'electron';
import path from 'path';
import http from 'http';
import express from 'express';
import cookieParser from 'cookie-parser';
import logger from 'morgan';
import windowClass from './mainWindow';
import { setAcpChatServiceMainWindow } from './server/openclaw/instance';
import { createSocketIo, getSocketIo } from './io';
import { initJobProgressBridge } from '../aiRuntime/job/jobProgressBridge';
import { registerRouter } from './utils/registerRouter';
import { registerBinaryChangeBroadcast } from './utils/binaryChangeBroadcast';
import { reconcileCliSkills } from '../aiRuntime/codeCli/skills';
import { checkPort } from '../checkPort';
import { Server } from 'net';
import { StoreStorageKey } from '../../consts';
import { store } from './store/basicsModel';
import { setNodeServePort } from './servePort';
import ipaddr from 'ipaddr.js';
import { registerPublicRouter } from './utils/registerPublicRouter';
import { registerPageRouter } from './utils/registerPageRouter';
import { appPath, isDevelopment } from '../../config/config';
import { registerManageRoutes } from './shareHtml';
// info 插件扩展路由（cordis ctx.connection.fetch.register 的 Express 承载）
import {
  installCordisConnectionRoutes,
  installCordisPluginPageApiAlias,
} from './utils/cordisConnectionRoutes';
import { isSharedFolderRoute } from './utils/staticResourceHost';
import { writeDebugReadyFile } from '../debugReady';
import ShareFolderStartAllTaskFunc from './server/shareFolder/taskList/startAllTask';
import { createCordisPluginRouteProxy } from '../aiRuntime/ide/plugins/cordis/cordisPluginRouteProxy';
import { registerOsaProxyRoutes, registerOsaProxyUpgrade } from '../osa/proxy/osaProxy';
import { osaIdeBridgeMiddleware } from './server/ideAsync/osaIdeBridge';
import { buildLocalEmbeddingRouter } from './server/ideAsync/localEmbeddingRoute';
import { listCordisWebServerRoutePrefixes } from '../aiRuntime/ide/plugins/cordis/services/cordisWebServerRoutes';
import { totpGateway } from './middleware/totpGateway';
import { registerTotpAuthRouter } from './utils/registerTotpAuthRouter';

let isStartServer = false;

// info 内网访问检查中间件
const localNetworkCheck = (
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
) => {
  try {
    const clientIP = (req.socket.remoteAddress || '').trim();

    if (!ipaddr.isValid(clientIP)) {
      return res.status(400).json({
        code: 400,
        message: 'Invalid IP address',
      });
    }

    const parsedIP = ipaddr.parse(clientIP);
    const kind = parsedIP.kind();

    // 处理 IPv4-mapped IPv6 地址 (::ffff:x.x.x.x)
    if (kind === 'ipv6' && (parsedIP as ipaddr.IPv6).isIPv4MappedAddress()) {
      const v4 = (parsedIP as ipaddr.IPv6).toIPv4Address();
      const range = v4.range();
      if (range === 'private' || range === 'loopback') {
        return next();
      }
    } else {
      const range = parsedIP.range();
      // 允许：IPv4 私有/环回；IPv6 环回/唯一本地(uniqueLocal)/链路本地(linkLocal)
      if (
        range === 'private' ||
        range === 'loopback' ||
        range === 'uniqueLocal' ||
        range === 'linkLocal'
      ) {
        return next();
      }
    }

    // 外网访问返回403
    res.status(403).json({
      code: 403,
      message: '回环ip限制',
    });
  } catch {
    res.status(400).json({
      code: 400,
      message: 'Invalid IP address',
    });
  }
};

// 尝试启动服务器的函数
/** Vite dev server 端口（与 vite.config 的 PORT 同口径） */
const viteDevPort = Number(process.env.PORT) || 3000;
/** Vite dev server 主机头 */
const viteDevHost = `127.0.0.1:${viteDevPort}`;

const startServer = async (serverHttp: Server, port: number): Promise<void> => {
  const isAvailable = await checkPort(port);

  if (isAvailable) {
    // info 必须等 listen 回调（内核完成绑定并开始 accept）再对外宣告就绪：
    //      打包态页面由本服务提供，窗口若在绑定完成前加载会直接落到错误页
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        serverHttp.off('listening', onListening);
        reject(error);
      };
      const onListening = (): void => {
        serverHttp.off('error', onError);
        resolve();
      };
      serverHttp.once('error', onError);
      serverHttp.once('listening', onListening);
      serverHttp.listen(port);
    });
    console.log(`open serve ${port}!`);
    store.set(StoreStorageKey.LocalServePort, port);
    // info 同步进程内真实端口：页面地址与来源校验按此收敛（端口回退时也正确）
    setNodeServePort(port);
    // info 调试模式：监听成功后写入就绪标记文件，供外部 agent 发现实际服务端口
    writeDebugReadyFile(port);
  } else {
    console.log(`Port ${port} is already in use, trying port ${port + 1}`);
    await startServer(serverHttp, port + 1); // 递归尝试下一个端口
  }
};

export async function openServe(mainWindow: BrowserWindow) {
  if (mainWindow) {
    windowClass.setMainWindow(mainWindow);
    setAcpChatServiceMainWindow(mainWindow);
  }

  const app = express();

  app.set('trust proxy', false);

  windowClass.setExpressApp(app);

  // 应用启动时立即注册所有已开启的共享文件夹路由
  // 不 await，避免阻塞服务器启动
  ShareFolderStartAllTaskFunc().catch((err) => {
    console.error('共享文件夹路由初始化失败:', err);
  });

  app.set('views', path.join(__dirname, 'views'));

  app.set('view engine', 'pug');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app.use(
    (
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      res.set('Access-Control-Allow-Origin', '*');
      res.set(
        'Access-Control-Allow-Headers',
        [
          'Content-Type',
          'X-Requested-With',
          'x-dlna-remote-token',
          'token',
          'x-pagination-page',
          'x-pagination-size',
          'x-pagination-total',
          'x-verify-sms-code',
          'x-verify-sms-phone',
          'x-verify-captcha-code',
          'x-verify-captcha-id',
          'x-verify-sms-type',
          'x-collab-token',
          'x-collab-room',
        ].join(','),
      );
      res.set('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');

      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }

      next();
    },
  );

  app.use(logger('dev'));

  // 设置请求体大小限制，解决 "request entity too large" 错误
  app.use(express.json({ limit: '50mb' }));

  app.use(express.urlencoded({ extended: false, limit: '50mb' }));

  app.use(cookieParser());

  app.use(express.static(path.join(__dirname, 'public')));

  if (!isDevelopment) {
    app.use(express.static(path.join(appPath, 'dist-electron', 'renderer')));
  }

  // info 先改写页面相对插件 API（/packages/ide/api/... → /plugin-api/api/...），再进入插件路由反代
  installCordisPluginPageApiAlias(app);

  // info 插件路由反代：把页面 origin 的插件路由（/plugins/... 与插件运行时注册前缀）转发到 cordis webServer
  //      （必须在 dev 的 vite 反代之前注册，避免被当回页面路由打回 vite 造成回环）
  app.use(createCordisPluginRouteProxy());

  // info osa-server 反代（54 号设计）：/osa/* → 127.0.0.1:<动态端口>，WS 升级透传。
  //      HTTP 转发必须在 dev 的 vite 兜底反代之前注册：/osa/api/* 不匹配 vite 兜底的
  //      API 白名单正则，先注册才能保证前缀优先命中；WS 升级按 URL 自行分流无顺序问题
  registerOsaProxyRoutes(app);

  // 开发环境：将非 API 请求代理到 Vite Dev Server（零依赖）
  if (isDevelopment) {
    app.use(
      (
        req: express.Request,
        res: express.Response,
        next: express.NextFunction,
      ) => {
        // 保留 API 路由、共享文件夹路由、TOTP 鉴权路由和静态资源路由，其余全部代理到 Vite
        const isApiRoute =
          // plugin-api 由 cordis connection.fetch 动态挂载；必须在此建立退出 Vite 兜底，
          // 否则开发环境的 catch-all 会抢在动态 Express 路由之前把请求转回 Vite。
          /^\/(api|plugin-api|public-api|dlna-remote|manage-api|page|auth\/totp|totp-login)/.test(
            req.path,
          ) ||
          // info Super Agent（osa-server）↔ IDE 能力桥：走本服务独立 token 鉴权，不代理到 Vite
          req.path === '/osa-bridge' || req.path.startsWith('/osa-bridge/') ||
          isSharedFolderRoute(req.path) ||
          // info 插件路由已由上游反代中间件处理（未命中 origin 时也应留在本服务，不回打 vite）
          // info 前缀与反代同域：标准段 + webServer 运行时注册的路由首段
          req.path === '/plugins' || req.path.startsWith('/plugins/') ||
          listCordisWebServerRoutePrefixes().some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`));

        if (isApiRoute) {
          return next();
        }

        // info manage 页面代理到 Vite，重写为 manage.html 让 Vite 注入 React HMR preamble
        const proxyPath = req.path === '/manage' ? '/manage.html' : req.url;

        const options = {
          hostname: '127.0.0.1',
          port: viteDevPort,
          path: proxyPath,
          method: req.method,
          headers: { ...req.headers, host: viteDevHost },
        };

        const proxyReq = http.request(options, (proxyRes) => {
          res.writeHead(proxyRes.statusCode ?? 200, proxyRes.headers);
          proxyRes.pipe(res);
        });

        // info 客户端或上游连接中断时静默处理，避免 ECONNRESET 导致主进程崩溃
        proxyReq.on('error', () => {
          if (!res.headersSent) {
            res
              .status(502)
              .send('Vite Dev Server 未启动，请先执行 pnpm run start');
          } else {
            res.destroy();
          }
        });

        // info 客户端提前断开时终止上游请求
        res.on('error', () => proxyReq.destroy());
        req.on('error', () => proxyReq.destroy());

        req.pipe(proxyReq);
      },
    );
  }

  // info TOTP 公开认证路由（登录页 + 外部验证 + 状态查询）— 无需鉴权，先于 totpGateway 保护路由注册
  app.use(registerTotpAuthRouter(express.Router()));

  // info 页面路由（DLNA 遥控器页面等）— totpGateway 保护
  app.use(totpGateway, registerPageRouter(express.Router()));

  // info IDE 本地知识库 embedding 模型：对 SA 暴露 OpenAI 兼容 /v1/models + /v1/embeddings（本机访问）
  app.use(
    '/api/ide/local-embedding',
    localNetworkCheck,
    buildLocalEmbeddingRouter(),
  );

  app.use('/api', localNetworkCheck, registerRouter(express.Router()));

  // info Super Agent（osa-server）↔ IDE 能力桥：独立 token 鉴权（不经 /api 的 localNetworkCheck）
  app.post('/osa-bridge/:action', express.json({ limit: '8mb' }), osaIdeBridgeMiddleware());
  app.post('/osa-bridge', express.json({ limit: '8mb' }), osaIdeBridgeMiddleware());

  // info 公开 API — totpGateway 保护（外部设备需先通过 TOTP 验证）
  app.use(
    '/public-api',
    totpGateway,
    registerPublicRouter(express.Router()),
  );

  // info 综合管理对外访问页面 — totpGateway 保护（manage 页面 + manage-api 白名单）
  app.use('/manage', totpGateway);
  app.use('/manage-api', totpGateway);
  registerManageRoutes(app);

  // info 插件扩展路由：cordis 插件经 ctx.connection.fetch.register 注册的精确路由
  installCordisConnectionRoutes(app);

  const serverHttp = await createSocketIo(app, mainWindow);

  // info osa 的 WS 升级透传（serverHttp 就绪后挂；HTTP 转发已在 vite 兜底之前注册）
  registerOsaProxyUpgrade(serverHttp);

  // info 初始化 JobManager 进度事件广播（socket.io）
  initJobProgressBridge();

  // info 注册二进制工具变更广播（install/upgrade/remove → 渲染层刷新版本状态）
  const unregisterBinaryChangeBroadcast = registerBinaryChangeBroadcast();

  // info 启动时对账内置 CLI 技能：已装工具的技能补齐、已卸载工具的技能清理
  void reconcileCliSkills().catch(() => undefined);

  // info 开发环境：代理 Vite HMR WebSocket 连接到 Vite Dev Server
  // info 只代理非 /osa 前缀：osa 的 WS 升级已由 registerOsaProxyUpgrade 透传到 osa-server，
  // info 两个 upgrade listener 会同时收到同一 socket，若这里不排除，vite 先回 101 抢占管道，
  // info osa-server 的升级响应写不进去，页面 WS 永远停在 CONNECTING（发送按钮因此失效）
  if (isDevelopment) {
    serverHttp.on('upgrade', (req, socket, _head) => {
      const url = req.url ?? '';
      if (url === '/osa' || url.startsWith('/osa/')) {
        return;
      }
      const options = {
        hostname: '127.0.0.1',
        port: viteDevPort,
        path: req.url,
        method: 'GET',
        headers: { ...req.headers, host: viteDevHost },
      };

      const proxyReq = http.request(options);
      proxyReq.on('error', () => socket.destroy());
      proxyReq.on('upgrade', (proxyRes, proxySocket, proxyHead) => {
        socket.write(
          `HTTP/1.1 101 Switching Protocols\r\n` +
            `Upgrade: websocket\r\n` +
            `Connection: Upgrade\r\n` +
            `Sec-WebSocket-Accept: ${proxyRes.headers['sec-websocket-accept']}\r\n` +
            (proxyRes.headers['sec-websocket-extensions']
              ? `Sec-WebSocket-Extensions: ${proxyRes.headers['sec-websocket-extensions']}\r\n`
              : '') +
            `\r\n`,
        );
        proxySocket.pipe(socket);
        socket.pipe(proxySocket);
        if (proxyHead.length > 0) socket.write(proxyHead);
        // info 任意一端 socket 出错时销毁对端，避免 ECONNRESET 未捕获崩溃
        proxySocket.on('error', () => socket.destroy());
        socket.on('error', () => proxySocket.destroy());
      });
      proxyReq.end();
    });
  }

  try {
    if (!isStartServer) {
      isStartServer = true;
      const configuredDevPort = Number(
        (process as unknown as NodeJS.Process).env.YUNA_DEBUG_SERVE_PORT,
      );
      const host =
        (process as unknown as NodeJS.Process).env.NODE_ENV === 'development'
          ? Number.isInteger(configuredDevPort) && configuredDevPort > 0
            ? configuredDevPort
            : 13114
          : 14520;
      // info 监听 listen 失败（端口被抢占等），避免 unhandled 'error' 事件崩溃主进程
      serverHttp.on('error', (err: Error) => {
        console.error('[nodeServer] 启动端口监听失败:', err.message);
      });
      await startServer(serverHttp, host);
    } else {
      console.log('express error >>>>>>>>>>>>>');
    }
  } catch (e) {
    console.log('express error >>>>>>>>>>>>>', e);
  }

  // info MCP 初始化：内置 server 改为按需连接（首次使用/打开设置/工具发现时），启动期不预连接
  try {
    const { initMcpBuiltinLazyService } =
      await import('../aiRuntime/mcp/mcpBuiltinLazyService');
    initMcpBuiltinLazyService();
  } catch (e) {
    console.error('[McpInit] 内置 server 按需连接初始化失败:', (e as Error).message);
  }

  // info 后台并行初始化：MCP 用户服务、OpenClaw 同步、Skills 同步、渠道、网关
  // info 所有任务互不依赖，并行执行以加速启动，各自捕获异常不互相影响
  const {
    safeRun,
    initMcpUserService,
    syncMcpServersToOpenClaw: syncMcpFn,
    syncBundledSkills,    initChannelAdapter,
    initScheduler,
    initApiGateway,
    warmOpenClawAccountCache,
    runYunaProviderMigration,
    discoverWorkspaceMcpServers,
    initKnowledgeProgressBroadcast,
  } = await import('./utils/backgroundInit');

  Promise.allSettled([
    safeRun(initMcpUserService, '[McpInit]'),
    safeRun(syncMcpFn, '[McpSync]'),
    safeRun(syncBundledSkills, '[SkillInit]'),
    safeRun(initChannelAdapter, '[ChannelInit]'),
    safeRun(initScheduler, '[SchedulerInit]'),
    safeRun(initApiGateway, '[GatewayInit]'),
    safeRun(warmOpenClawAccountCache, '[OpenClawCacheWarm]'),
    safeRun(runYunaProviderMigration, '[YunaMigration]'),
    safeRun(discoverWorkspaceMcpServers, '[McpDiscovery]'),
    safeRun(initKnowledgeProgressBroadcast, '[KnowledgeProgressPush]'),
  ]);

  return () => {
    // info 关闭 http server 与 socket.io，避免重复调用 openServe 时资源泄漏
    unregisterBinaryChangeBroadcast();
    serverHttp.close();
    getSocketIo()?.close();
    app.removeAllListeners();
  };
}
