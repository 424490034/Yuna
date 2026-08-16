---
archived-with: 2026-08-15-fix-gemini-gateway-route
pulse_change: fix-gemini-gateway-route
role: technical-design
canonical_spec: openspec
---

# Design: fix-gemini-gateway-route

## 鏋舵瀯鍐崇瓥

**鍐崇瓥 1锛氱Щ妞嶈矾鐢辫€岄潪浠ｇ悊杞彂銆?* 灏?/v1beta gemini 璺敱浠ョ嫭绔嬭矾鐢辨ā鍧楁柟寮忓姞鍏ョ幇鏈?Elysia 搴旂敤锛屽鐢ㄥ凡灏辩华鐨?GeminiMessageConverter/GeminiSseFormatter/AiSdkToGeminiSse 閫傞厤灞傘€備笉閲囩敤"缃戝叧鏀跺埌 /v1beta 鍚庡唴閮ㄨ浆鍙?/v1/chat"鏂规鈥斺€旇浆鍙戜細涓㈠け gemini 鏂硅█璇箟锛坱hought signatures銆乻afety settings 绛夛級銆?
**鍐崇瓥 2锛氬摠鍏靛悗缂€鏀?shared 灞傘€?* 鍝ㄥ叺鍑芥暟锛堣拷鍔?鍓ョ淇濈暀鍚庣紑锛夊悓鏃惰涓昏繘绋?runtime.ts锛堝啓閰嶇疆鏃跺墺绂绘牎楠岋級涓庣綉鍏?proxyStream锛堣矾鐢辫В鏋愭椂鍓ョ锛変娇鐢紝鏀?`src/shared/utils/apiGateway.ts` 閬垮厤涓昏繘绋嬪唴閮ㄥ惊鐜緷璧栥€?
**鍐崇瓥 3锛氳仛鍚堝晢鐧藉悕鍗曟寜 yuan vendorId 浣撶郴鏄犲皠銆?* 涓嶇収鎼閮ㄩ」鐩殑 vendor 闆嗗悎锛屾寜 yuan ProviderAccount 鐨?vendorId 璇箟閫愪竴纭鍚庢槧灏勶紙鍝簺 vendorId 瀹為檯鎻愪緵 gemini 绔偣锛夈€?
## 鏁版嵁娴?
```
Gemini CLI (缃戝叧妯″紡)
  鈫?GET/POST http://127.0.0.1:23333/v1beta/models/*:generateContent
  鈫?gateway/routes/gemini.ts锛堟柊澧烇級
      - bearer 閴存潈锛堝鐢ㄧ幇鏈?auth 涓棿浠讹級
      - 瑙ｆ瀽 gemini 鏂硅█璇锋眰浣?      - 妯″瀷鍦板潃 "providerId:model[:sentinel]" 鈫?resolveGatewayModelAddress
  鈫?GeminiMessageConverter 鈫?SystemAiAgent.streamChat
  鈫?AiSdkToGeminiSse 鈫?GeminiSseFormatter 鈫?gemini 鏂硅█ SSE 鍝嶅簲

鍐欓厤缃摼锛堣ˉ鍝ㄥ叺锛夛細
  writeConfig/launch gemini 鍒嗘敮
  鈫?applyGatewayOverride: model = "providerId:model" + flash 鍝ㄥ叺鍚庣紑
  鈫?鍐欏叆 ~/.gemini/.env锛圙OOGLE_GEMINI_BASE_URL + GOOGLE_GENAI_API_VERSION=v1beta锛?```

## 鏂规閫夊瀷瀵规瘮

| 鏂规 | 璇存槑 | 寮冪敤鍘熷洜 |
|------|------|---------|
| A. 绉绘 /v1beta 璺敱锛堥€夊畾锛?| 鐙珛璺敱妯″潡 + 鐜版湁 adapters | 鈥?|
| B. 绂佺敤 GEMINI_CLI 缃戝叧妯″紡 | 浠?GATEWAY_CAPABLE_CLI_TOOLS 绉婚櫎 | Gemini 缃戝叧鑳藉姏姘镐箙涓嶅彲鐢紝涓庡悓姝ョ洰鏍囧啿绐?|
| C. /v1beta 鍐呴儴杞彂 /v1/chat | 缃戝叧鍐呭仛鏂硅█杞崲杞彂 | 璇箟涓㈠け锛屼笖杞崲閫昏緫涓?adapters 閲嶅 |

## 鍏抽敭鏀归€犵偣

1. **routes/gemini.ts**锛氬鐞?`models/*:generateContent`銆乣models/*:streamGenerateContent`銆乣models` 鍒楄〃涓夌被绔偣锛涜矾寰勫弬鏁版寜 gemini 瀹樻柟椋庢牸瑙ｆ瀽锛涢壌鏉冨鐢?ensureGatewayApiKey
2. **鍝ㄥ叺鍑芥暟**锛歚appendGatewayModelSentinel(model, reason)` / `stripGatewayModelSentinel(model)` / `isReservedGeminiGatewayModelId(model)`锛沠lash 绯绘ā鍨嬪悕鍔犲摠鍏甸槻 resolveModel 閲嶅啓
3. **runtime.ts applyGatewayOverride**锛氭嫾 `providerId:model` 鍚庡垽鏂槸鍚?flash 绯伙紝鏄垯杩藉姞鍝ㄥ叺
4. **launch.ts gemini 鍒嗘敮**锛歟nv 缁勮瀵归綈鍐欓厤缃晶鐨勫摠鍏甸€昏緫锛堜袱渚т竴鑷达紝閬垮厤閰嶇疆鍐欏摠鍏佃€屽惎鍔ㄤ笉鍐欑殑婕傜Щ锛?5. **cliTools.ts gemini 鐧藉悕鍗?*锛歚apiProtocol==='google-gemini' || vendorId==='google' || vendorId 鈭?鑱氬悎鍟嗛泦鍚坄

## 娴嬭瘯绛栫暐

- 鍗曟祴锛氬摠鍏靛嚱鏁帮紙杩藉姞/鍓ョ/鍒ゅ畾杈圭晫锛氭櫘閫氭ā鍨嬨€乫lash 绯汇€佸凡甯﹀摠鍏碉級銆佺櫧鍚嶅崟杩囨护锛坓oogle 鍗忚鏀捐銆佽仛鍚堝晢鏀捐銆佸叾浠栨嫆锛夈€乬emini 璺敱 handler锛堥壌鏉冨け璐?401銆佹ā鍨嬭В鏋愩€乻tream 涓庨潪 stream锛?- 鍥炲綊锛歡ateway 鍏ㄩ儴鏃㈡湁娴嬭瘯 + codeCli 186 鐢ㄤ緥
- 鍐掔儫锛氱湡瀹炲惎鍔ㄧ綉鍏?鈫?curl `/v1beta/models`锛堝甫 key锛夆啋 200
