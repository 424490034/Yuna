---
archived-with: 2026-08-03-plan-mode-v2-parity
pulse_change: plan-mode-v2-parity
role: technical-design
canonical_spec: openspec
---

## Context

yuan-platform 褰撳墠鐨勬潈闄愭ā寮忕郴缁熷憟鐜?涓夊纰庣墖鍖栨灇涓?+ 浜屽厓纭紪鐮?UI + Composer Override 浠ｇ爜宸茶縼绉讳絾闆惰皟鐢?鐨勭姸鎬侊細

- **鏋氫妇纰庣墖鍖?*锛歚Inputbar.tsx`锛坄default|plan` 鏈湴 state锛夈€乣permissionModeTool.tsx`锛? 妗ｇ┖楠ㄦ灦锛夈€乣transport.ts`锛坄explore|ask|auto` 鏈敤锛?- **Main 灞傛垚鐔?*锛歚toolRules.ts` 宸叉敮鎸?4 妗ｅ垎鏀€乣SystemAiAgent.ts` 浠?`permissionMode === 'plan'` 浣滀负鍚敤 ClaudeCodeAgent 鐨勫紑鍏炽€乣ClaudeCodeRuntimeDriver` 宸叉湁 `setPermissionMode` 璋冪敤鐐?- **鍩虹璁炬柦宸茶縼绉?*锛歚PermissionRequestComposer`锛坧riority 90锛夈€乣AskUserQuestionComposer`锛坧riority 100锛夈€乣useToolApprovalComposerOverrides`銆乹uickPanel 绯荤粺銆乣builtinApproval.ts` 鐧藉悕鍗曞父閲忓潎宸蹭粠 cherry-studio 杩佺Щ杩囨潵锛屼絾澶勪簬闆惰皟鐢ㄦ垨搴熷純鐘舵€?- **瀹℃壒 UI 鏃ч摼璺?*锛歚UnifiedAiChatPanel` 閫氳繃 `aboveSender` prop 娉ㄥ叆鍐呰仈 `ApprovalItem` / `AskUserQuestionCard`

cherry-studio 鐨勫搴斿疄鐜板凡缁忔垚鐔燂細5 妗?schema锛堝惈 `auto`锛? `agent.configuration.permission_mode` 鎸佷箙鍖?+ `reconcile` 鐑垏鎹?SDK + Composer Override 鎺ョ杈撳叆鏍忋€?
## Goals / Non-Goals

**Goals:**

- 缁熶竴 permissionMode 鏋氫妇涓?cherry 椋庢牸 5 妗ｏ紙`default` / `acceptEdits` / `bypassPermissions` / `plan` / `auto`锛?- 淇濈暀"plan=鍚敤 SDK"澶栧眰浜屽厓寮€鍏筹紝鍦?Plan 妯″紡鍐呴儴鏂板 5 妗?Claude 瀛愭ā寮忛€夋嫨鍣?- agent 閰嶇疆鎸佷箙鍖栨ā寮忛€夋嫨锛岃繍琛屼腑鐑垏鎹?SDK锛坮econcile 鈫?`setPermissionMode`锛?- 鎺ラ€?Composer Override 瀹℃壒 UI锛堝惎鐢ㄩ浂璋冪敤鐨勮縼绉讳唬鐮侊紝绉婚櫎鏃?`aboveSender` 閾捐矾锛?- 钀藉湴 `auto` 妗ｈ涔夛紙閫忎紶 SDK + 鍐呯疆鍙宸ュ叿鐧藉悕鍗曟敞鍏ワ級
- 淇 `builtinApproval.ts` 鐨?`cron/notify/config` 鍛藉悕閿欓厤锛坄cherry-tools` 鈫?`autonomy-tools`锛夛紝琛ュ厖 `cli_*`

**Non-Goals:**

