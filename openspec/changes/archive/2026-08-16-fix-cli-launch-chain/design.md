---
archived-with: 2026-08-16-fix-cli-launch-chain
pulse_change: fix-cli-launch-chain
role: technical-design
canonical_spec: openspec
---

# Design: fix-cli-launch-chain

## 鏋舵瀯鍐崇瓥

**鍐崇瓥 1锛氭噿瀹夎鎺㈡祴澶嶇敤 getInstalledVersion锛屼笉鏂板鎺㈡祴鍑芥暟銆?* launch 鍓嶆墽琛?`<bin>/<exe> --version`锛岃繑鍥?null 瑙嗕负鏈銆傚畨瑁呰蛋鏃㈡湁 `runPackageInstall(preset, 'installing')` 鐘舵€佹満锛堜簰鏂ラ攣 鈫?installing 鈫?installPackage(npm) 鈫?鐗堟湰鍥炶 鈫?installed锛夛紝澶辫触鏃惰繑鍥炵敤鎴峰彲璇婚敊璇€岄潪鎷夎捣銆俿tore 鐘舵€佷笌鎺㈡祴缁撴灉鍐茬獊鏃朵互鎺㈡祴涓哄噯锛堢鐩樻槸浜嬪疄婧愶級锛涙帰娴嬭繃绋嬫姏寮傚父浣?store 涓?installed 鏃朵笉闃诲锛岀洿鎺ユ媺璧枫€?
**鍐崇瓥 2锛氳繛鎺ュ璐﹀仛鎴愮函鍑芥暟 + 璺敱钖勫３銆?* `connectionAudit.ts` 鏍稿績鏄?`extractConnectionFromFiles(toolId, files)` + `buildConnectionComparison(expected, onDisk)` 绾嚱鏁帮紙鍙崟娴嬶級锛岃鐩樺鐢?`readAllConfigFiles`锛宔xpected 鎺ㄥ澶嶇敤 `CodeCliStore.getConfigs` + `resolveProviderConfig`锛岃矾鐢卞彧鍋氱粍瑁呫€傛瘡 CLI 鐨勭鐩?baseUrl/model 鎻愬彇瑙勫垯涓庡啓閰嶇疆渚?builder 涓€涓€瀵瑰簲銆?
**鍐崇瓥 3锛歝laudeLogin 鎺㈡祴鍙涓嶅彇鍊笺€?* macOS Keychain 鐢?`security find-generic-password` 鍙帰娴嬪瓨鍦ㄦ€э紙閫€鍑虹爜 0 = 宸茬櫥褰曪紝涓嶅甫 -w 閬垮厤璇诲彇绉樺瘑涓庤Е鍙?ACL锛夛紝win/linux 鏌?`process.env.CLAUDE_CONFIG_DIR || ~/.claude` 涓?`.credentials.json` 瀛樺湪鎬э紙涓庣粓绔惎鍔?CLI 鐨勫疄闄呰鍙栬矾寰勫榻愶紝涓嶅彈搴旂敤鍐?settingsBuilder 娉ㄥ叆鐨勯殧绂?CLAUDE_CONFIG_DIR 褰卞搷锛夈€備笉璇诲彇鍐呭銆佷笉瑙ｆ瀽 token銆?
**鍐崇瓥 4锛氭ā鍨嬬骇杩囨护鏍搁獙璁板綍锛屼笉鏀逛唬鐮併€?* ModelCatalogItem 鏃犲崗璁?绔偣瀛楁锛堜粎 id/name/provider/contextWindow/type/supportsReasoning锛夛紝绮剧‘杩囨护鏃犳暟鎹簮锛涚幇鏈夎处鎴风骇杩囨护 + NON_CHAT_MODEL_TYPES 鎺掗櫎宸叉槸鍚堢悊瀹炵幇锛圷AGNI锛屼笉鏀瑰悗绔?API锛夈€?
**鍐崇瓥 5锛氳交閲?UI 涓嶅惎鐢?UI 璁捐妯″紡銆?* 璀︾ず鏉?鐧诲綍寰芥爣鍧囦负 antd Alert/Tag 鐜版垚缁勪欢鍖呰锛岄伒寰〉闈㈢幇鏈夐鏍硷紝鏃犳柊瑙嗚璁捐鍐崇瓥銆?
## 鏁版嵁娴?
```
鎳掑畨瑁咃細launchToolHandler
  鈫?ensureToolInstalled(preset)
    鈫?getInstalledVersion(preset)
      鈫?鐗堟湰瀛樺湪 鈫?缁х画 launch
      鈫?null 鈫?runPackageInstall(preset, 'installing') 鈫?鎴愬姛 鈫?launch / 澶辫触 鈫?{success:false, message}
      鈫?鎺㈡祴寮傚父 + store installed 鈫?鐩存帴 launch锛堜笉闃诲锛?
杩炴帴瀵硅处锛欳odeCliContentPanel 鎸傝浇/宸ュ叿鍒囨崲/provider 鍒囨崲
  鈫?useCliConnectionAudit(toolId)
  鈫?CodeCliGetConnection 璺敱
  鈫?readAllConfigFiles(getCliConfigTargets(toolId))
  鈫?extractConnectionFromFiles(toolId, files) 绾嚱鏁?  鈫?expected 鎺ㄥ锛歴tore current + resolveProviderConfig锛堢綉鍏冲悎鎴?providerId:model[@yuan]锛?  鈫?buildConnectionComparison(expected, onDisk)锛堝墺绂?@yuan 鍝ㄥ叺鍚庢瘮瀵癸級
  鈫?{ matches, current, onDisk } 鈫?matches=false 鈫?ContentPanel 椤堕儴 warning Alert

Claude 鐧诲綍锛欳odeCliContentPanel锛坈laude-code 宸ュ叿鏃讹級
  鈫?useCheckClaudeLogin()
  鈫?CodeCliCheckClaudeLogin 璺敱
  鈫?claudeLogin.ts 鎺㈡祴锛坢ac Keychain 閫€鍑虹爜 / win+linux .credentials.json 瀛樺湪鎬э級
  鈫?{ loggedIn } 鈫?own-login 铏氭嫙鏉＄洰琛屽唴 Tag锛堝凡鐧诲綍缁?鏈櫥褰曠伆锛?```

