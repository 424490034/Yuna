# Pulse Spec Projection

- Change: ide-agent-external-gateway
- Phase: design
- Mode: beta
- Context hash: 30c53b23693b896eda33ae19a44bb0793867efa7f6f9f83e5ac387b3272caf99

Generated-by: pulse-handoff.sh

OpenSpec delta specs remain canonical. This file is a deterministic full-text projection for lower-token Build handoff; regenerate it when source artifacts change.

## openspec\changes\ide-agent-external-gateway\proposal.md

- Role: proposal
- Source: openspec\changes\ide-agent-external-gateway\proposal.md
- Lines: 1-18
- SHA256: c327b1512e814561ac510a2ba67c1f4cc79f44ea59ea59d99112989e97237129

```md
# IDE 瀵瑰鏅鸿兘浣撶綉鍏筹紙MCP + Skill 鍙屽舰鎬侊級鎶€鏈柟妗?
## Why锛堥棶棰樹笌鐩爣锛?
`docs/ide.md` 宸茬粰鍑恒€孖DE 瀵瑰鏅鸿兘浣撶綉鍏筹紙鏂规 B锛夈€嶈璁★細鐙珛鐧藉悕鍗曡矾鐢?+ API Key 閴存潈銆丯ode API 鍙栨暣娈碉紙鏉冨▉锛? WS 娴佸紡锛堝姞閫燂級銆佷笓灞?`openclaw-editor` surface 鎵胯浇璋冪敤韬唤銆侀棬鍥炴墽闂幆銆乻kill 灏佽銆備絾璇ユ枃妗?*鏈鐩?*浠ヤ笅涓夌偣璇夋眰锛?
1. **瀵瑰褰㈡€?*锛氭枃妗ｅ彧鍐欎簡 skill 灏佽锛屾湭鎻愪緵 **MCP** 褰㈡€併€?2. **娑堣垂鏂硅寖鍥?*锛氭枃妗ｅ彧闈㈠悜 openclaw锛屾湭瑕嗙洊 **hermes**锛堜笖 hermes 鍙兘灏氭湭瀹夎锛夈€?3. **浜や粯閫氶亾**锛氭枃妗ｆ湭璇存槑濡備綍鍊熷姪 `src/renderer/packages/ide` 鐨?*缂栫爜 CLI 娉ㄥ叆**閾捐矾鎶婅兘鍔涘垎鍙戝埌鐩爣宸ュ叿銆?
姝ゅ锛屾枃妗ｆ妸 `headless` 鏃犵獥鍙ｈ韩浠藉垪涓?*杩滄湡 P3**锛屼絾鏈闇€姹傝姹傘€屾帴绠＄獥鍙ｆ椂鍚庡彴杩愯銆佷笉灞曠ず鍓嶅彴銆嶃€?
**鐩爣**锛?
1. 鎶?yuna IDE 鏅鸿兘浣撹兘鍔涳紙**宸ヤ綔鍖?/ 浼氳瘽鍘嗗彶 / 鍙栨寚瀹氫細璇濊緭鍑?/ 鍚戞寚瀹氫細璇濇彁浜?*锛変互 **MCP + Skill 鍙屽舰鎬?*瀵瑰鎻愪緵锛屼緵 **hermes / openclaw** 璋冪敤銆?2. 浜や粯璧?`packages/ide` 鐨?*缂栫爜 CLI 娉ㄥ叆閾捐矾**锛坄buildPlatformMcpForCli` 鈫?`buildConfigFiles` 鈫?`configWriter`锛夛紝骞跺仛**瀹夎鎰熺煡**锛堢洰鏍囨湭瀹夎鏃朵笉闃诲銆佹爣璁板緟娉ㄥ叆銆佹彁渚涘彲澶嶅埗鐗囨锛夈€?3. 閴存潈澶嶇敤 **`/agent-api` + `ApiKeyManager`**锛汳CP 绔偣鎸傚湪 `/agent-api/mcp` 涓嬨€?4. 璋冪敤韬唤鐢?*闅愯棌鐨?`openclaw-editor` 绐楀彛**锛坄show:false`锛夋壙杞斤紝涓嶅崰鐢ㄧ敤鎴疯鍥俱€佷笉灞曠ず鍓嶅彴銆?5. 鎻愪氦閾捐矾**蹇呴』闂幆**锛氬閮ㄥ彲鎷垮埌瀹屾暣缁撴灉锛屼篃鍙搷搴?*浜や簰闂?*锛屼笉鍑虹幇浼氳瘽姘镐箙鎸傝捣銆?
## What Changes锛堝彉鏇磋寖鍥达級

- **鏂板 MCP server `yuna-ide-agent`**锛氬鍐呮寕杩?yuna 鏃㈡湁 in-process MCP 娉ㄥ唽琛紙`@modelcontextprotocol/sdk` 鐨?`McpServer`锛夛紝瀵瑰鍚屾椂鎻愪緵 **streamableHttp锛堟寚鍚?`/agent-api/mcp`锛?* 涓?**stdio shim锛坄yuna-mcp-ide-agent`锛?* 涓ょ浼犺緭銆傚伐鍏烽泦锛歚workspace_get` / `thread_list` / `thread_messages` / `chat_send` / `chat_status` / `chat_gate_respond`銆?- **鎵╁睍缂栫爜 CLI 娉ㄥ叆閾捐矾**锛歚buildPlatformMcpForCli` / `buildConfigFiles` 鏂板 **hermes + openclaw** 鎶曞奖鍒嗘敮锛屽苟鎸夋棦鏈?`shareWithOpenclaw` 瀛楁杩囨护锛沗configWriter` 鍘熷瓙鍐欏叆鐩爣宸ュ叿閰嶇疆銆?- **鏂板闅愯棌 `openclaw-editor` surface**锛氭寜 `docs/ide.md` 搂6.5 鏀瑰姩娓呭崟钀藉湴锛屼絾绐楀彛鍒涘缓鏃?`show:false`锛屾壙杞藉閮ㄨ皟鐢ㄨ韩浠戒笌浜嬩欢锛堣閬?`pushIdeChatEvent` 鏃犵獥鍙ｉ潤榛樹涪寮冿級銆?- **浜嬩欢澶栧彂 + 闂ㄥ洖鎵?*锛氭寜 搂6.2 / 搂6.6 鍦?`pushIdeChatEvent` 鏃佽矾璁㈤槄閫氶亾锛涘閮ㄧ粡 `chat.gateRespond` 鍥炴墽 `agent:toolApprovalRespond`銆?- **skill 灏佽**锛氫骇鍑?`SKILL.md`锛屽弻钀界偣锛坄.yuna/skills/<slug>/` 鎭掑彲鐢紱`~/.openclaw/skills/<slug>/` 浠?openclaw 瀛樺湪鏃惰惤鐩橈級銆?- **瀹夎鎰熺煡浜や粯**锛氭帰娴嬬洰鏍囧伐鍏锋槸鍚﹀畨瑁咃紙澶嶇敤鐜版湁浜岃繘鍒?璺緞鎺㈡祴锛夛紱鏈畨瑁呭垯銆屽緟娉ㄥ叆闃熷垪銆? 鍙鍒?MCP 鎺ュ叆鐗囨銆?
## Non-Goals锛堥潪鑼冨洿锛?
- 涓嶅仛鍏綉鏆撮湶锛涗粎闈㈠悜鏈満 / 灞€鍩熺綉鍐呯殑 hermes / openclaw 璋冪敤銆?- 涓嶆敼閫犵幇鏈?yuna鈫抩penclaw 姝ｅ悜閾捐矾锛圙atewayManager 瀹㈡埛绔涓轰笉鍙橈級銆?- 涓嶅仛銆屾棤绐楀彛韬唤銆嶇殑 headless锛堟湰鏈熺敤闅愯棌绐楀彛鏇夸唬锛浡? P3 浠嶄负杩滄湡锛夈€?- 涓嶆敼浼氳瘽瀛樺偍妯″瀷涓庝笂涓嬫枃鍘嬬缉瀹炵幇銆?- 涓嶆柊澧炵浜屽浼氳瘽 / 宸ヤ綔鍖哄唴鏍革紱澶嶇敤鏃㈡湁 IDE RPC銆?- 涓嶄慨鏀圭敤鎴风獥鍙ｇ殑宸ヤ綔鍖鸿韩浠戒笌銆屼笂娆″伐浣滃尯銆嶅叏灞€绉嶅瓙銆?
## Success Criteria锛堥獙鏀舵爣鍑嗭級

