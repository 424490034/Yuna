---
archived-with: 2026-08-24-unified-binary-manager
pulse_change: unified-binary-manager
role: technical-design
canonical_spec: openspec
---

## Context

鏈」鐩紪鐮?CLI 宸ュ叿鐢熷懡鍛ㄦ湡鐩墠鐢?`src/main/utils/aiRuntime/codeCli/packageManager.ts` 鐩存帴璋冪敤 mise 绠＄悊锛坄mise use -g npm:<pkg>@<ver>`锛夛紝per-tool 鐘舵€侊紙providers/current/version/installStatus锛夋寔涔呭寲鍦?`CodeCliStore`锛圫QLite 鍗曡 JSON锛夛紝娓叉煋灞傚湪 TraceSettings/CodeCli 闈㈡澘銆傚鐓?cherry-studio 鐨?`BinaryManager.ts`锛屾湰椤圭洰缂哄皯锛氱増鏈劅鐭ワ紙semver 姣斿锛夈€佽嚜瀹氫箟宸ュ叿銆乫ail-closed 鍗歌浇銆佽繍琛屾椂渚濊禆鎵弿 鍥涢」鑳藉姏銆?
绾︽潫涓庣幇鐘朵簨瀹烇細

- 鐜版湁 `src/main/utils/binary/` 鍙仛 bundled 浜岃繘鍒惰В鍖咃紙`initBinaryManager` 瑙?rg/mise锛変笌 env 璺緞宸ュ叿锛屼笌宸ュ叿鐢熷懡鍛ㄦ湡绠＄悊姝ｄ氦
- 鏈」鐩€岄€氱敤 Preference銆嶅疄闄呮槸 `AIControlModel`锛圫QLite锛夛紝宸叉爣娉?**`@deprecated`**锛屼笖 `init()` 鍦ㄦ棤 apiKey 鏃跺啓榛樿鍊硷紝涓嶉€傚悎鎵胯浇鏂扮姸鎬?- 椤圭洰鍋忓ソ瀛樺偍鎯緥涓哄悇瀛愮郴缁熺嫭绔?Settings Store锛堝 OpenClawSettings 鐨?query/edit/reset锛?- 鍚庣 main 閫昏緫灞傚己鍒?TDD锛坖est锛夛紝nodeServer 鎺ュ彛榛樿 POST

## Goals / Non-Goals

**Goals:**

- 鎻愪緵缁熶竴 BinaryManager锛岄鏈熸帴绠＄紪鐮?CLI锛? 鍥哄畾 preset + 鑷畾涔夊伐鍏凤級鐨勫畨瑁?鍗囩骇/鍗歌浇/宸茶鐗堟湰/鏈€鏂扮増鏈?- 鐗堟湰鎰熺煡锛氬畨瑁?鍗囩骇鎸?requested 鐗堟湰 semver 绮剧‘姣斿涓庨獙璇侊紝搴旂敤浜嬪疄锛坅pplied/absent/broken/conflict/unknown锛変綔涓哄敮涓€鍐崇瓥渚濇嵁
- 鑷畾涔夊伐鍏凤細`{ name, tool, requestedVersion? }` 鎸佷箙鍖栧苟绾冲叆缁熶竴鐢熷懡鍛ㄦ湡
- fail-closed 鍗歌浇锛歶nknown/conflict 鎷掔粷锛屽嵏杞藉悗澶嶉獙 absent
- 杩愯鏃朵緷璧栨壂鎻忥細RUNTIME_DEPS + `mise ls --installed --json` 闃绘柇鏈変緷璧栫殑鍗歌浇
- 瀛樺偍杩佺Щ锛欳odeCliStore 鈫?BinaryPreferenceStore锛堝箓绛夛級锛屾覆鏌撳眰灞曠ず搴旂敤浜嬪疄涓庤嚜瀹氫箟宸ュ叿 UI

**Non-Goals:**

- 涓嶅仛澶氱増鏈苟瀛?鍒囨崲锛堜繚鎸佸崟 active 鐗堟湰妯″瀷锛?- 涓嶈縼绉?openclaw/mcp 绛夊叾浠栦簩杩涘埗娑堣垂鏂瑰埌缁熶竴 BinaryManager锛堝悗缁樁娈碉級
- 涓嶆敼鍙樼幇鏈?bundled 瑙ｅ寘鍣紙`initBinaryManager`锛夎涓?- 鑷畾涔夊伐鍏蜂笉鎺ュ叆 provider/gateway/config 娓叉煋閾捐矾锛坧rovider-less 閫氱敤鍚姩锛?- 涓嶈Е纰板簾寮冪殑 AIControlModel

## Decisions

### D1锛欱inaryManager 钀戒綅鐜版湁 `src/main/utils/binary/`
鏂板缓 `src/main/utils/binary/BinaryManager.ts`锛堝伐鍏风敓鍛藉懆鏈熸牳蹇冿級涓?`binaryFacts.ts` / `binarySemver.ts` / `binaryDeps.ts`銆傜幇鏈?`src/main/utils/binary/BinaryManager.ts` 鏄?bundled 瑙ｅ寘鍣紙瀵煎嚭 `initBinaryManager`锛夛紝涓庣粺涓€绠＄悊鍣ㄥ悓鍚嶅啿绐侊紝**灏嗚В鍖呭櫒閲嶅懡鍚嶄负 `binaryUnpacker.ts`**锛圱ask 1.5锛屾洿鏂?main.ts / binary/index.ts / 娴嬭瘯寮曠敤锛岃涓洪浂鍙樺寲锛夛紝鎶?`BinaryManager.ts` 鍚嶈缁欑粺涓€鐢熷懡鍛ㄦ湡绠＄悊鍣ㄣ€?
- **澶囬€?*锛氭柊寤?`aiRuntime/binary/` 鐙珛鐩綍 鈥斺€?浼氳浜岃繘鍒惰兘鍔涘垎鏁ｄ袱澶勶紝琚惁鍐?- **澶囬€?*锛氭敼閫犵幇鏈?`BinaryManager.ts` 绫?鈥斺€?浼氭薄鏌撹В鍖呭櫒鑱岃矗锛岃鍚﹀喅
- **澶囬€?*锛氬悓鐩綍骞跺瓨涓嶆敼鍚?鈥斺€?涓や釜 `BinaryManager.ts` 鍚屽悕璇箟娣锋穯锛岀敤鎴峰凡鍚﹀喅锛?026-08-20 閫夋嫨銆岃В鍖呭櫒鏀瑰悕銆嶏級

### D2锛氬瓨鍌ㄧ敤鏂板缓 BinaryPreferenceStore锛屼笉鐢ㄥ簾寮?AIControlModel
浠?OpenClawSettings 妯″紡鏂板缓 `src/main/utils/nodeServer/store/ai/binaryPreference.ts`锛圠istModel + `query`/`edit(patch)`/`reset` + 鍐欓槦鍒椾覆琛屽寲锛夛紝鍛藉悕绌洪棿 `binary.customTools` / `binary.toolStates`锛涜矾鐢?`/binary/preference/{query,edit,reset}` 娉ㄥ唽杩?`NodeIPCServerUrl` 涓?`router/index.ts`銆?
- **澶囬€?*锛氬啓鍏ュ簾寮?AIControlModel 鈥斺€?init 瑕嗙洊椋庨櫓 + 寤哄湪搴熷純鏈哄埗涓婏紝琚惁鍐?- **澶囬€?*锛氭部鐢?CodeCliStore 鈥斺€?鐢ㄦ埛宸插惁鍐筹紙瀛?codeCli 涓撳睘搴撴棤娉曟壙杞介€氱敤宸ュ叿瀹氫箟锛?
### D3锛氱増鏈ā鍨?= 鍗?active + 鐗堟湰鎰熺煡
姣忓伐鍏蜂竴涓?active 鐗堟湰锛坄mise use -g`锛夛紝涓嶅仛澶氱増鏈苟瀛樸€傜増鏈劅鐭ヤ綋鐜板湪锛氬畨瑁?鍗囩骇浠?requested 涓哄绾︼紝瀹夎鍚庣粡 `computeApplicationFact` 鍦?`mise ls --json` 涓寜 semver锛坄isSameVersion`锛夌簿纭尮閰?requested锛堥潪浠呰 active 鏉＄洰锛夛紝鍖归厤澶辫触鍒欏畨瑁呭垽瀹氬け璐ワ紙浜嬪疄 `broken`锛夛紱`getInstalledVersion(name)` 杩斿洖 active/鍞竴鐗堟湰渚涘睍绀恒€傚簲鐢ㄤ簨瀹?`computeApplicationFact` 浣滀负 install/remove 鍐崇瓥鍞竴渚濇嵁銆?
### D4锛氬畨瑁?鍗囩骇閰嶆柟
- 瀹夎锛歚requested = targetVersion ?? definition.requestedVersion ?? 'latest'` 鈫?`mise use -g <runtime> <tool>@<requested>` + `mise reshim` 鈫?semver 绮剧‘楠岃瘉
- 搴旂敤浜嬪疄鍒ゅ畾锛歚applied` 涓旀棤 target 鈫?no-op锛沗applied` 浣?target 鐗堟湰涓嶅悓 鈫?瀹氬悜瀹夎
- 鍗囩骇锛氫粎鏄惧紡 `targetVersion` 鏃舵墽琛?`mise prune <tool>` + `mise reshim` + 鍙繍琛屾€у楠岋紙瀵归綈 cherry锛氭櫘閫氬畨瑁呬笉娓呯悊鏃х増鏈級

