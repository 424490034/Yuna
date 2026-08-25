---
archived-with: 2026-08-25-sync-clawx-v054
pulse_change: sync-clawx-v054
role: technical-design
canonical_spec: openspec
---

# Sync ClawX v0.5.4 鈥?Design

## 鍚屾绛栫暐

娌跨敤 v053 楠岃瘉杩囩殑 **璇箟绉绘 + 淇濈暀鏈湴瀹氬埗** 绛栫暐锛坴054 鍙樻洿閲忚繙灏忎簬 v053锛屾棤鍓嶇鏋舵瀯閲嶆瀯锛夛細

- **鍚庣/鍏变韩灞?*锛氫互 v0.5.4 鏈€缁堢増鏈负鍩哄噯锛屽 diff 娑夊強鏂囦欢鍋氳涔夌骇绉绘锛泍uan 宸叉湁鐨勪腑鏂囨敞閲娿€乶odeServer 閫傞厤銆佹湰鍦板畾鍒剁粨鏋勪繚鐣欙紝浠呭悎骞?v0.5.4 璇箟鏀瑰姩銆?- **鍓嶇**锛氫粎 4 涓枃浠跺皬鏀瑰姩锛圕hannelConfigModal / Channels 椤甸潰 / ChatInput / WebBrowserHost锛夛紝璺熼殢涓婃父璇箟锛岄€傞厤 yuan 缁勪欢瑙勮寖锛坅ntd/styled-components锛夈€?- **琛ヤ竵鏂囦欢**锛歚patches/openclaw@2026.7.1-2.patch` 鐩存帴鎷疯礉鑷?yuan `patches/`锛宍package.json` 涓?openclaw 渚濊禆鐗堟湰鍙峰悓姝ユ洿鏂般€?
## 鏂囦欢鏄犲皠锛?7 涓簮鐮佹枃浠讹級