- **涓?*瑙ｈ€?鍚敤 SDK"涓?permissionMode=plan"鐨勮矾鐢憋紙淇濈暀浜屽厓寮€鍏宠涔夛紝浠呭湪 plan 鍐呭祵瀛愭ā寮忥級
- **涓?*瀹炵幇 cherry 鐨勫畬鏁?`agent.configuration` JSON blob + `PATCH /agents/:id` REST API锛坹uan 鐢ㄨ嚜宸辩殑 agent 瀛樺偍锛屽鐢ㄧ幇鏈夋洿鏂拌矾寰勶級
- **涓?*杩佺Щ cherry 鐨?`aiSdk` 杩愯鏃讹紙鏅€氳亰澶╄矾寰勶紝涓庢湰娆℃棤鍏筹級
- **涓?*瀹炵幇 cherry 鐨?`disabledAutoApproveTools` per-MCP-server "鎬绘槸鍏佽"瀛樺偍锛堟湰娆″彧鍋?SDK 鍘熺敓 `allowedTools` 鐧藉悕鍗?+ `auto` 妗ｉ€忎紶锛?- **涓?*鍗囩骇鏂扮増 `ChatComposer` / `AgentComposer` 鍙樹綋缁勪欢锛堜粎鍦ㄧ幇鏈?`Inputbar` 涓婃帴绾?Composer Override锛?- **涓?*杩佺Щ cherry 鐨?8 涓?PreToolUse hooks锛坹uan 宸叉湁鑷繁鐨?hook 浣撶郴锛屾湰娆′粎琛?AskUserQuestion 寮哄埗 ask 鐨勬渶灏忛€昏緫锛?
## Decisions

### D1锛氬灞?plan 寮€鍏充笌鍐呭眰 Claude 瀛愭ā寮忕殑宓屽鍏崇郴

**鍐崇瓥**锛氫繚鐣?`SystemAiAgent.ts` 鐨?`permissionMode === 'plan' 鈫?ClaudeCodeAgent` 璺敱涓嶅彉銆傛柊澧炵殑 5 妗?Claude 瀛愭ā寮忎綔涓?*鍐呭眰**閰嶇疆锛屽瓨鍌ㄤ簬 agent 閰嶇疆鐨?`claude_permission_mode` 瀛楁锛堜笌澶栧眰 `permissionMode` 鍒嗙锛夛紝浠呭湪 plan 妯″紡鐢熸晥鏃剁敱 Inputbar 鏆撮湶閫夋嫨鍣ㄣ€?
**涓轰粈涔?*锛歽uan-platform 鐨?鍚敤 SDK"鍏ュ彛涓?cherry 涓嶅悓鈥斺€攃herry 鏄?agentType 鍐冲畾锛寉uan 鏄?permissionMode=plan 鍐冲畾銆傚己琛岃В鑰︿細鍐插嚮鎵€鏈夌幇鏈夎皟鐢ㄦ柟锛圗dge AiSidebar銆乀erminalAiDrawer銆乄allpaperAiDrawer銆丱peratingFloor锛夛紝杩濆弽"鏈€澶х▼搴︿繚璇佸姛鑳芥甯告€?鐨勭敤鎴疯鍒欍€傚祵濂楁柟妗堟敼鍔ㄦ渶灏忎笖璇箟娓呮櫚銆?
**鏇夸唬鏂规**锛氬畬鍏ㄥ榻?cherry锛岃В鑰?鍚敤 SDK"涓?permissionMode"锛堟嫆缁濈悊鐢辫涓婏級銆?
### D2锛欳laude 瀛愭ā寮忓瓨鍌ㄥ瓧娈靛懡鍚?
**鍐崇瓥**锛氭柊澧炲瓧娈?`claude_permission_mode`锛堣€岄潪澶嶇敤 `permission_mode`锛夛紝閬垮厤涓庡灞?`permissionMode` 璇箟娣锋穯銆傜被鍨嬩负 5 妗ｆ灇涓撅紝榛樿鍊?`default`锛岄€氳繃 `normalizeClaudePermissionMode`锛坄.catch()` 闄嶇骇锛夎В鏋愩€?
**涓轰粈涔?*锛氬灞?`permissionMode`锛坄default|plan`锛夊喅瀹?鏄惁鍚敤 SDK"锛屽唴灞?`claude_permission_mode`锛? 妗ｏ級鍐冲畾"SDK 鍚敤鍚庣殑杩愯鏃舵潈闄愭。浣?锛屼袱鑰呰涔夋浜ゃ€傚鐢ㄥ悓鍚嶅瓧娈典細瀵艰嚧 Main 灞?`toolRules.ts` 鐨?`resolveSingleToolAccess` 鍒嗘敮閫昏緫娣蜂贡銆?
### D3锛歚toolRules.ts` 瀵?5 妗ｇ殑鍒嗘敮澶勭悊