### D5锛氬嵏杞?fail-closed + 渚濊禆鎵弿
`removeTool` 浠ュ疄鏃跺簲鐢ㄤ簨瀹炲喅绛栵細`unknown`/`conflict` 鈫?鎷掔粷骞惰繑鍥炲師鍥狅紱`absent` 鈫?鐩存帴鎴愬姛锛沗applied`/`broken` 鈫?`mise unuse -g` + `mise uninstall --all <tool>` + `mise reshim`锛岄殢鍚庡楠?absent銆傚嵏杞藉墠璋冪敤 `binaryDeps.installedRuntimeDependents`锛氫互 `RUNTIME_DEPS`锛坣pm鈫抧ode锛夋壂鎻?`mise ls --installed --json`锛屾湁渚濊禆鑰呰繑鍥?`dependency_blocked` + 渚濊禆娓呭崟闃绘柇銆?
### D6锛氳嚜瀹氫箟宸ュ叿 provider-less + 閫氱敤鍚姩
鑷畾涔夊伐鍏?`{ name, tool, requestedVersion? }` 瀛?`binary.customTools`锛屼笌鍥哄畾 preset 缁熶竴璧?BinaryManager 鐢熷懡鍛ㄦ湡銆俷ame 闇€鍞竴涓斾笉涓?preset id 鍐茬獊锛泃ool recipe 鐧藉悕鍗曪紙`npm:` 鍓嶇紑鎴?registry 鍙墽琛屽悕锛夛紱requestedVersion 闇€鍚堟硶 semver銆傚惎鍔ㄤ负 provider-less锛歎I 澶嶇敤鐜版湁缁堢閫夋嫨 + `getBinaryExecutionEnv`锛岀洿鎺?spawn executable锛?*涓嶆帴鍏?* provider/gateway/config 娓叉煋銆?
### D7锛歝odeCli 鍚庣钖勫鎵樿竟鐣?`handlers.ts` 鐨?`install/remove/upgrade/checkVersion/getLatestVersion` 鏀逛负钖勫鎵?`BinaryManager`锛沺rovider 鍚敤/鍒囨崲銆乬ateway銆乧onfig 鏂囦欢娓叉煋銆乴aunch銆丏SH 绛変笓灞為€昏緫**淇濈暀鍦?codeCli**銆俙packageManager.ts` 鐨?mise 鎵ц閫昏緫杩佸叆 BinaryManager 鍚庢敹鏁涘垹闄わ紙杩佺Щ鍓嶆帓鏌ュ鍑哄紩鐢級銆俙CodeCliStore` 闄嶇骇涓轰竴娆℃€у吋瀹硅锛堣縼绉诲畬鎴愬悗鍐欒矾寰勫叏閮ㄨ蛋 BinaryPreferenceStore锛夈€?
## Risks / Trade-offs

- [瀛橀噺 CodeCliStore 鏁版嵁涓㈠け] 鈫?Phase1 骞傜瓑杩佺Щ + 鍙鍏煎鍥為€€ + 鎹熷潖绌洪厤缃厹搴曪紝涓嶉樆濉炶嚜鎰?- [鐜版湁 9 preset 琛屼负鍥炲綊] 鈫?Phase3 鍥炲綊楠屾敹淇濊涓轰笉鍙橈紱鍗囩骇 prune 绛栫暐锛堜粎鏄惧紡 target锛夊榻愮幇鐘?- [鑷畾涔夊伐鍏疯涔夌己澶憋紙鏃?preset 鐨?launch args/modelProtocol锛塢 鈫?鏄庣‘ provider-less + 閫氱敤鍚姩杈圭晫锛屼笉寮鸿鎺ュ叆 provider/gateway
- [BinaryManager 涓庤В鍖呭櫒鍚屽悕娣锋穯] 鈫?瑙ｅ寘鍣ㄦ敼鍚?`binaryUnpacker.ts`锛圱ask 1.5锛夛紝`BinaryManager.ts` 鍚嶈缁欑粺涓€绠＄悊鍣紱`binary/index.ts` 鏂板瀵煎嚭娉ㄩ噴
- [骞跺彂瀹夎/鍗歌浇绔炴€乚 鈫?BinaryManager 鎿嶄綔浜掓枼 + BinaryPreferenceStore 鍐欓槦鍒?- [mise 闅旂鑼冨洿澶辨帶] 鈫?鍏ㄩ儴鎵弿/娓呯悊闄愬畾 `~/.yuan-platform/bin/mise` 鍛藉悕绌洪棿
- [搴熷純 AIControlModel 璇敤椋庨櫓] 鈫?鏄庣‘ D2锛屼唬鐮佷笉瑙︾璇ュ瓨鍌?
## Migration Plan

1. **Phase 0**锛氶鍩熸ā鍨嬩笌浜嬪疄璁＄畻锛堢函鍑芥暟 + TDD锛夆€斺€?澶嶇敤鏃㈡湁 `binary.ts` 濂戠害锛堝洖閫€ codeCli.ts 閲嶅绫诲瀷锛夈€乣binarySemver`銆乣binaryFacts`
2. **Phase 1**锛欱inaryPreferenceStore + 骞傜瓑杩佺Щ + 璺敱娉ㄥ唽锛圱DD锛?3. **Phase 2**锛氱粺涓€ BinaryManager 鏍稿績锛圱DD锛夆€斺€?install/upgrade/remove/query/latest + 渚濊禆鎵弿 + fail-closed
4. **Phase 3**锛歝odeCli 鍚庣濮旀墭杩佺Щ锛堝洖褰掞級鈥斺€?handlers 钖勫鎵樸€乺untime 缂栨帓鏀圭敤浜嬪疄銆丆odeCliStore 鍏煎璇?5. **Phase 4**锛氭覆鏌撳眰 UI 鈥斺€?搴旂敤浜嬪疄灞曠ず + 鑷畾涔夊伐鍏风鐞?+ 閫氱敤鍚姩

**鍥炴粴绛栫暐**锛歅hase 1 杩佺Щ涓?鍐欐柊璇绘棫"鍙屽悜鍏煎锛圕odeCliStore 淇濈暀鍙锛夛紱浠讳竴闃舵鍙洖閫€鑷充笂涓€闃舵锛屼笉鏀瑰姩鐜版湁 9 preset 琛屼负銆?
## Open Questions

- 鏃犻仐鐣欓樆濉為」銆傝嚜瀹氫箟宸ュ叿鍚姩浜や簰缁嗚妭锛堢粓绔€夋嫨 UI 澶嶇敤鏂瑰紡锛夊湪 Phase 4 瀹炵幇鏃剁粏鍖栵紝涓嶆敼鍙樻湰璁捐鍐崇瓥銆?