1. 澶栭儴锛坔ermes / openclaw锛夌粡 MCP 鎴?skill 鑳藉畬鎴愩€屾彁浜?鈫?杞 鈫?鎷夊彇瀹屾暣缁撴灉銆嶇鍒扮闂幆銆?2. 浜х敓瓒?2 涓囧瓧绗﹁緭鍑烘椂锛屾湯鏉?assistant 姝ｆ枃**瀹屾暣**锛堝惈寮€澶达級锛岃瘉鏄庢湭浣跨敤 WS live 灏鹃儴鎴柇浣滀负姝ｆ枃婧愩€?3. 缂虹渷 `mode` 鍙栨柊澧炪€岄粯璁ゆ櫤鑳戒綋銆嶈缃紱缂虹渷 `modelId` 鍙?`defaultModel`锛涙樉寮忓€煎潎鐢熸晥銆?4. 鍚?thread 骞跺彂鎻愪氦杩斿洖 `chat-in-flight`锛屼笉浜х敓绗簩鏉″苟鍙戣疆锛堟棤鑴忓啓锛夈€?5. 宸ュ叿瀹℃壒 / 缁撴瀯鍖栨彁闂棬鍙澶栭儴鍥炴墽骞剁户缁紝鏃犳案涔呮寕璧枫€?6. 涓撳睘绐楀彛鐢ㄦ埛涓嶅彲瑙侊紙`show:false`锛夛紱鐢ㄦ埛绐楀彛鏃犲閮ㄤ細璇濅簨浠朵覆鍏ワ紱涓撳睘绐楀彛鍏抽棴鍚庡閮ㄤ細璇濊涓涓旇闃呮柟鏀跺埌閫氱煡銆?7. 鏃?Key / 閿欒 Key 璋冪敤缃戝叧琚嫆锛涚櫧鍚嶅崟澶?action 鏈巿鏉冿紱閿欒涓嶆硠闇插唴閮ㄧ粏鑺傘€?8. 鐩爣宸ュ叿鏈畨瑁呮椂锛岀綉鍏宠兘鍔涗粛鍙浠绘剰 MCP 瀹㈡埛绔帴鍏ワ紙MCP 涓庡畨瑁呰В鑰︼級锛屼笖鎻愪緵鍙鍒剁墖娈点€?9. 涓昏繘绋嬮€昏緫鍏峰 Jest 娴嬭瘯涓旈€氳繃锛泃ypecheck / lint 閫氳繃銆?
## 鍏宠仈鏂囨。