**鍐崇瓥**锛歚resolveSingleToolAccess` 鏀逛负鎺ユ敹鍐呭眰 `claude_permission_mode`锛堣€岄潪澶栧眰 `permissionMode`锛変綔涓烘潈闄愬垽瀹氳緭鍏ャ€傚垎鏀細

- `bypassPermissions` 鈫?鍏ㄩ儴 `'auto'`锛堥櫎 AskUserQuestion 缁?hook 寮哄埗 `'prompt'`锛?- `acceptEdits` + `ACCEPT_EDITS_TOOLS` 闆嗗悎 鈫?`'auto'`
- `default` / `plan` 鈫?`DEFAULT_SAFE_TOOLS` 鈫?`'auto'`锛屽叾浣?`'prompt'`
- `auto` 鈫?閫忎紶缁?SDK锛岀敱 SDK 鍐呴儴妯″瀷渚у垎绫诲櫒鍐冲畾锛坹uan 渚т笉鍐嶅仛 `prompt` 鍒嗘敮锛屼笌 cherry 涓€鑷达級

**涓轰粈涔?*锛歝herry 鐨?`resolveClaudeToolAccess`锛坄toolRules.ts:75-125`锛夋鏄繖鏍疯璁＄殑鈥斺€擿auto` 妗ｅ畬鍏ㄤ氦缁?SDK锛寉uan 渚т笉鍋氶澶栧垽瀹氥€?
### D4锛欳omposer Override 鍚敤璺緞

**鍐崇瓥**锛氬湪 `Inputbar.tsx` 鎴栧叾鐖剁粍浠讹紙`V2ChatContent`锛変腑璋冪敤 `useToolApprovalComposerOverrides(parts)`锛屽皢杩斿洖鐨?overrides 娉ㄥ叆 `ComposerContext.Provider`銆傛棫 `aboveSender` 娉ㄥ叆璺緞绉婚櫎銆?
**涓轰粈涔?*锛歚useToolApprovalComposerOverrides` 宸茬粡瀹炵幇浜嗕粠 parts 鎵弿 pending 瀹℃壒銆佺粍瑁?`ComposerOverride[]`銆乷ptimistic dismiss 鍏ㄥ閫昏緫锛屽彧闇€鎺ョ嚎銆俙PermissionRequestComposer` / `AskUserQuestionComposer` 涓や釜 override 宸ュ巶涔熷畬鏁达紝priority 90/100 浠茶姝ｇ‘銆?
**鏇夸唬鏂规**锛氫繚鐣?`aboveSender` 鍐呰仈鍗＄墖锛堟嫆缁濈悊鐢憋細鐢ㄦ埛鏄庣‘瑕佹眰鍗囩骇鍒?Composer Override锛屼笖涓?cherry 瀵归綈鏄湰鍙樻洿鏍稿績鐩爣锛夈€?
### D5锛歳econcile 瑙﹀彂閾炬帴閫?
**鍐崇瓥**锛歚ClaudeCodeRuntimeDriver` 宸叉湁 `reconcileOnce`锛圠529-581锛夎皟鐢?`query.setPermissionMode()` 鐨勪唬鐮佽矾寰勩€傞渶瑕佹帴閫氱殑鏄?*瑙﹀彂閾?*锛歛gent 閰嶇疆鍙樻洿 鈫?浜嬩欢骞挎挱 鈫?`reconcileEntryConnection` 鈫?`reconcile` 鈫?`reconcileOnce`銆倅uan 鐨?agent 鏇存柊浜嬩欢鏈哄埗闇€纭锛堣嫢娌℃湁 cherry 鐨?`agentService.onAgentUpdated`锛屽垯鐢?yuan 鐜版湁鐨勪簨浠舵€荤嚎鎴?IPC锛夈€?
**澶辫触澶勭悊**锛歳econcile 澶辫触 fail-closed锛堝叧闂繛鎺ワ級锛岄伩鍏嶈繛鎺ユ墽琛屾瘮棰勬湡鏇村鏉剧殑绛栫暐锛堜笌 cherry 涓€鑷达級銆?
### D6锛氱櫧鍚嶅崟鍛藉悕淇

