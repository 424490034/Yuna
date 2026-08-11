---
archived-with: 2026-08-11-manage-remote-terminal
pulse_change: manage-remote-terminal
role: technical-design
canonical_spec: openspec
---

## Context

manageRemote 鏄祻瑙堝櫒绔繙绋嬫闈㈠澹筹紙`manage.html` + `manageEntry.tsx` 鐙珛鍏ュ彛 + MemoryRouter锛夛紝渚?*澶栭儴璁惧锛堟墜鏈?鍏朵粬鐢佃剳锛?*閫氳繃娴忚鍣ㄨ闂湰鏈?Yuna 鐨?nodeServer锛圱OTP 鐧诲綍楠岃瘉锛夛紝鍏?浣滀笟鍖哄煙"鐢?`ManageInternalAppWindow`锛堝叏灞忚鐩栧眰锛夋壙杞斤紝搴旂敤缁?`consts/dock.ts` 娉ㄥ唽銆乣renderInternalAppContent` switch 鍒嗗彂銆?
**鏍稿績鐩爣锛堝凡涓庣敤鎴风‘璁わ級**锛氭墦閫?澶栭儴娴忚鍣ㄨ繙绋嬭皟鐢?*鏈満**鍛戒护琛屾寚浠?鑳藉姏鈥斺€旀祻瑙堝櫒 鈫?WebSocket 鈫?鏈満 PTY銆俇I 澶嶅埢 terminalIntegration锛堝墺绂?AI锛夛紝浜や簰绛夊悓 ManageInternalAppWindow 浣滀笟鍖哄煙銆?
**鍏抽敭鐜扮姸绾︽潫锛堟潵鑷唬鐮佽皟鐮旓級**锛?- nodeServer 鍐呭缓 **socket.io**锛坄src/main/utils/nodeServer/io/index.ts`锛夛紝浠讳綍浠?`/socket/` 寮€澶寸殑 `NodeIPCServerUrl` 浼氳 `registerSocket` 鑷姩娉ㄥ唽涓?socket.io 浜嬩欢锛孋ORS `*`锛屾祻瑙堝櫒鍙洿鎺ヨ繛鎺ャ€?- 鏈満缁堢鍩虹璁炬柦瀹屾暣锛歚terminalSessionManager`锛坄src/main/utils/terminalSession/manager.ts`锛宯ode-pty 鍗曚緥锛? xterm 娓叉煋灞傦紙terminalIntegration锛夛紝浣嗕緷璧?**Electron IPC**锛坄window.electron.terminalIntegration` + `ipcMain.handle` + `attachedWebContents` 骞挎挱锛夛紝娴忚鍣ㄩ〉闈㈡棤姝ら€氶亾銆?- **TOTP 璁よ瘉鏈哄埗宸叉湁**锛歚totpGateway` 涓棿浠朵繚鎶?`/manage` 涓?`/manage-api`锛堝唴缃?IP 鏀捐 / `totp_session` cookie 鏍￠獙 / `/auth/totp/*` 鏀捐 / HTML 302 鍒?`/totp-login`銆丄PI 401锛夈€傝璇?token 涓?httpOnly cookie锛圱TL 6h锛夛紝娴忚鍣ㄥ悓婧愯姹傝嚜鍔ㄦ惡甯︺€?- **澶栭儴杩炴帴閰嶇疆鍏堜緥**锛歞lnaRemote 妯″潡锛坄store/dlnaRemote/connectionCode.ts`锛氬紑鍏?+ 閰嶇疆鎸佷箙鍖?+ authVersion 澶辨晥锛沗server/dlnaRemote/sessionManager.ts`锛氳繛鎺ョ爜浜ゆ崲 6h accessToken锛夆€斺€斾笌鏈渶姹?寮€鍏?+ IP 鐧藉悕鍗?+ WS token"缁撴瀯楂樺害鍚屾瀯銆?- **鏂板 API 鎺ョ嚎閾惧凡鏄庣‘**锛歚consts/router.ts` 鍔?NodeIPCServerUrl 鈫?`server/` 鍐?handler 鈫?`router/index.ts` LogicStrategyPattern spread 鈫掞紙鑻ヨ蛋 /manage-api锛塦consts/manageApi.ts` ManageApiWhitelist 鍔?URL銆?- `openInternalApp` 宸叉敮鎸?`params` 浣?`renderInternalAppContent` 鏈秷璐广€?
## Goals / Non-Goals

**Goals:**
- manageRemote 鏂板杩滅▼缁堢椤甸潰锛坄features/manageRemote/pages/`锛夛紝UI 澶嶅埢 terminalIntegration 闈?AI 閮ㄥ垎锛屼氦浜掔瓑鍚?ManageInternalAppWindow 浣滀笟鍖哄煙锛圖ock 鎵撳紑 鈫?鍏ㄥ睆瑕嗙洊灞?鈫?鍒嗗彂 鈫?鍏抽棴锛夈€?- 鎵撻€氬閮ㄦ祻瑙堝櫒 鈫?WebSocket 鈫?**鏈満**鍛戒护琛岀殑鎸囦护閫氶亾锛堝鐢ㄦ湰鏈?PTY 鑳藉姏锛夈€?- 鏂板"鍏佽澶栭儴缁堢杩炴帴"瀹夊叏閰嶇疆锛堝紑鍏?+ IP 鐧藉悕鍗曪紝榛樿鏀寔鎵€鏈?IP锛夛紝璁よ瘉鍙犲姞 TOTP + WS token銆?- 澶?Pane锛圱ab/Grid锛変細璇濈鐞嗕繚鐣欙紝xterm 娓叉煋浣撻獙涓€鑷淬€?- 涓哄悗鏈?AI skill 杩滅▼璋冪敤鏈満鍛戒护棰勭暀鎵ц鎶借薄锛堜笉瀹炵幇 AI锛夈€?- 涓ユ牸閬靛惊 AGENTS.md锛歴tyled-components銆丆olor.ts/FontSize.ts/FontWeight.ts 浠ょ墝銆佺粍浠跺寲锛堚墹250 琛?鏂囦欢锛夈€乽seRequest/usePageRequest銆佷腑鏂囨敞閲娿€佺姝?any銆?
**Non-Goals:**
- **涓嶆帴鍏?AI 鍔熻兘**锛歍erminalAiDrawer銆乽seTerminalIpc/TerminalReadyHandle銆丄I 浼氳瘽 hooks銆丄iFloatingButton銆丼erializeAddon銆乣fetchTerminalAiStream` 鍏ㄩ儴涓嶅紩鍏ャ€?- 涓嶆敼閫犳湰鏈?local terminal 鐨勭幇鏈?IPC 閾捐矾锛坱erminalIntegration/terminalSessionManager 淇濇寔鍘熸牱锛屼粎澶嶇敤鍏?PTY 鑳藉姏锛夈€?- **涓嶇鐞嗗閮ㄦ満鍣ㄥ垪琛?*锛堢‘璁ゆ柟鍚戜负"绠＄悊鏈満"锛屾棤杩滅鏈哄櫒 host/port/token 鏁版嵁妯″瀷锛夈€?- 涓嶅仛鏂囦欢浼犺緭銆乻ftp銆佺鍙ｈ浆鍙戠瓑瓒呭嚭鍛戒护琛岀殑鑳藉姏銆?- 涓嶅紩鍏ョ嫭绔嬬殑杩滅缁堢 BrowserWindow锛堥〉闈㈠唴宓屼簬 manageRemote 妗岄潰澹筹級銆?- 涓嶉噸鍐?xterm 娓叉煋灞傦紙澶嶇敤鐜版湁缁勪欢涓庣畻娉曪級銆?
## Decisions

### D1: WebSocket 鏋舵瀯 鈥斺€?socket.io 妗ワ紙澶嶇敤 nodeServer 鏃㈡湁鏈哄埗锛?
**鍐崇瓥**锛氬閮ㄦ祻瑙堝櫒 manageRemote 椤甸潰鐢?socket.io-client 杩炴帴 nodeServer锛坄io(location.origin)`锛宑ookie 鑷姩鎼哄甫锛夛紝鏂板 `/socket/remoteTerminal/*` 浜嬩欢闆嗭紱涓昏繘绋?handler 澶嶇敤鏈満 PTY 鑳藉姏鎵ц鍛戒护銆?
**閾捐矾**锛?```
澶栭儴娴忚鍣?socket.io-client)
  鈫?nodeServer /socket/remoteTerminal/* 浜嬩欢锛圢odeIPCServerUrl + LogicStrategyPattern + server/remoteTerminal/ handlers锛?  鈫?RemoteTerminalManager锛堟柊锛屽崟渚嬶紝鍖呰 node-pty + resolvePowerShellPath锛?  鈫?output/exit 浜嬩欢鍙嶅悜鎺ㄩ€?```

**澶囬€?*锛氭祻瑙堝櫒鐩磋繛鍏朵粬鏈哄櫒 WS 鈥斺€?鍚﹀喅锛堟湰娆＄‘璁ゆ柟鍚戜负绠＄悊鏈満锛夈€?
### D2: 鍛戒护鎵ц 鈥斺€?鏈満 PTY锛堝鐢?terminalSessionManager 鐨勫簳灞傝兘鍔涳級

**鍐崇瓥**锛氭柊寤?`RemoteTerminalManager`锛坄src/main/utils/remoteTerminal/manager.ts`锛屽崟渚嬶級锛屽寘瑁?node-pty 鐨?spawn 涓?shell 瑙ｆ瀽閫昏緫锛堝榻?`terminalSessionManager` 鐨?`resolvePowerShellPath`锛歐indows PowerShell / 闈?win32 bash锛夛紝浣嗗箍鎾洰鏍囦负 socket.io 瀹㈡埛绔紙闈?WebContents锛夈€?*涓嶄慨鏀?* terminalSessionManager锛堝叾 IPC/WebContents 妯″瀷淇濇寔鍘熸牱锛岄伩鍏嶅奖鍝嶇幇鏈?local terminal锛夈€?
**澶囬€?*锛氱洿鎺ュ鐢?terminalSessionManager 骞舵墿灞?socket.io 骞挎挱 鈥斺€?鍚﹀喅銆傚叾骞挎挱妯″瀷缁戝畾 `attachedWebContents`锛屾墿灞曢渶鏀瑰姩澶氬澶嶇敤浠ｇ爜锛岄闄╅珮锛圓GENTS.md锛氫慨鏀瑰澶勫鐢ㄥ嚱鏁伴渶璇㈤棶鐢ㄦ埛锛夈€傜嫭绔?manager 鏇村畨鍏ㄣ€?
**AI 棰勭暀**锛歚RemoteTerminalManager` 鏆撮湶 `execute(command): Promise<{exitCode, output}>` 涓€娆℃€ф墽琛屾帴鍙ｏ紝渚涙湭鏉?AI skill 灞傝皟鐢ㄦ湰鏈哄懡浠わ紙鏈湡涓嶆帴 AI锛屼粎棰勭暀鎺ュ彛锛夈€?
### D3: 椤甸潰缁勭粐 鈥斺€?浣滀笟鍖哄煙搴旂敤 + pages 鐩綍

**鍐崇瓥**锛氭寜鐢ㄦ埛瑕佹眰椤甸潰浠ｇ爜鏀?`features/manageRemote/pages/` 涓嬶紱鎸?AGENTS.md 缁勪欢鍖栬鍒欙紝椤甸潰鐩綍鍐呮媶 `components/`銆乣hooks/`銆乣types/`銆乣utils/`銆傛敞鍐屼负浣滀笟鍖哄煙搴旂敤锛歚consts/dock.ts` 澧?`DockInitMenuNames.RemoteTerminal`锛圷uanApp 绫诲瀷锛夛紝`ManageInternalAppWindow/index.tsx` 鐨?`renderInternalAppContent` 澧?case 骞惰ˉ params 閫忎紶锛圖5锛夈€?
### D4: UI 澶嶅埢鑼冨洿 鈥斺€?鎷疯礉闈?AI 閮ㄥ垎鍒?manageRemote

**鍐崇瓥**锛氫粠 `terminalIntegration` 鎷疯礉浠ヤ笅鏂囦欢鍒版柊椤甸潰鐩綍骞跺墺绂?AI锛?- 缁勪欢锛歚TerminalSessionView`锛坸term 鏍稿績锛岄€氫俊鏇挎崲涓?socket.io锛夈€乣TerminalPane`銆乣TerminalTabLayout`銆乣TerminalGridLayout`銆乣TerminalIntegrationTitleBar`锛堜繚鐣欐爣绛鹃〉/甯冨眬鍒囨崲/鏂板锛涚獥鍙ｆ帶鍒舵寜閽幓闄ゆ垨鏀归€狅級
- 鏁版嵁/绠楁硶锛歚types/terminalPane.ts`銆乣utils/terminalPane.ts`
- 涓嶆嫹璐濓細`TerminalAiDrawer`銆乣TerminalIntegrationToolbar`锛堟浠ｇ爜锛夈€乣TerminalIntegrationResizeHandles`锛堟棤杈规绐楀彛涓撶敤锛夈€乣TerminalPaneContextMenu`锛堜笌椤圭洰妯″潡寮鸿€﹀悎锛屽彲閫夊悗缁級

**鎷疯礉鍚庡繀椤诲鐞?*锛?- 鍒犻櫎鎵€鏈?`window.electron?.terminalIntegration.*` 璋冪敤锛? 澶勫懡浠?+ 2 澶勪簨浠惰闃?鈫?socket.io 娑堟伅锛夈€?- 鍒犻櫎 AI 鐩稿叧 import 涓?props锛坄onTerminalReady`/`TerminalReadyHandle`/`inputLockedRef`/`SerializeAddon`/`AiFloatingButton`锛夈€?- 涓婚锛氭部鐢?`useUserThemeContext` + `ConfigProvider`/`XProvider`锛堜笌 manageRemote 鐜版湁 Provider 閾惧榻愶級銆?
### D5: 浣滀笟鍖哄煙 params 閫忎紶

**鍐崇瓥**锛歚openInternalApp(item, rect, params)` 宸叉敮鎸?params锛屼絾 `renderInternalAppContent` 鏈秷璐广€傛湰娆¤ˉ涓婇€忎紶锛氬皢 `openedInternalApp.params` 浼犵粰 `RemoteTerminal` 鍐呭缁勪欢锛堟湰鏈熸棤杩滅鏈哄櫒 id锛屽彲浼犻粯璁?shell 绛夊彲閫夊弬鏁帮紱涓哄悗缁墿灞曚繚鐣欓€氶亾锛夈€?
### D6: 浼氳瘽鐢熷懡鍛ㄦ湡 鈥斺€?澶嶇敤 terminalIntegration 妯″紡

**鍐崇瓥**锛氫細璇濈鐞嗗畬鍏ㄥ榻?terminalIntegration锛歚TerminalPaneInfo` 妯″瀷銆乣sessionVersion` 閲嶆寕杞姐€?0s 鑷姩閲嶅惎銆乀ab/Grid 鍒囨崲涓嶄涪浼氳瘽銆佸叏鏂颁細璇濇墠鎵ц鍒濆鎸囦护銆傚尯鍒粎鍦細create/attach/write/resize/close 鐢?IPC 璋冪敤鏀逛负 `/socket/remoteTerminal/*` socket.io 娑堟伅锛宱utput/exit 鏀逛负 socket.io 鎺ㄩ€併€?
### D7: 閫氫俊鍗忚 鈥斺€?浜嬩欢闆嗗畾涔?
**鍐崇瓥**锛氭柊澧?`NodeIPCServerUrl` 鏋氫妇锛坄/socket/remoteTerminal/...`锛夛細
- `sessionCreate`锛堝惈 cwd銆乻ize锛夆啋 杩斿洖 sessionId
- `sessionAttach` / `sessionDetach`锛堝竷灞€鍒囨崲涓嶄涪浼氳瘽锛?- `sessionWrite`锛坸term onData 澧為噺锛?- `sessionResize`锛坈ols/rows锛?- `sessionClose`
- 鏈嶅姟绔?鈫?瀹㈡埛绔細`output`锛堝閲忥級銆乣exit`锛堥€€鍑虹爜锛?
澶嶇敤 socket.io 鐨?client emit url 鈫?logic 鎵ц 鈫?socket emit url response"妯″紡锛坄registerSocket` 鏃㈡湁鏈哄埗锛夈€?
### D8: 瀹夊叏鎺у埗 鈥斺€?寮€鍏?+ IP 鐧藉悕鍗?+ TOTP + WS token

**鍐崇瓥**锛氭柊澧?鍏佽澶栭儴缁堢杩炴帴"閰嶇疆椤癸紙鍙傝€?`features/settings/pages/Security` 椤甸潰妯″紡 + dlnaRemote 鍏堜緥锛夛細
- **閰嶇疆瀛樺偍**锛氫豢 dlnaRemote 寤虹嫭绔?store锛坄StoreStorageKey.RemoteTerminalAccessStore`锛夋垨鎵╁睍 ManageSettings 妯″瀷锛屽瓧娈碉細`enabled`锛堝紑鍏筹紝榛樿 false锛? `ipWhitelist`锛圛P 鍒楄〃锛?*榛樿鏀寔鎵€鏈?IP**鈥斺€旂┖鍒楄〃鍗虫斁琛屽叏閮紝闈炵┖鍒欎粎鍏佽鍒楄〃鍐?IP锛夈€?- **璁よ瘉**锛歍OTP 宸叉湁锛坱otpGateway + cookie锛夛紱**WS token** 浠?dlnaRemote `sessionManager`锛歍OTP 楠岃瘉閫氳繃鍚庨鍙戠煭鏃?WS token锛圱TL 6h锛屼笌 totp_session 瀵归綈锛夛紝socket.io 杩炴帴鎻℃墜鏃舵惡甯?token 鏍￠獙銆?- **鏍￠獙鐐?*锛歚/socket/remoteTerminal/*` 浜嬩欢澶勭悊鍓嶇粺涓€杩囨牎楠岋紙寮€鍏?enabled + IP 鐧藉悕鍗?+ WS token锛夛紝涓嶆弧瓒冲垯鎷掔粷寤轰細璇濄€?- **閰嶇疆绠＄悊**锛歮anageRemote 鏂板璁剧疆鍏ュ彛锛堝鐢?`DockInitMenuNames.Settings` 鏈覆鏌撶幇鐘舵垨鑿滃崟鏍忓叆鍙ｏ級锛岄〉闈㈡ā寮忓弬鑰?Security 璁剧疆椤碉紙Switch + 鍒楄〃 + 琛ㄥ崟锛夈€?- **鎺ョ嚎閾?*锛歂odeIPCServerUrl 鏋氫妇 + handler + LogicStrategyPattern + ManageApiWhitelist锛堥厤缃?CRUD 璧?/manage-api锛夈€?
### D9: 閰嶇疆绠＄悊鍏ュ彛

**鍐崇瓥**锛歮anageRemote 褰撳墠**鏃犺缃〉**锛堣缃垎鏁ｅ湪鍙抽敭鑿滃崟涓庤彍鍗曟爮锛夈€傛湰娆℃柊澧?澶栭儴缁堢杩炴帴"閰嶇疆 UI锛?- 鍏ュ彛锛氬鐢?`DockInitMenuNames.Settings`锛堝凡瀹氫箟鏈覆鏌擄級浣滀负璁剧疆搴旂敤锛屾垨鑿滃崟鏍忔柊澧炲叆鍙ｏ紙build 闃舵鎸?UI 澶嶆潅搴﹀畾锛夈€?- UI 鍙傝€?`features/settings/pages/Security`锛歋witch锛堝紑鍏筹級+ IP 鐧藉悕鍗曞垪琛ㄧ紪杈戯紙澧炲垹 IP + 鏍￠獙鏍煎紡锛夈€?- 閰嶇疆璇诲啓璧?`useRequest`锛坄/manage-api` 鐧藉悕鍗曟柊绔偣锛夈€?
## Risks / Trade-offs

- **澶栭儴寮€鏀炬湰鏈哄懡浠よ鏄晱鎰熻兘鍔?* 鈫?寮€鍏抽粯璁ゅ叧闂紱寮€鏀炬椂寮哄埗 TOTP + WS token + IP 鐧藉悕鍗曚笁灞傛牎楠岋紱閰嶇疆 UI 鏄庣‘璀︾ず鏂囨銆?- **socket.io 鏂嚎** 鈫?澶嶇敤 socket.io 鑷姩閲嶈繛锛涢〉闈㈡樉绀鸿繛鎺ョ姸鎬侊紱浼氳瘽鐢?RemoteTerminalManager 淇濇椿锛堝榻?terminalSessionManager 骞挎挱鎬濇兂锛夈€?- **缁堢楂樺悶鍚愯緭鍑?* 鈫?杈撳嚭缂撳啿瀵归綈 terminalSessionManager 200KB 涓婇檺锛泂ocket.io 澧為噺鎺ㄩ€侊紱xterm WebGL 娓叉煋宸叉湁鎬ц兘鍩虹銆?- **澶?Pane 浼氳瘽鍐呭瓨** 鈫?瀵归綈 terminalIntegration 鐜版湁琛屼负锛堝竷灞€鍒囨崲 attach/detach锛夛紝鏃犳柊澧為闄┿€?- **manageRemote 椤甸潰缁勪欢浣撶Н** 鈫?涓ユ牸 AGENTS.md 鈮?50 琛?鏂囦欢鎷嗗垎銆?- **鐙珛 RemoteTerminalManager 涓?terminalSessionManager 骞跺瓨** 鈫?鍏变韩 node-pty 搴曞眰搴撲絾浜掍笉骞叉壈锛涙湰鍦扮粓绔涓洪浂褰卞搷锛涗袱 manager 鐨?shell 瑙ｆ瀽閫昏緫鎶藉叕鍏卞伐鍏峰嚱鏁板鐢ㄣ€?
## Migration Plan

1. open锛氭湰鍙樻洿锛坧roposal/design/tasks锛夆啋 guard open --apply锛堝凡瀹屾垚锛夈€?2. design锛歜rainstorming 纭 D1-D9 鈫?Design Doc 鈫?guard design --apply銆?3. build锛氫富杩涚▼锛圢odeIPCServerUrl + handler + RemoteTerminalManager + WS token 浼氳瘽绠＄悊 + 閰嶇疆 store/CRUD锛夆啋 鍓嶇锛堥〉闈㈡嫹璐?鍓ョ AI+socket.io 閫氫俊+浣滀笟鍖哄煙娉ㄥ唽+閰嶇疆 UI锛夆啋 鑱旇皟銆?4. verify锛歵ypecheck/eslint/lint + 鎵嬪伐楠岃瘉澶栭儴娴忚鍣ㄧ粓绔緭鍏ヨ緭鍑?+ 瀹夊叏鏍￠獙锛堝紑鍏冲叧闂嫆缁濄€佺櫧鍚嶅崟杩囨护銆佹棤 token 鎷掔粷锛夈€?5. archive锛氬悓姝?delta spec 鈫?褰掓。銆?
鍥炴粴锛氭柊鍔熻兘澧為噺寮忥紝涓嶈Е纰?terminalIntegration/terminalSessionManager 鐜版湁閾捐矾锛涚Щ闄?Dock 娉ㄥ唽涓?switch case 鍗冲彲鍥為€€ UI锛學S 浜嬩欢涓庨厤缃瓨鍌ㄤ负鏂板涓嶅啿绐併€?
## Open Questions

1. ~~杩滅鏈哄櫒褰㈡€亊~锛堝凡纭锛氱鐞嗘湰鏈猴紝鏃犻渶澶栭儴鏈哄櫒閫氶亾锛?2. ~~杩滅鏈哄櫒閰嶇疆鏉ユ簮~~锛堝凡纭锛氫笉寤烘満鍣ㄥ垪琛紝鏀逛负鏈満璁块棶瀹夊叏閰嶇疆锛?3. **閰嶇疆鍏ュ彛褰㈠紡**锛欴ock 鏂板璁剧疆鍥炬爣锛堝鐢?DockInitMenuNames.Settings锛塿s 鑿滃崟鏍忓叆鍙ｏ紵build 闃舵瀹氥€?4. **IP 鐧藉悕鍗曞尮閰嶈涔?*锛氫粎绮剧‘ IP锛岃繕鏄敮鎸?CIDR/閫氶厤娈碉紵锛堝缓璁鏈熺簿纭?IP + 鍙墿灞曪級
5. **WS token 棰佸彂鏃舵満**锛歍OTP 楠岃瘉鎴愬姛鍚庣敱 `/auth/totp/validate` 涓€骞堕鍙戯紝杩樻槸缁堢椤甸娆″缓浼氳瘽鏃跺崟鐙崲鍙栵紵锛堝缓璁墠鑰咃紝澶嶇敤鐜版湁 validate 鍝嶅簲鎵╁睍锛?