- `docs/ide.md` 鈥?瀵瑰鏅鸿兘浣撶綉鍏筹紙鏂规 B锛夊熀绾胯璁°€?- `docs/agent-debug.md` 鈥?RPC 璋冪敤绾﹀畾涓?`chat:send` 鐨?`yunaWinId` 绾︽潫銆?- `docs/yuna-software-agent-mcp-feasibility.md` 鈥?杞欢 Agent MCP 鍙鎬с€?
```

## openspec\changes\ide-agent-external-gateway\design.md

- Role: open-design-notes
- Source: openspec\changes\ide-agent-external-gateway\design.md
- Lines: 1-34
- SHA256: 2f903c7dcf6929f3ba7da302f708a576246d8641f510be40c1a8823f3bf33fb2

```md
# 楂樺眰鏋舵瀯鍐崇瓥 鈥?IDE 瀵瑰鏅鸿兘浣撶綉鍏筹紙MCP + Skill 鍙屽舰鎬侊級

> 鏈枃浠舵槸 open 闃舵鐨勯珮灞傛灦鏋勫喅绛栧熀绾匡紱璇︾粏鎶€鏈柟妗堝湪 design 闃舵浜у嚭鍒?`docs/<change>/solution.md`銆?
## 鍐崇瓥 1锛氬澶栧舰鎬?= MCP 涓轰富 + Skill 涓鸿緟锛堝弻褰㈡€侊級