**鍐崇瓥**锛?
- `builtinApproval.ts` 鐨?`CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES` 绉婚櫎 `cron/notify/config`锛堝畠浠凡涓嶅睘浜?`cherry-tools` server锛?- 鏂板 `AUTONOMY_TOOLS_AUTO_APPROVED` = `['cron_list','cron_create','cron_delete','cron_trigger','notify','config_get','config_set']`锛堝墠缂€ `mcp__autonomy-tools__`锛?- 鏂板 `CLI_TOOLS_AUTO_APPROVED` = `['cli_list','cli_search']`锛堝墠缂€ `mcp__cli-tools__`锛宍cli_install` 浠嶉渶瀹℃壒锛?- 鏂板 `toBuiltinRuntimeName(server, tool)` 閫氱敤鏋勯€犲嚱鏁帮紙鏇夸唬纭紪鐮?`toCherryBuiltinRuntimeName`锛?- `buildDefaultAllowedToolsForMcp` 閲嶆柊鍚敤骞舵帴鍏?`buildClaudeCodeSessionSettings`

## Risks / Trade-offs

- **[澶栧眰 plan 榛樿鍊间笌鍐呭眰 default 妯″紡鐨勮涔夐噸鍙燷** 鈫?澶栧眰 `permissionMode: 'plan'` 鍐冲畾鍚敤 SDK锛屽唴灞?`claude_permission_mode: 'default'` 鍐冲畾 SDK 鍐呮潈闄愭。浣嶃€備袱鑰呭懡鍚嶇浉杩戜絾璇箟姝ｄ氦锛岄渶鍦?UI 鏂囨鍜屾敞閲婁腑鏄庣‘鍖哄垎锛堝灞?"Plan 妯″紡=AI 鍏堣鍒?锛屽唴灞?"Claude 鏉冮檺妗ｄ綅=宸ュ叿鎵ц绛栫暐"锛?- **[auto 妗ｆ晥鏋滀緷璧栨ā鍨嬭兘鍔沒** 鈫?`auto` 妗ｇ殑"瀹夊叏妫€鏌ラ樆鏂珮椋庨櫓"鏄?SDK/妯″瀷渚у垎绫诲櫒瀹炵幇锛屼笉鍚屾ā鍨嬭〃鐜颁笉涓€銆俇I 閫夋嫨鍣ㄩ渶灞曠ず warning锛堜笌 cherry 涓€鑷达細`warningKey: '...auto.warning'`锛?- **[Composer Override 鍚敤鍚庢棫 `aboveSender` 閾捐矾绉婚櫎鐨勫洖褰掗闄** 鈫?闇€纭鎵€鏈?`UnifiedAiChatPanel` 浣跨敤鑰咃紙Edge/Terminal/Wallpaper/OperatingFloor锛夊湪绉婚櫎 `aboveSender` 娉ㄥ叆鍚庡鎵逛粛姝ｅ父宸ヤ綔銆傚缓璁繚鐣?`aboveSender` prop 浣嗕笉鍐嶆敞鍏ュ鎵瑰唴瀹癸紙浠呬綔鍚戝悗鍏煎锛夛紝瀹℃壒缁熶竴璧?Override
- **[reconcile 瑙﹀彂閾句緷璧?yuan 鐜版湁浜嬩欢鏈哄埗]** 鈫?鑻?yuan 娌℃湁 `agentService.onAgentUpdated` 绛変环鐗╋紝闇€鏂板杞婚噺浜嬩欢鎬荤嚎鎴栧鐢?IPC銆傝繖鏄湰鍙樻洿涓?*鏈€涓嶇‘瀹?*鐨勯儴鍒嗭紝闇€鍦?build 闃舵 spike 楠岃瘉
- **[鐧藉悕鍗曞懡鍚嶄慨姝ｅ彲鑳藉奖鍝嶇幇鏈夎涓篯** 鈫?`cron/notify/config` 褰撳墠铏藉墠缂€閿欓厤锛坄mcp__cherry-tools__`锛夛紝浣嗚嫢 SDK 瀹為檯杩愯鏃跺蹇嶄簡杩欑閿欓厤锛堝閫氶厤绗﹀尮閰嶏級锛屼慨姝ｅ悗鍙嶈€屽彲鑳芥敼鍙樻斁琛岃涓恒€傞渶鍦ㄤ慨姝ｅ墠楠岃瘉 SDK 瀵瑰伐鍏峰悕鐨勭簿纭尮閰嶈鍒?
## Migration Plan

