// info 诊断脚本：最小复现 WebContentsView native crash（脱离应用环境验证 Electron 41 本身是否稳定）
// info 用法：npx electron scripts/minimal-wcv-repro.mjs
import { app, BrowserWindow, WebContentsView, crashReporter } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// info 诊断开关 REPRO_CRASHREPORTER=1：复刻应用 crashReporter 配置（submitURL 为空字符串）
if (process.env.REPRO_CRASHREPORTER === '1') {
  crashReporter.start({
    uploadToServer: false,
    compress: false,
    submitURL: '',
  });
}

// info 诊断开关 REPRO_CDP=1：开启 remote-debugging-port（对齐应用调试环境）；REPRO_USERDATA=1：使用应用同款 userData
if (process.env.REPRO_CDP === '1') {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.REPRO_CDP_PORT || '9333');
}
if (process.env.REPRO_USERDATA === '1') {
  app.setPath('userData', path.join(__dirname, '../node_modules/.cache/yuna-debug-userdata'));
}

app.commandLine.appendSwitch('force-color-profile', 'srgb');

let win = null;
let view = null;

// info 宿主窗口 preload 路径（REPRO_APP_PRELOAD=1 时切换为应用真 preload）
const hostPreloadPath = process.env.REPRO_APP_PRELOAD === '1'
  ? path.join(__dirname, '../dist-electron/preload/preload.js')
  : path.join(__dirname, 'minimal-wcv-preload.cjs');

const createWindow = () => {
  // info 诊断开关 REPRO_HOST_URL：宿主加载应用页面（逼近应用宿主环境）；默认 data URL
  const hostUrl = process.env.REPRO_HOST_URL || 'data:text/html,<html><body><h1>HOST</h1></body></html>';
  // info 宿主窗口：对齐项目 Edge 窗口关键项（sandbox: false + preload 共用 + webviewTag）
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    // info 诊断开关 REPRO_FRAMELESS=1：复刻应用 Edge 窗口 frameless（Windows frameless 与 WCV 合成交互嫌疑）
    frame: process.env.REPRO_FRAMELESS === '1' ? false : true,
    // info 复刻应用：show:false + ready-to-show 才显示
    show: false,
    webPreferences: {
      webSecurity: true,
      devTools: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      sandbox: false,
      webviewTag: true,
      preload: hostPreloadPath,
    },
  });

  // info 加载宿主内容
  void win.loadURL(hostUrl);

  // info 复刻应用：ready-to-show 才显示窗口
  win.once('ready-to-show', () => {
    // info 诊断开关 REPRO_DEVTOOLS=1：复刻应用主窗口自动 openDevTools（默认 docked 停靠，改变宿主合成树）
    if (process.env.REPRO_DEVTOOLS === '1') {
      win.webContents.openDevTools();
    }
    win.show();
    win.focus();
  });

  // info dom-ready 比 did-finish-load 更早且必然触发（SPA 长轮询页面 finish-load 可能延迟很久）
  win.webContents.on('dom-ready', () => {
    // info 延迟 1s 后创建 WebContentsView：对齐 edgeWebViewHost.ts 创建参数
    setTimeout(() => {
      view = new WebContentsView({
        webPreferences: {
          nodeIntegration: false,
          nodeIntegrationInSubFrames: true,
          contextIsolation: true,
          sandbox: true,
          webviewTag: false,
          focusOnNavigation: false,
        },
      });
      view.setBounds({ x: 0, y: 100, width: 1024, height: 600 });
      view.setBackgroundColor('#FFFFFF');
      // info 对齐应用：初始隐藏，等 bounds 上报后 setVisible(true)（复刻 hide→show 合成切换）
      view.setVisible(false);
      win.contentView.addChildView(view);
      console.log('[repro] view created + attached, loading URL...');
      // info 诊断开关 REPRO_URL：guest 加载目标 URL（默认 bing，可切本地 fixture 验证）
      const targetUrl = process.env.REPRO_URL || 'https://www.bing.com';
      console.log('[repro] target URL:', targetUrl);
      void view.webContents.loadURL(targetUrl).then(
        () => console.log('[repro] loadURL resolved'),
        (err) => console.log('[repro] loadURL rejected:', String(err)),
      );
      // info REPRO_CRASH=1：复刻应用崩溃组合——guest 导航事件订阅（回调内执行 JS handler）+ 独立 timer 定期向宿主 send
      // info 机理（Electron 41/42 Windows，35 组二分实验收敛）：guest 事件回调链内执行过任一 JS handler 后，
      // info 主进程后续在独立 timer 中向其他 webContents send 会触发 v8_inspector 路径确定性 native crash
      if (process.env.REPRO_CRASH === '1') {
        const wc = view.webContents;
        wc.on('did-navigate', (_e, url) => {
          // info 事件回调链内执行 JS handler（纯 JS，模拟应用 payload 组装）
          const marker = url.length;
          console.log('[repro] guest did-navigate handler:', marker);
        });
        wc.on('did-fail-load', (_e, code, desc, url) => {
          const marker = `${code}:${desc}:${url.length}`;
          console.log('[repro] guest did-fail-load handler:', marker);
        });
        // info 独立 timer：向宿主窗口 webContents send（复刻应用 emitGuestEvent 转发）
        const flushTimer = setInterval(() => {
          if (win.isDestroyed() || win.webContents.isDestroyed()) { return; }
          win.webContents.send('repro-crash-flush', { t: Date.now() });
        }, 300);
        app.on('will-quit', () => clearInterval(flushTimer));
      }
      // info 模拟应用时序：~1.5s 后 bounds 上报触发 setBounds + setVisible(true)
      setTimeout(() => {
        try {
          view.setBounds({ x: 0, y: 80, width: 1200, height: 700 });
          view.setVisible(true);
          console.log('[repro] bounds applied + visible=true');
        } catch (e) {
          console.log('[repro] show failed:', String(e));
        }
      }, 1500);
    }, 1000);
  });
};