- **閫夋嫨**锛氬悓鏃舵彁渚?MCP server 涓?`SKILL.md`锛?*MCP 涓轰富**锛堢粨鏋勫寲宸ュ叿璋冪敤锛夛紝**Skill 涓鸿緟**锛堜汉璇绘寚寮?+ 涓嶆敮鎸?MCP 鐨勫厹搴曪級銆?- **鐞嗙敱**锛歁CP 鏄▼搴忓寲璋冪敤鐨勫己濂戠害锛汼kill 瑕嗙洊銆屾秷璐规柟涓嶆敮鎸?MCP銆嶄笌銆岄渶瑕佷汉璇昏鏄庛€嶇殑鍦烘櫙銆備簩鑰呭叡浜悓涓€鍚庣缃戝叧锛屼笉閲嶅鐘舵€佹満銆?- **钀界偣**锛歁CP = `yuna-ide-agent`锛汼kill = `SKILL.md` 鍙岃惤鐐癸紙`.yuna/skills/` + `~/.openclaw/skills/`锛夈€?
## 鍐崇瓥 2锛歁CP server 褰掑睘 = yuna in-process 鍐呯疆 server + 鍙屼紶杈?
- **閫夋嫨**锛歁CP server 浣滀负 yuna 鏃㈡湁 in-process MCP 娉ㄥ唽琛紙`@modelcontextprotocol/sdk` 鐨?`McpServer`锛変腑鐨?*鍐呯疆 server**锛坄yuna-ide-agent`锛夛紱瀵瑰鍚屾椂鏆撮湶 **streamableHttp锛坄/agent-api/mcp`锛?* 涓?**stdio shim**锛坄yuna-mcp-ide-agent`锛夈€?- **鐞嗙敱锛堝凡楠岃瘉锛?*锛歽una 宸茬敤 `McpServer` + `InMemoryTransport` 鎵胯浇鍐呯疆 server锛屾柊澧炰竴涓唴缃?server 鏄?*鏈€灏忔墿灞曠偣**銆?- **浼犺緭鍙栬垗**锛欻TTP 涓洪粯璁わ紙娑堣垂鏂瑰彧濉?url锛屾棤闇€鍒嗗彂杩涚▼锛夛紱stdio 涓哄厹搴曪紙涓嶆敮鎸佽繙绋嬩紶杈撶殑娑堣垂鏂癸級銆?
## 鍐崇瓥 3锛氱綉鍏抽棴閴存潈搴曞骇 = 澶嶇敤 `/agent-api` + `ApiKeyManager`

- **閫夋嫨**锛歁CP 绔偣鎸傚湪 `/agent-api/mcp` 涓嬶紝澶嶇敤鏃㈡湁 `totpGateway` / `localNetworkCheck` / `ApiKeyManager`锛涗笉鏂伴€犻壌鏉冦€?- **鐞嗙敱**锛氭枃妗?搂6.3 宸插垽瀹氥€孉PI Key 鏈€閫傚悎鏈満闀挎湡绋嬪簭鍖栬皟鐢ㄣ€嶏紱`ApiKeyManager` 鎻愪緵 `list / create / revoke`锛屾敮鎸佸悐閿€銆佷笉纭紪鐮併€?- **鏆撮湶闈?*锛氭柊寤虹嫭绔嬬櫧鍚嶅崟璺敱锛?*涓嶅鐢?`/api` 鍏ㄩ噺**锛涢粯璁や粎鏈満鍥炵幆鍙揪銆?
## 鍐崇瓥 4锛氫氦浠橀€氶亾 = 鎵╁睍 packages/ide 缂栫爜 CLI 娉ㄥ叆閾捐矾

- **閫夋嫨**锛氭妸 `yuna-ide-agent` 浣滀负骞冲彴 MCP 鐩綍锛坄McpServerStore`锛変腑甯﹀叡浜涔夌殑鏉＄洰锛涙墿灞?`buildPlatformMcpForCli`锛坔ermes / openclaw 鏂硅█鎶曞奖锛変笌 `buildConfigFiles`锛堟柊澧炲垎鏀級锛屽苟鎸夋棦鏈?`shareWithOpenclaw` 瀛楁杩囨护锛沗configWriter` 鍘熷瓙鍐欏叆銆?- **鐞嗙敱锛堝凡楠岃瘉锛?*锛歚buildPlatformMcpForCli` 宸插疄鐜般€屽钩鍙?MCP 鐩綍 鈫?鍚?CLI 鏂硅█銆嶆姇褰憋紱浣嗙洰鍓?*鏈寜 `shareWithOpenclaw` 杩囨护**涓?*鏈鐩?hermes / openclaw**銆傝ˉ杩欎袱鐐瑰嵆鍙鐢ㄦ暣鏉℃敞鍏ラ摼璺€?- **hermes 鐜扮姸**锛氬叾 builder **鍙敞鍏?model锛坹aml + env锛夛紝涓嶆敞鍏?MCP** 鈫?闇€鎵╁睍 `config.yaml` 澧炲姞 MCP / 缃戝叧鎺ュ叆娈点€?
## 鍐崇瓥 5锛氳皟鐢ㄨ韩浠?= 闅愯棌 `openclaw-editor` 绐楀彛锛坄show:false`锛?
- **閫夋嫨**锛氬鐢?`docs/ide.md` 搂6.4 鐨?`openclaw-editor` surface 鎵胯浇韬唤锛涗絾鍒涘缓鏃?`show:false`锛?*涓嶅睍绀哄墠鍙般€佷笉鍏ョ敤鎴疯鍥?*銆?- **鐞嗙敱锛堢‖绾︽潫锛?*锛歚pushIdeChatEvent` 鎵句笉鍒扮獥鍙ｄ細**闈欓粯涓㈠純**锛埪?.5锛夛紝绾?headless 闇€鏂伴€犳姇閫掔洰鏍囷紙搂8 P3锛岃繙鏈燂級銆傞殣钘忕獥鍙ｆ槸銆岄浂鏀归€犺韩浠?+ 浜嬩欢鍙敤銆嶇殑鏈€绋宠В銆?- **鐢熷懡鍛ㄦ湡**锛氱収鎼?搂6.9鈥斺€擿closed` 鈫?涓璇ョ獥鍙ｆ壙杞界殑澶栭儴浼氳瘽 + 閫氱煡璁㈤槄鏂癸紝涓嶈８濂斿埌瀹夸富銆?- **鏃犻伄缃?*锛氱獥鍙ｇ敤鎴蜂笉鍙锛屾棤闇€ 搂6.8 鐨勬帴绠℃€侀伄缃┿€?
## 鍐崇瓥 6锛氬畬鎴愮粨鏋滆幏鍙?= 銆屾彁浜?+ 杞 + 鎷夊彇銆嶄负鏉冨▉锛學S 浠呭姞閫?
- **閫夋嫨**锛氶粯璁ょ瓥鐣ヤ负 `chat.send` 鈫?寰幆 `chat.status` 鑷?`running=false` 鈫?`thread.messages` 鍙栨湯鏉″畬鏁存鏂囷紱WS 浠呮彁渚涜繃绋嬩俊鍙蜂笌闂ㄤ簨浠躲€?- **鐞嗙敱锛堢‖绾︽潫锛?*锛歐S live 鏈?20k 灏鹃儴鎴柇锛埪?.5锛夛紝**涓嶈兘浣滄潈濞佹簮**銆傛暟鎹潈濞佹€х邯寰嬶細浠讳綍鏃跺埢閮借兘鐢?Node API 鎷夊洖瀹屾暣姝ｆ枃涓庣粓鎬併€?
## 鍐崇瓥 7锛氶棬鍥炴墽闂幆锛圥0锛屽繀椤讳笌浜嬩欢閫氶亾鎴愬浜や粯锛?
- **閫夋嫨**锛氶棬浜嬩欢缁忎簨浠跺鍙戦€氶亾鎺ㄧ粰璁㈤槄鏂癸紙`chat.gate.request`锛夛紱澶栭儴缁?`chat.gateRespond` 鍥炴墽锛堟槧灏?`agent:toolApprovalRespond`锛夈€?- **鐞嗙敱**锛氬鎵圭瓑寰呭櫒**鏃犺秴鏃?*锛屾棤鍥炴墽鍒欒杞?*姘镐箙鎸傝捣**锛埪?.6锛夈€傚紓姝ユ彁浜よ嫢涓嶅甫闂ㄩ棴鐜嵆涓鸿嚧鍛界己闄枫€?
## 鍐崇瓥 8锛氬畨瑁呮劅鐭ヤ氦浠橈紙搴斿 hermes 鏈畨瑁咃級