1. **Main 灞傚厛琛?*锛氱粺涓€ schema銆佷慨姝ｇ櫧鍚嶅崟銆佹帴閫?reconcile 瑙﹀彂閾撅紙涓嶆敼 UI锛屾棫 Inputbar 浜屽厓鎸夐挳浠嶅彲宸ヤ綔锛?2. **娓叉煋灞傝窡杩?*锛氭柊澧?5 妗ｉ€夋嫨鍣ㄣ€佸惎鐢?Composer Override銆佺Щ闄ゆ棫 `aboveSender` 瀹℃壒娉ㄥ叆
3. **鍥炲綊楠岃瘉**锛氭墍鏈?`UnifiedAiChatPanel` 浣跨敤鑰咃紙4 涓?feature锛夐€愪竴楠岃瘉瀹℃壒閾捐矾姝ｅ父
4. **鍥炴粴绛栫暐**锛氳嫢 Composer Override 鍚敤鍚庡嚭鐜板洖褰掞紝鍙€氳繃 feature flag锛堟垨涓存椂淇濈暀 `aboveSender` 璺緞锛夊揩閫熷洖婊?
## Open Questions锛堝凡瑙ｅ喅锛?
- ~~yuan-platform 鐨?agent 閰嶇疆鏇存柊浜嬩欢鏈哄埗鏄粈涔堬紵~~ 鈫?**宸茶В鍐?*锛歳econcile 閾捐矾宸插畬鏁存惌寤猴紙`notifyAgentUpdatedByAgentId` 鈫?`handleAgentUpdated` 鈫?`applyReconcileResult` 鈫?`connection.reconcile`锛夛紝浠呯己涓?Feature Agent 鐨?IPC handler 瑙﹀彂婧愩€傛柊澧?`/ai/feature-agent/update-config` handler 鎺ラ€氥€俢anHotPatch 鐢?Feature Agent ID 鍖归厤銆?- ~~SDK 瀵?`allowedTools` 鐨勫尮閰嶈鍒欐槸绮剧‘鍖归厤杩樻槸鏀寔閫氶厤绗︼紵~~ 鈫?**寰?build 闃舵楠岃瘉**锛堝凡鏈?`mcp__cherry-tools__*` 閫氶厤绗﹀厛渚嬶紝绮剧‘鍖归厤 + 閫氶厤绗﹀苟瀛橈級銆?- ~~鏂扮増 ChatComposer / AgentComposer 鍙樹綋缁勪欢鏄惁浼氬湪鐭湡鍐呰鍚敤锛焴~ 鈫?**鏈浠呭湪鐜版湁 Inputbar 鎺ョ嚎 Override**锛屾柊鐗堝彉浣撲笉鍦ㄦ湰娆¤寖鍥淬€?
## Brainstorming 纭鐨勫疄鐜扮粏鑺?
### 澶栧眰 plan 寮€鍏虫寔涔呭寲锛堢敤鎴风‘璁よ拷鍔狅級