## 姣?CLI 纾佺洏鎻愬彇瑙勫垯锛堜笌 builder 鍐欑洏涓€涓€瀵瑰簲锛?
| CLI | baseUrl | model |
|-----|---------|-------|
| claude | settings.json 鈫?env.ANTHROPIC_BASE_URL | env.ANTHROPIC_MODEL |
| gemini | .env 鈫?GOOGLE_GEMINI_BASE_URL | settings.json 鈫?model.name |
| codex | config.toml 鈫?model_providers[cherry-*].base_url | 椤跺眰 model |
| qwen | settings.json 鈫?modelProviders.openai[].baseUrl | model.name |
| kimi | config.toml 鈫?providers[cherry-*].base_url | models[cherry-*].model |
| pi | models.json 鈫?providers[cherry-*].baseUrl | settings.json 鈫?defaultModel |
| opencode | opencode.json 鈫?provider[cherry-*].options.baseURL | 椤跺眰 model锛坘ey/model锛?|

娉細`cherry-*` 鍓嶇紑涓?CHERRY_PROVIDER_PREFIX 鍙楃 provider key锛沷pencode 鐨?model 涓?`key/model` 鏍煎紡闇€鎷嗗垎銆?
## 缃戝叧鍦板潃姣斿瑙勫垯

- expected锛堢綉鍏虫ā寮忥級锛歚providerId:model` 鎴?gemini 鍗忚 `providerId:model@yuan`
- onDisk 鍗冲啓鐩樺€硷紱姣斿缁熶竴鍏?`stripGeminiGatewayModelSuffix` 鍓ョ鍝ㄥ叺鍐嶆瘮杈?- 闈炵綉鍏虫ā寮忥細expected model 涓鸿８妯″瀷鍚嶏紙store modelId 鍓?provider 鍓嶇紑鍚庯級

## 鏂规閫夊瀷瀵规瘮

| 鏂规 | 璇存槑 | 寮冪敤鍘熷洜 |
|------|------|---------|
| A. 涓昏繘绋嬫噿瀹夎锛堥€夊畾锛?| launch handler 鍓嶇疆鎺㈡祴+瀹夎 | 鈥?|
| B. 鍓嶇鍏堣皟 install 鍐嶈皟 launch | 娓叉煋灞傜紪鎺?| 绔炴€侊細瀹夎鏈熼棿鐢ㄦ埛鍒囪蛋锛涢敊璇鐞嗗垎鏁?|
| C. 鍙彁绀轰笉鑷姩瑁?| launch 杩斿洖"鏈畨瑁?閿欒 | 娌绘爣涓嶆不鏈紝浣撻獙浠嶆柇瑁?|

瀵硅处浣嶇疆瀵规瘮锛氫富杩涚▼璇荤洏瀵硅处锛堥€夊畾锛岃鐪熷疄纾佺洏姣斿锛?vs 鍓嶇 raw 鍥炴樉浜哄伐姣斿锛堝純鐢紝鏃犺嚜鍔ㄦ瘮瀵规槗蹇界暐锛夈€?
## 鍏抽敭鏀归€犵偣

1. **launch.ts**锛氭柊澧?`ensureToolInstalled(preset)`锛堟帰娴?鈫?鏈鍒?runPackageInstall 鈫?杩斿洖 `{ok, message?}`锛夛紝launch 涓绘祦绋嬪墠缃皟鐢?2. **connectionAudit.ts**锛堟柊澧烇紝`server/ai/codeCli/`锛夛細`extractConnectionFromFiles` + `buildConnectionComparison` 绾嚱鏁板鍑轰緵鍗曟祴
3. **claudeLogin.ts**锛堟柊澧烇紝`aiRuntime/codeCli/`锛夛細`checkClaudeLogin()` 骞冲彴鍒嗘祦
4. **璺敱**锛歚CodeCliGetConnection`銆乣CodeCliCheckClaudeLogin` 涓ゆ灇涓?+ handler 娉ㄥ唽 + router 鎸傝浇
5. **娓叉煋灞?*锛歚useCliConnectionAudit` / `useCheckClaudeLogin` hooks锛汣odeCliContentPanel 椤堕儴璀︾ず鏉★紱own-login 琛屽唴 Tag

## 娴嬭瘯绛栫暐

- 鍗曟祴锛歝onnectionAudit锛堟瘡 CLI 鎻愬彇瑙勫垯 + 缃戝叧鍦板潃鍝ㄥ叺姣斿 + 缂烘枃浠?瑙ｆ瀽澶辫触瀹归敊锛夈€乧laudeLogin锛坢ock fs/child_process 涓夊钩鍙板垎鏀級銆乴aunch 鎳掑畨瑁呬笁鍒嗘敮
- 鍥炲綊锛歝odeCli handler 鍏ㄩ儴鏃㈡湁鐢ㄤ緥 + W1 鍝ㄥ叺琛屼负涓嶅彉
- 鍐掔儫锛氱湡瀹炵幆澧?own-login Tag + 鎵嬫敼 settings.json 鍚庤绀烘潯鍑虹幇