- **閫夋嫨**锛歁CP 鑳藉姏鏈綋瀹夸富鍦?yuna锛?*涓庣洰鏍囧伐鍏锋槸鍚﹀畨瑁呰В鑰?*锛涙敞鍏ョ幆鑺傚仛瀹夎鎺㈡祴鈥斺€斿凡瀹夎鍒欐敞鍏ワ紝鏈畨瑁呭垯鏍囪銆屽緟娉ㄥ叆銆? 鎻愪緵鍙鍒剁墖娈碉紱鐢ㄦ埛瀹夎鍚庣敱 launcher 棣栨鍚姩琛ユ敞鍏ャ€?- **鐞嗙敱**锛歁CP server 涓€鐩撮殢 yuna 杩愯锛屾秷璐规柟鍙渶鍦板潃鍗冲彲鎺ュ叆锛涙敞鍏ュ彧鏄垎鍙戯紝涓嶆槸鑳藉姏鏈綋銆?
## 鍏抽敭绾︽潫姹囨€?
| 绾︽潫 | 鏉ユ簮 |
|---|---|
| WS live 鏈?20k 灏鹃儴鎴柇锛屼笉寰椾綔姝ｆ枃婧?| `ideChatService.ts:595-597` |
| `pushIdeChatEvent` 鏃犵獥鍙ｉ潤榛樹涪寮?鈫?蹇呴』闅愯棌绐楀彛 | `ideChatService.ts:8661` |
| 鍚?thread 宸叉湁 `chat-in-flight` 纭棬 | `chatRpc.ts:1666-1668` |
| 鏂板 surface 婕忔敼 `isEditorSurfaceWindow` / 娓叉煋灞傜櫧鍚嶅崟 鈫?韬唤姹℃煋 | `workspaceRpc.ts:1016-1018` / `AppMainWorkspace.tsx:352-355` |
| 瀹℃壒绛夊緟鍣ㄦ棤瓒呮椂 鈫?闂ㄥ洖鎵у繀椤绘垚瀵逛氦浠?| `docs/agent-debug.md` |
| 涓昏繘绋嬮€昏緫 TDD | 椤圭洰瑙勫垯 |
| 涓ョ mock / 鍗犱綅瀹炵幇 | 椤圭洰瑙勫垯 |
```

## openspec\changes\ide-agent-external-gateway\tasks.md

- Role: tasks
- Source: openspec\changes\ide-agent-external-gateway\tasks.md
- Lines: 1-35
- SHA256: 35cb5471cd5caa8470e0c4a2add3982bdc958088723232b66c0e8f929127642c

```md
# 瀹炴柦浠诲姟鑽夋 鈥?IDE 瀵瑰鏅鸿兘浣撶綉鍏筹紙MCP + Skill 鍙屽舰鎬侊級