### 鍚庣锛坋lectron/ 鈫?src/main/utils/openclaw/锛?
| ClawX v0.5.4 璺緞 | yuan 璺緞 | 鎿嶄綔 | 涓婚 |
|---|---|---|---|
| electron/gateway/manager.ts | gateway/manager.ts | 璇箟鍚堝苟 | 蹇冭烦閲嶅惎闃堝€?10鈫?銆乴iveness 鎭㈠鍔犲浐锛?1231 #1237 #1238锛?|
| electron/gateway/startup-orchestrator.ts | gateway/startup-orchestrator.ts | 璇箟鍚堝苟 | 蹇冭烦鎭㈠绛栫暐鑱斿姩 |
| electron/gateway/config-delivery.ts | gateway/config-delivery.ts | 璇箟鍚堝苟 | CAS 鍐欏叆灞傝皟鏁达紙22 琛屾柊澧烇級 |
| electron/gateway/config-sync.ts | gateway/config-sync.ts | 璇箟鍚堝苟 | CAS 鍐欏叆灞傝仈鍔紙18 琛岋級 |
| electron/services/acp-chat-service.ts | services/acp/acp-chat-service.ts | 璇箟鍚堝苟 | gateway 閲嶅惎鍚庝繚鐣?ACP lineage锛?1240锛?|
| electron/services/channels-api.ts | nodeServer channels 璺敱锛坰erver/openclaw/channels/*锛?| 璇箟绉绘 | 娓犻亾杩為€氭€т慨澶嶃€佸欢杩熶紭鍖栵紙#1239 #1242锛?|
| electron/utils/channel-config.ts | utils/channel-config.ts | 璇箟鍚堝苟 | plugin mirror 閲嶆瀯锛?92 琛岋紝鏈€澶у崟鏂囦欢锛?|
| electron/utils/plugin-install.ts | utils/plugin-install.ts | 璇箟鍚堝苟 | Windows peer links 淇銆侀伩鍏嶉噸澶嶉噸鍚?Gateway锛?1232锛?|
| electron/utils/openclaw-auth.ts | utils/openclaw-auth.ts | 璇箟鍚堝苟 | Gateway token 鐩翠紶 ACP child锛?00 琛岋紝#1230 娈嬬暀锛?|
| electron/utils/openclaw-upgrade-snapshot.ts | utils/openclaw-upgrade-snapshot.ts | 璇箟鍚堝苟 | ACP 鎭㈠绐楀彛锛?5 琛屾柊澧烇級 |

### 鍏变韩灞傦紙shared/ 鈫?src/main/utils/openclaw/shared/锛?
| ClawX 璺緞 | yuan 璺緞 | 鎿嶄綔 |
|---|---|---|
| shared/host-api/contract.ts | shared/host-api/contract.ts | 璇箟鍚堝苟锛?2 琛岋級 |
| shared/types/channel.ts | shared/types/channel.ts锛堣嫢鏃犲垯瀵瑰簲绫诲瀷浣嶇疆锛?| 璇箟鍚堝苟锛?252 琛岋細绉婚櫎涓嶆敮鎸佹笭閬撶洰褰曟潯鐩?#1232锛?|

### 杩愯鏃朵笌琛ヤ竵

| ClawX 璺緞 | yuan 璺緞 | 鎿嶄綔 |
|---|---|---|
| package.json锛坥penclaw 鐗堟湰 + goal/control-plane 榛樿鍊硷級 | package.json | 鐗堟湰鍙?7.1鈫?.1-2銆侀粯璁ゅ€煎叧闂紙#1235 #1236锛?|
| patches/openclaw@2026.7.1-2.patch | patches/openclaw@2026.7.1-2.patch | 鏂板锛?95 琛岋紝鍚?restart-recovery patch锛?|

### 鍓嶇锛坰rc/ 鈫?src/renderer/src/features/openclaw/锛?
| ClawX 璺緞 | yuan 璺緞 | 鎿嶄綔 |
|---|---|---|
| src/components/channels/ChannelConfigModal.tsx | components/channels/ChannelConfigModal.tsx | 璇箟鍚堝苟锛? 琛岋級 |
| src/pages/Channels/index.tsx | pages/Channels/index.tsx | 璇箟鍚堝苟锛?1 琛岋細涓嶆敮鎸佹笭閬撶洰褰曟潯鐩Щ闄ゃ€佷繚瀛?鍒犻櫎寤惰繜浼樺寲锛?|
| src/pages/Chat/ChatInput.tsx | pages/Chat/ChatInput.tsx | 璇箟鍚堝苟锛? 琛岋級 |
| src/components/web-browser/WebBrowserHost.tsx | 璇勪及锛歽uan openclaw feature 鏃?web-browser 鐩綍 | build 闃舵纭鏄惁瀛樺湪锛屼笉瀛樺湪鍒欒瘎浼版槸鍚﹂渶瑕佺Щ妞嶆垨璁板綍璺宠繃 |
| shared/i18n/locales/*/channels.json锛?127脳4锛?| yuan 娓犻亾鏂囨瀵瑰簲浣嶇疆 | 闅?channel.ts 鐩綍鏉＄洰绉婚櫎鍚屾娓呯悊 yuan 鐩稿叧鏂囨/閫夐」 |

## 鍏抽敭鍐崇瓥鐐?
1. **蹇冭烦闃堝€煎洖閫€**锛歷053 鏇炬妸 HEARTBEAT 4鈫?0锛寁0.5.4 鍙堟敼鍥?4 娆℃仮澶嶇瓥鐣ワ紙`gateway-heartbeat-recovery-after-four-misses`锛夆€斺€斿悓姝ユ椂纭 gateway-health.ts / manager.ts 涓ゅ鑱斿姩涓€鑷淬€?2. **channel.ts 澶у箙鍒犲噺锛?252 琛岋級**锛氫笂娓哥Щ闄や簡澶ч噺涓嶆敮鎸佺殑娓犻亾绫诲瀷瀹氫箟锛寉uan 渚ч渶鍚屾鏀剁缉 channel-config/plugin-install/鍓嶇娓犻亾閫夐」锛岄伩鍏嶆畫鐣欐绫诲瀷銆?3. **WebBrowserHost**锛歞iff 浠?+8 琛岋紱yuan 鑻ユ棤璇ョ粍浠跺垯涓嶅紩鍏ワ紝璁板綍鍦ㄦ銆?
## 闈炵洰鏍囷紙鍚?proposal锛?
main 涓?v0.5.4 涔嬪悗 5 鎻愪氦銆乼ests/harness/CI/docs銆乿053 淇濈暀寰呭惎鐢ㄩ」锛坈hannel-status.ts / openclaw-sdk.ts / extensions/锛夆€斺€旀湰杞笉鍔ㄣ€?