app.whenReady().then(() => {
  // info 诊断开关 REPRO_EDGE_WIN=1：复刻应用 autotab 双窗口拓扑——
  // info win1 = 主窗口样（vite 页面 + 应用 preload + openDevTools，show:false）
  // info win2 = Edge 窗口样（frameless + #111111 背景 + 应用 preload + vite Edge 路由），WCV 挂 win2
  if (process.env.REPRO_EDGE_WIN === '1') {
    const win1 = new BrowserWindow({
      width: 1280,
      height: 800,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        preload: hostPreloadPath,
      },
    });
    win1.once('ready-to-show', () => {
      if (process.env.REPRO_DEVTOOLS === '1') {
        win1.webContents.openDevTools();
      }
    });
    void win1.loadURL('http://127.0.0.1:3000/index.html');

    const win2 = new BrowserWindow({
      width: 1200,
      height: 800,
      show: false,
      frame: false,
      backgroundColor: '#111111',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        preload: hostPreloadPath,
      },
    });
    // info Edge 窗口加载 vite 的 Edge 路由页面（复刻应用 EdgeBrowserPath）
    void win2.loadURL('http://127.0.0.1:3000/index.html?hashRouter=/edgeBrowser');
    win2.once('ready-to-show', () => {
      win2.show();
      win2.focus();
    });
    // info dom-ready 后建 WCV 挂 win2（复刻应用 autotab 时序）
    win2.webContents.on('dom-ready', () => {
      setTimeout(() => {
        view = new WebContentsView({
          webPreferences: {
            nodeIntegration: false,
            nodeIntegrationInSubFrames: true,
            contextIsolation: true,
            sandbox: true,
            webviewTag: false,
            focusOnNavigation: false,
          },
        });
        view.setBounds({ x: 0, y: 0, width: 1024, height: 768 });
        view.setBackgroundColor('#FFFFFF');
        view.setVisible(false);
        win2.contentView.addChildView(view);
        console.log('[repro] edge-win mode: view created on win2');
        const targetUrl = process.env.REPRO_URL || 'data:text/html,<h1>t</h1>';
        void view.webContents.loadURL(targetUrl).then(
          () => console.log('[repro] loadURL resolved'),
          (err) => console.log('[repro] loadURL rejected:', String(err)),
        );
        // info REPRO_CRASH=1（edge-win 模式）：复刻应用崩溃组合——guest 导航事件订阅（回调内执行 JS handler）+ 独立 timer 定期向主窗口 send
        if (process.env.REPRO_CRASH === '1') {
          const wc = view.webContents;
          wc.on('did-navigate', (_e, url) => {
            const marker = url.length;
            console.log('[repro] guest did-navigate handler:', marker);
          });
          wc.on('did-fail-load', (_e, code, desc, url) => {
            const marker = `${code}:${desc}:${url.length}`;
            console.log('[repro] guest did-fail-load handler:', marker);
          });
          const flushTimer = setInterval(() => {
            const targetWin = win1.isDestroyed() ? null : win1;
            if (!targetWin || targetWin.webContents.isDestroyed()) { return; }
            targetWin.webContents.send('repro-crash-flush', { t: Date.now() });
          }, 300);
          app.on('will-quit', () => clearInterval(flushTimer));
        }
        setTimeout(() => {
          try {
            view.setBounds({ x: 0, y: 0, width: 1200, height: 760 });
            view.setVisible(true);
            console.log('[repro] bounds applied + visible=true');
          } catch (e) {
            console.log('[repro] show failed:', String(e));
          }
        }, 1500);
      }, 1000);
    });
    // info 30s 存活判定
    setTimeout(() => {
      console.log('[repro] 30s ALIVE - no crash (edge-win mode)');
      app.quit();
    }, 30000);
    return;
  }
  createWindow();
  // info 诊断开关 REPRO_MULTIWIN=1：多窗口环境（复刻应用：DevTools 窗口 + 隐藏第二个窗口），逼近多 webContents 合成环境
  if (process.env.REPRO_MULTIWIN === '1') {
    const win2 = new BrowserWindow({
      width: 800,
      height: 600,
      show: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    void win2.loadURL('data:text/html,<html><body><h1>WIN2</h1></body></html>');
  }
  // info 30s 无崩溃则认为稳定
  setTimeout(() => {
    console.log('[repro] 30s ALIVE - no crash');
    app.quit();
  }, 30000);
});

process.on('exit', (code) => {
  console.log('[repro] exit code:', code);
});