> 璇存槑锛氭湰娓呭崟鏄湭鏉ュ紑鍙戠殑鍙傝€冭崏妗堬紝涓嶆槸鏈?solution 宸ヤ綔娴佺殑 build checklist銆?
## Phase 0锛氬绾︾‘璁や笌瀹炴祴锛堜笉鍐欎骇鍝佷唬鐮侊級

- [ ] P0-1 瀹炴祴 `threads:messages` 杩斿洖浣撴槸鍚?*鍘熸牱**鍖呭惈 assistant 瀹屾暣姝ｆ枃锛堟湁鏃犲睍绀哄眰瑁佸壀锛夈€?- [ ] P0-2 瀹炴祴 `agent:toolApprovalRespond` 鐨?*骞傜瓑 / 鍐茬獊杩斿洖鐮?*锛堝弻鍥炴墽鍦烘櫙锛夈€?- [ ] P0-3 瀹炴祴涓撳睘绐楀彛 `closed` 鏃舵棦鏈夋敞鍐岃〃娓呯悊涓庝簨浠跺洖閫€鐨?*纭垏鏃跺簭**銆?- [ ] P0-4 纭 MCP SDK `McpServer` + 鏈満 HTTP锛坰treamableHttp锛夊湪 Electron 涓昏繘绋嬪唴鐨勫彲鐢ㄦ€т笌鐗堟湰銆?- [ ] P0-5 璁板綍缁撹锛屽喕缁?MCP 宸ュ叿濂戠害锛堝悕绉?/ 鍏ュ弬 / 鍑哄弬 / 閿欒鐮侊級銆?
## Phase 1锛氶殣钘?openclaw-editor surface锛圥0-1锛宨dentity锛?
- [ ] P1-1 `yunaAppWindow.ts`锛歚YunaWindowSurface` 鑱斿悎绫诲瀷鍔?`openclaw-editor`锛沗resolveWindowTitle` 鍔犲垎鏀€?- [ ] P1-2 `createYunaWindow` layout 绉嶅瓙鍒嗘敮锛氭柊澧?`openclaw-editor` 鍒嗘敮锛?*绌烘€侊紝涓嶇户鎵垮叏灞€銆屼笂娆″伐浣滃尯銆?*锛夛紝骞?**`show:false`**銆?- [ ] P1-3 `openOrFocusAsyncSurfaceWindow`锛氭樉寮忕‘璁ゆ柊 surface **涓嶇户鎵?*璋冪敤鏂瑰伐浣滃尯绉嶅瓙銆?- [ ] P1-4 鏂板瀵煎嚭 `newAsyncOpenclawEditorWindow` / `createAsyncOpenclawEditorWindow`銆?- [ ] P1-5 `asyncWindow/open.ts`锛歛ction 鑱斿悎绫诲瀷 + `parseLayoutSurface` 鍔犲€笺€?- [ ] P1-6 `workspaceRpc.ts` `isEditorSurfaceWindow` **蹇呴』绾冲叆**鏂?surface銆?- [ ] P1-7 `asyncWindow/manage.ts` `parseLayoutSurface` 鍔犲€硷紙surfaceStatus 鏌ヨ锛夈€?- [ ] P1-8 `yunaAppTray.ts` `getMainYunaWindow`锛?*鏄惧紡鎺掗櫎**鏂?surface銆?- [ ] P1-9 娓叉煋灞?`AppMainWorkspace.tsx` surface 鐧藉悕鍗?/ `shellLsPrefix` / `isolatedEditorSurface` / `layoutMode` 鏄犲皠鍔犲€笺€?- [ ] P1-10 `ideEntry.tsx` `shouldBootstrapExtHost` 鍒ゅ畾銆?- [ ] P1-11 `shellLayoutStorage.ts` `ShellLayoutMode` 鎸夐渶鎵╁睍锛沗workspaceWindowRoots.ts` `holderSurface` 璇箟鍐崇瓥銆?- [ ] P1-12 鐢熷懡鍛ㄦ湡锛氱獥鍙?`closed` 鈫?涓澶栭儴浼氳瘽 + 閫氱煡璁㈤槄鏂癸紙涓嶈８濂斿涓伙級銆?- [ ] P1-13 涓昏繘绋?Jest 娴嬭瘯锛坰urface 瑙ｆ瀽 / 韬唤闅旂 / 鐢熷懡鍛ㄦ湡锛夈€?
### 楠屾敹
- [ ] P1-14 鏂扮獥鍙ｅ彲闅愯棌鍒涘缓銆佺嫭绔嬭韩浠姐€佷笉姹℃煋鍏ㄥ眬绉嶅瓙锛涚敤鎴风獥鍙ｆ棤涓插叆浜嬩欢銆?
## Phase 2锛氬澶栫綉鍏宠矾鐢?+ 閴存潈锛圥0-2锛?
- [ ] P2-1 鏂板 `/agent-api` 鐧藉悕鍗曡矾鐢憋紙MCP 绔偣 `/agent-api/mcp`锛夈€?- [ ] P2-2 鎺ュ叆 `ApiKeyManager` 閴存潈锛堝ご閮ㄦ惡甯?key锛? `localNetworkCheck`锛堜粎鍥炵幆鍙揪锛夈€?- [ ] P2-3 瀹氫箟 MCP 宸ュ叿濂戠害涓庛€岃兘鍔涚櫧鍚嶅崟銆嶏紙鐧藉悕鍗曞 action 鏈巿鏉冿級銆?- [ ] P2-4 韬唤缁戝畾锛氬閮ㄨ皟鐢ㄧ粺涓€缁戝畾闅愯棌涓撳睘绐楀彛锛堟妸澶栭儴浼氳瘽閽夊埌璇ョ獥鍙ｏ級銆?- [ ] P2-5 涓昏繘绋?Jest 娴嬭瘯锛堥壌鏉冨け璐ユ嫆缁?/ 鐧藉悕鍗曞 404 / 韬唤瑙ｆ瀽姝ｇ‘锛夈€?
### 楠屾敹
- [ ] P2-6 鏃?Key / 閿欒 Key 琚嫆涓斾笉娉勯湶鍐呴儴缁嗚妭锛涚櫧鍚嶅崟澶?action 鏈巿鏉冦€?
## Phase 3锛歁CP server yuna-ide-agent锛圥0锛屾牳蹇冿級

- [ ] P3-1 鍦?yuna in-process MCP 娉ㄥ唽琛ㄦ柊澧炲唴缃?server `yuna-ide-agent`銆?- [ ] P3-2 瀹炵幇宸ュ叿锛歚workspace_get` / `thread_list` / `thread_messages` / `chat_send` / `chat_status` / `chat_gate_respond`锛堝唴閮ㄦ槧灏勬棦鏈?IDE RPC锛夈€?- [ ] P3-3 streamableHttp 浼犺緭锛氭毚闇?`/agent-api/mcp`銆?- [ ] P3-4 stdio shim锛氭柊澧?`yuna-mcp-ide-agent` 鍚姩鑴氭湰锛堢粡鍥炵幆 HTTP 璋?`/agent-api`锛夛紝闅忓簲鐢ㄥ垎鍙戙€?- [ ] P3-5 銆屾彁浜?+ 杞 + 鎷夊彇瀹屾暣缁撴灉銆嶆帹鑽愭祦绋嬪唴缃负宸ュ叿璇箟锛坄chat_status` 閫€閬胯疆璇級銆?- [ ] P3-6 涓昏繘绋?Jest 娴嬭瘯锛堝伐鍏锋槧灏?/ 閿欒鐮?/ 瀹屾暣姝ｆ枃杩斿洖锛夈€?
### 楠屾敹
- [ ] P3-7 浠绘剰 MCP 瀹㈡埛绔彲绔埌绔畬鎴愭彁浜や笌鍙栧畬鏁寸粨鏋滐紱瓒?2 涓囧瓧绗︽鏂囧畬鏁淬€?
## Phase 4锛氶棬鍥炴墽闂幆锛圥0-4锛?
- [ ] P4-1 浜嬩欢澶栧彂閫氶亾锛歚subscribe` / `unsubscribe`锛堟埧闂?`ide-chat:<threadId>`锛? 鏂嚎娓呯悊銆?- [ ] P4-2 鍦?`pushIdeChatEvent` 鏃佽矾瀹氬悜 emit锛堝甫绐楀彛鈫掔嚎绋嬫槧灏勶紝涓嶅箍鎾級銆?- [ ] P4-3 浜嬩欢锛歚chat.stream.delta`锛堣妭娴侊級/ `chat.status` / `chat.gate.request` / `chat.gate.resolved` / `chat.turn.done`銆?- [ ] P4-4 `chat.gateRespond` 鈫?`agent:toolApprovalRespond` 鍥炴墽闂幆銆?- [ ] P4-5 鑳屽帇锛氭瘡绾跨▼姣忓鎴风鐙珛闄愰€熴€?- [ ] P4-6 涓昏繘绋?Jest 娴嬭瘯锛堣闃呴殧绂?/ 鏂嚎娓呯悊 / 闂ㄥ洖鎵ф帹杩涳級銆?
### 楠屾敹
- [ ] P4-7 闂ㄤ簨浠跺彲鎺ㄥ彲杈撅紱澶栭儴鍥炴墽鍚庝細璇濈户缁嚦缁堢粨锛屾棤姘镐箙鎸傝捣銆?
## Phase 5锛氱紪鐮?CLI 娉ㄥ叆閾捐矾锛坔ermes + openclaw锛屽畨瑁呮劅鐭ワ級

- [ ] P5-1 `buildPlatformMcpForCli` 鏂板 hermes / openclaw 鏂硅█鎶曞奖锛屽苟鎸?`shareWithOpenclaw` 杩囨护銆?- [ ] P5-2 `configBuilders/hermes.ts` 鎵╁睍 `config.yaml` 澧炲姞 MCP / 缃戝叧鎺ュ叆娈碉紙淇濈暀鏃㈡湁 model 娈典笌鐢ㄦ埛鍐呭锛夈€?- [ ] P5-3 `buildConfigFiles` 鏂板 openclaw 鍒嗘敮锛堝啓鍏ュ叾 MCP 閰嶇疆锛夈€?- [ ] P5-4 鍐呯疆 seed锛歚yuna-ide-agent` 浣滀负 `isBuiltin` + `shareWithOpenclaw=1` 鏉＄洰鍐欏叆 `McpServerStore`銆?- [ ] P5-5 瀹夎鎰熺煡锛氭帰娴?hermes / openclaw 鏄惁瀹夎锛涙湭瀹夎 鈫?寰呮敞鍏ラ槦鍒?+ 鍙鍒剁墖娈点€?- [ ] P5-6 `configWriter` 鍘熷瓙鍐欏叆鏍￠獙锛堜繚鐣欑敤鎴疯嚜瀹氫箟娈佃惤锛夈€?- [ ] P5-7 涓昏繘绋?Jest 娴嬭瘯锛堟柟瑷€鎶曞奖 / 杩囨护 / 瀹夎鎺㈡祴 / 鍘熷瓙鍐欏叆锛夈€?
### 楠屾敹
- [ ] P5-8 宸插畨瑁呮椂閰嶇疆姝ｇ‘娉ㄥ叆锛涙湭瀹夎鏃朵笉鎶ラ敊涓旀彁渚涘彲澶嶅埗鐗囨銆?
## Phase 6锛歋kill 灏佽 + 榛樿鏅鸿兘浣撹缃?
- [ ] P6-1 浜у嚭 `SKILL.md`锛堢鍙ｅ彂鐜?`ready.json` / 閴存潈 / 鎺ュ彛娓呭崟 / 鎺ㄨ崘娴佺▼ / 闂ㄥ洖鎵?/ WS 闈炴潈濞佺邯寰?/ 閿欒鐮侊級銆?- [ ] P6-2 鍙岃惤鐐癸細`.yuna/skills/<slug>/`锛堟亽鍙敤锛夈€乣~/.openclaw/skills/<slug>/`锛坥penclaw 瀛樺湪鏃讹級銆?- [ ] P6-3 璁剧疆 `agent` 鍩熸柊澧?`defaultComposerMode`锛堝啓鍏ユ牎楠岀敤 `parseIdeComposerMode`锛夈€?- [ ] P6-4 `chat:send` 缂虹渷瑙ｆ瀽锛歚payload.mode` 鈫?`agent.defaultComposerMode` 鈫?`agent`銆?- [ ] P6-5 IDE 璁剧疆-閫氱敤鏂板銆屽閮ㄧ綉鍏炽€嶅紑鍏筹紙榛樿鍏抽棴锛夈€?
### 楠屾敹
- [ ] P6-6 openclaw 鍙緷鏂囨。瀹屾垚绔埌绔皟鐢紱缂虹渷 mode 鐢熸晥涓斿彲閰嶇疆銆?
## Phase 7锛氭墦纾ㄤ笌杈圭晫

- [ ] P7-1 杞閫€閬?+ WS 鐘舵€佷簨浠惰緟鍔╋紙閬垮厤杞椋庢毚锛夈€?- [ ] P7-2 浠ょ墝 / Key 娉勬紡闃叉姢锛堜笉纭紪鐮侊紝鏀寔 revoke锛夈€?- [ ] P7-3 澶氬睆 / 缃《 / 宕╂簝鎭㈠鐨勭獥鍙ｅ仴澹€с€?- [ ] P7-4 鎵撳寘楠岃瘉锛坰him 鍒嗗彂 / asarUnpack / 鏉冮檺锛夈€?- [ ] P7-5 鍏ㄩ噺 typecheck / lint / 娴嬭瘯銆?
```