澶栧眰 `permission_mode`锛坄default|plan`锛変篃鎸佷箙鍖栧埌 `agentTable.configuration`锛屼笉鍐嶄娇鐢ㄦ湰鍦?state銆傜敤鎴蜂笅娆¤繘鍏ヤ細璇濇椂澶嶇敤涔嬪墠鐨勮缃€俙Inputbar.tsx` 浜屽厓鎸夐挳浠?`useState` 鏀逛负璇?agent 閰嶇疆 + 閫氳繃鏂?IPC 鎸佷箙鍖栥€?
### 缁勪欢鏀瑰姩娓呭崟锛?0 椤癸紝鎸変緷璧栭『搴忥級

**Main 灞傦紙M1-M6锛屽厛琛岋級锛?*
- **M1** agentTable.configuration 瀛楁鎵╁睍锛歚permission_mode`锛坄default|'plan'`锛岄粯璁?`plan`锛? `claude_permission_mode`锛? 妗ｏ紝榛樿 `default`锛夈€俙AgentService.getAgentConfig` 璇诲彇涓ゅ瓧娈点€?- **M2** 鏂板 IPC handler `/ai/feature-agent/update-config`锛氫綅缃?`nodeServer/server/ai/featureAgent/updateConfig.ts`锛屾祬鍚堝苟 configuration 鈫?`AgentDataService.updateAgent` 鈫?`notifyAgentUpdatedByAgentId(agentId, updates)`銆傝矾鐢辨敞鍐屽埌 `router.ts` + `NodeIPCServerUrl` 鏋氫妇銆?- **M3** `toolRules.resolveSingleToolAccess` 鏀逛负鎺ユ敹鍐呭眰 5 妗ｏ紙闈炲灞?permissionMode锛夈€傚垎鏀細`bypassPermissions`鈫抋uto锛堥櫎 AskUserQuestion锛夛紱`acceptEdits`+`ACCEPT_EDITS_TOOLS`鈫抋uto锛沗auto`鈫掗€忎紶 SDK锛坹uan 渚ф棤 prompt 鍒嗘敮锛夛紱`default`/`plan`鈫抈DEFAULT_SAFE_TOOLS`鈫抋uto锛屽叾浣?prompt銆?- **M4** `settingsBuilder` + `builtinApproval` 淇锛歱ermissionMode 浠?`claude_permission_mode` 璇诲彇锛堥潪澶栧眰锛夛紝绉婚櫎 L1844 `?? 'plan'` 鏀?`?? 'default'`锛涗慨姝?`cron/notify/config` 鈫?`autonomy-tools` 鍓嶇紑锛涜ˉ鍏?`cli_list/cli_search` 鈫?`cli-tools` 鍓嶇紑锛涢噸鏂板惎鐢?`buildDefaultAllowedToolsForMcp` 鎺ュ叆涓诲叆鍙ｃ€?- **M5** AskUserQuestion 寮哄埗 ask hook锛堟渶灏忥級锛歚bypassPermissions` 涓嬩粛杩斿洖 `permissionDecision: 'ask'`銆?- **M6** `SystemAiAgent` 璺敱寰皟锛氬灞?`permissionMode` 浠?agent 閰嶇疆璇诲彇锛堥潪鏈湴 state锛夛紝`=== 'plan'` 鈫?鍚敤 `ClaudeCodeAgent`锛堣矾鐢变笉鍙橈級銆?
**娓叉煋灞傦紙R1-R4锛岃窡杩涳級锛?*
- **R1** `useFeatureAgentConfig` hook锛堟柊澧烇級锛氳鍙?agent 閰嶇疆锛坄permission_mode` + `claude_permission_mode`锛夛紝璋冪敤 IPC 鎸佷箙鍖栵紝闈欓粯鏇存柊锛堟棤 toast锛夈€?- **R2** `Inputbar.tsx` 鏀归€狅細L857-873 浜屽厓鎸夐挳浠庢湰鍦?state 鏀逛负璇?agent 閰嶇疆 + 鎸佷箙鍖栵紱鏃佷晶鏂板 Claude 瀛愭ā寮忛€夋嫨鍣紙5 妗ｏ紝浠呭灞?plan 鏃舵樉绀猴級锛涢€夋嫨鍣ㄦ牱寮忛伒寰?styled-components + Color.ts/FontSize.ts/FontWeight.ts銆?- **R3** Composer Override 鎺ョ嚎鍚敤锛歚V2ChatContent` 鎴?`Inputbar` 璋冪敤 `useToolApprovalComposerOverrides(parts)`锛屾敞鍏?`ComposerContext.Provider`锛岄獙璇?`PermissionRequestComposer`(p90) / `AskUserQuestionComposer`(p100) 姝ｇ‘鎺ョ銆?- **R4** 绉婚櫎鏃?aboveSender 瀹℃壒娉ㄥ叆锛歚UnifiedAiChatPanel` L134-183 绉婚櫎鍐呰仈 `ApprovalItem` / `AskUserQuestionCard`锛沗aboveSender` prop 淇濈暀浣嗗唴瀹规竻绌猴紙鍚戝悗鍏煎锛屽彲蹇€熷洖濉洖婊氾級銆?
**娴嬭瘯锛圱1-T3锛屾敹灏撅級锛?*
- **T1** jest 鍗曞厓娴嬭瘯锛歚toolRules.test.ts`锛? 妗ｇ敤渚?+ AskUserQuestion 杈圭晫锛夈€乣builtinApproval.test.ts`锛堝墠缂€淇锛夈€乣normalizeClaudePermissionMode.test.ts`锛堥檷绾э級銆?- **T2** 4 涓?UnifiedAiChatPanel 浣跨敤鑰呭洖褰掞細Edge AiSidebar / TerminalAiDrawer / WallpaperAiDrawer / OperatingFloor銆?- **T3** 鍏ㄩ摼璺啋鐑燂細5 妗?脳 宸ュ叿瀹℃壒 脳 Composer Override銆?
### UI 璁捐寮曠敤鐜版湁杩佺Щ缁勪欢

`PermissionRequestComposer`锛坧riority 90锛夊拰 `AskUserQuestionComposer`锛坧riority 100锛夊凡浠?cherry-studio 杩佺Щ涓斿甫瀹屾暣鏍峰紡锛屾湰娆℃帴绾垮惎鐢紝涓嶉噸鏂拌璁¤瑙夈€傛柊澧?5 妗ｉ€夋嫨鍣ㄤ笌 Inputbar 宸ュ叿鏍忚瑙変竴鑷淬€?
### 娴嬭瘯绛栫暐锛坖est 寮哄埗锛?
- 鍗曞厓娴嬭瘯锛歚toolRules` 5 妗ｃ€乣builtinApproval` 鍓嶇紑銆乣normalize` 闄嶇骇
- 闆嗘垚鍐掔儫锛歚default`鈫払ash鈫掑鎵瑰崱鐗団啋approve锛沗acceptEdits`鈫扙dit鈫掕嚜鍔ㄦ斁琛岋紱杩愯涓垏 `bypassPermissions`鈫掔儹鍒囨崲锛沗auto`鈫掑父瑙勬斁琛?楂橀闄╅樆鏂紱4 浣跨敤鑰呭洖褰?- 鍥炲綊锛歚pnpm run typecheck` + `pnpm run lint`锛堜粎淇敼鏂囦欢锛?