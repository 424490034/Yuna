//! 微信（iLink 个人号 Bot API）：HTTP 长轮询收消息（ilink/bot/getupdates）。
//!
//! - 在 IDE 设置的机器人面板里扫码登录拿到 bot token（或者从已登录的 openclaw 配置里复制过来），填进 token 一栏。
//! - 只和配对过的那个人（扫码授权的用户）说话：添加后发 6 位配对码过去。
//! - 进：文字（含引用摘要）。语音、图片这些先不支持，回了提示。
//! - 出：纯文本（sendmessage 的 text_item）。确认卡片降级成文字 + 可回复的提示词。
//! - typing：sendtyping（要 typing_ticket，getconfig 里拿；拿不到就不发）。

use super::{Card, Chan, Platform, err_name, fmt, reply_hints};
use crate::i18n::Later;
use crate::py;
use async_trait::async_trait;
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::Duration;

const BASE: &str = "https://ilinkai.weixin.qq.com";
const VERSION: &str = "1.0.11";
/// iLink-App-Id：openclaw-weixin 插件注册的应用 id（package.json 的 ilink_appid）
const APP_ID: &str = "wx8758e0bcbf139cea";

fn client_version() -> u32 {
    // 0x00MMNNPP：major<<16 | minor<<8 | patch
    let p: Vec<u32> = VERSION.split('.').filter_map(|x| x.parse().ok()).collect();
    ((p.first().copied().unwrap_or(0) & 0xff) << 16) | ((p.get(1).copied().unwrap_or(0) & 0xff) << 8) | (p.get(2).copied().unwrap_or(0) & 0xff)
}

/// 每个请求都要带的公共头。X-WECHAT-UIN 是随机 uint32 的十进制转 base64（照官方客户端）
fn headers(token: &str) -> reqwest::header::HeaderMap {
    use reqwest::header::{HeaderMap, HeaderValue};
    let mut h = HeaderMap::new();
    h.insert("iLink-App-Id", HeaderValue::from_static(APP_ID));
    if let Ok(v) = HeaderValue::from_str(&client_version().to_string()) {
        h.insert("iLink-App-ClientVersion", v);
    }
    h.insert("AuthorizationType", HeaderValue::from_static("ilink_bot_token"));
    h.insert("X-WECHAT-UIN", HeaderValue::from_str(&crate::util::b64(rand::random::<u32>().to_string().as_bytes()))
        .unwrap_or(HeaderValue::from_static("MTIzNDU2Nzg5MA==")));
    if !token.is_empty()
        && let Ok(v) = HeaderValue::from_str(&format!("Bearer {token}"))
    {
        h.insert(reqwest::header::AUTHORIZATION, v);
    }
    h.insert(reqwest::header::CONTENT_TYPE, HeaderValue::from_static("application/json"));
    h
}

#[derive(Debug)]
enum WxErr {
    /// ret != 0 的业务错误
    Biz { ret: i64, msg: String },
    /// token 失效（401 / ret=-14 / errcode=session 过期）
    Auth,
    Http(&'static str),
}

impl std::fmt::Display for WxErr {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            WxErr::Biz { ret, msg } => write!(f, "ret={ret} {msg}"),
            WxErr::Auth => f.write_str("token 失效"),
            WxErr::Http(n) => f.write_str(n),
        }
    }
}

impl std::error::Error for WxErr {}

/// ilink 的应答包：ret=0 才算成功；会话过期（token 失效）走 Auth。
/// 两种形态都有：getupdates 用 errcode（HTTP 仍是 200），其余接口用 ret
fn unwrap_ret(d: &Value) -> Result<(), WxErr> {
    let ret = d["ret"].as_i64().unwrap_or(0);
    let errcode = d["errcode"].as_i64().unwrap_or(0);
    if ret == 0 && errcode == 0 {
        return Ok(());
    }
    let code = if ret != 0 { ret } else { errcode };
    if code == -14 {
        return Err(WxErr::Auth);
    }
    Err(WxErr::Biz { ret: code, msg: py::head(&d["errmsg"].as_str().unwrap_or(&d["msg"].as_str().unwrap_or("未知错误")), 160) })
}

async fn post(c: &reqwest::Client, token: &str, endpoint: &str, body: Value, timeout: u64) -> Result<Value, WxErr> {
    let url = format!("{BASE}/{endpoint}");
    let r = c
        .post(&url)
        .headers(headers(token))
        .json(&body)
        .timeout(Duration::from_secs(timeout))
        .send()
        .await
        .map_err(|e| WxErr::Http(err_name(&e)))?;
    let status = r.status().as_u16();
    let text = r.text().await.map_err(|e| WxErr::Http(err_name(&e)))?;
    if status == 401 || status == 403 {
        return Err(WxErr::Auth);
    }
    let d: Value = serde_json::from_str(&text).map_err(|_| WxErr::Biz { ret: status as i64, msg: py::head(&text, 160) })?;
    unwrap_ret(&d)?;
    Ok(d)
}

fn base_info() -> Value {
    json!({"channel_version": VERSION, "bot_agent": "Yuna"})
}

/// 验 token：notifystart 是幂等无副作用的，对无效 token 也可能宽松放行；getupdates 试探一次，
/// 无效 token 会话校验不过（-14/401），走 Auth 分支就能拦住
pub async fn check(fields: &Value) -> Result<Value, String> {
    let token = fields["token"].as_str().unwrap_or("").trim().to_string();
    if token.len() < 16 {
        return Err(t!("token 不对：先在设置里扫码登录微信机器人，把拿到的 token 填进来"));
    }
    let c = super::http(20);
    let probe = async {
        let mut d = serde_json::Map::new();
        d.insert("get_updates_buf".into(), json!(""));
        d.insert("base_info".into(), base_info());
        post(&c, &token, "ilink/bot/getupdates", json!(d), 15).await
    };
    match probe.await {
        Ok(_) => Ok(json!({"name": t!("微信"), "config": {"bot_id": token[..8].to_string()}, "secret": token})),
        Err(WxErr::Auth) => Err(t!("token 不对或者已经失效了，重新扫码登录拿一个新 token")),
        Err(WxErr::Biz { ret, msg }) => Err(t!("微信返回错误（ret={ret}）：{msg}", ret = ret, msg = msg)),
        Err(WxErr::Http(n)) => Err(t!("连不上微信服务器（{error}），稍后再试", error = n)),
    }
}

pub struct Weixin {
    http: reqwest::Client,
    buf: Mutex<String>,
    /// typing 用的 ticket（getconfig 拿的），peer -> ticket
    tickets: Mutex<std::collections::HashMap<String, String>>,
}

impl Weixin {
    pub fn new() -> Weixin {
        Weixin { http: super::http(40), buf: Mutex::new(String::new()), tickets: Mutex::default() }
    }

    async fn post(&self, ch: &Chan, endpoint: &str, body: Value, timeout: u64) -> Result<Value, WxErr> {
        post(&self.http, &ch.secret, endpoint, body, timeout).await
    }

    /// 一条 WeixinMessage 里的文字（text_item 拼接；语音带识别 text 的也收）
    fn text_of(m: &Value) -> String {
        let mut out = String::new();
        for item in m["item_list"].as_array().cloned().unwrap_or_default() {
            let t = item["type"].as_i64().unwrap_or(0);
            if t == 1 {
                out += &py::str_of(&item["text_item"]["text"]);
            } else if t == 3 && py::truthy(&item["voice_item"]["text"]) {
                // 语音消息带官方转写：直接用
                out += &py::str_of(&item["voice_item"]["text"]);
            } else if t == 2 || (t == 3 && item["voice_item"].is_object()) || t == 4 || t == 5 {
                // 图片/语音/文件/视频：文件走 CDN+AES 解密，第一版先提示
                let kind_name = if t == 2 { "图片" } else if t == 3 { "语音" } else if t == 4 { "文件" } else { "视频" };
                out += &t!("[收到一条{kind}，暂时看不了，请发文字]", kind = kind_name);
            }
        }
        if py::truthy(&m["item_list"][0]["ref_msg"]["title"]) {
            out = format!("[引用：{}]{}", py::str_of(&m["item_list"][0]["ref_msg"]["title"]), out);
        }
        out
    }

    /// 只处理用户发来的（message_type=1），自己发的（2）跳过
    async fn on_message(&self, ch: &Arc<Chan>, m: &Value) {
        if m["message_type"].as_i64() != Some(1) {
            return;
        }
        let peer = py::str_of(&m["from_user_id"]);
        if peer.is_empty() {
            return;
        }
        let who = peer.clone();   // iLink 只给 user id，界面显示就用它
        let text = Self::text_of(m);
        if text.is_empty() {
            return;
        }
        ch.inbound(&peer, &who, &text, vec![], &[]).await;
    }
}

impl Default for Weixin {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl Platform for Weixin {
    fn max_len(&self) -> usize {
        1800
    }

    async fn run(&self, ch: Arc<Chan>) -> anyhow::Result<()> {
        let _ = self.post(&ch, "ilink/bot/msg/notifystart", json!({"base_info": base_info()}), 30).await;
        let mut backoff = 3u64;
        loop {
            let r = self
                .post(
                    &ch,
                    "ilink/bot/getupdates",
                    json!({"get_updates_buf": self.buf.lock().clone(), "base_info": base_info()}),
                    50,
                )
                .await;
            match r {
                Ok(d) => {
                    backoff = 3;
                    if let Some(b) = d["get_updates_buf"].as_str().filter(|s| !s.is_empty()) {
                        *self.buf.lock() = b.to_string();
                    }
                    ch.set_state("connected", None);
                    // 消息量小（单主人私聊），顺序处理就够了；text_of/inbound 都不依赖 self 的可变状态
                    for m in d["msgs"].as_array().cloned().unwrap_or_default() {
                        self.on_message(&ch, &m).await;
                    }
                }
                Err(WxErr::Auth) => {
                    ch.set_state("error", Some(Later::plain("token 失效了，重新扫码登录拿一个新 token，删掉这个连接重新添加")));
                    return Ok(());
                }
                Err(WxErr::Biz { ret, msg }) => {
                    ch.set_state("error", Some(Later::new("微信返回错误（ret={ret}）：{msg}", &[("ret", json!(ret)), ("msg", json!(msg))])));
                    tokio::time::sleep(Duration::from_secs(backoff)).await;
                    backoff = (backoff * 2).min(60);
                }
                Err(WxErr::Http(n)) => {
                    ch.set_state("error", Some(Later::new("连不上微信服务器（{error}），稍后自动重试", &[("error", json!(n))])));
                    tokio::time::sleep(Duration::from_secs(backoff)).await;
                    backoff = (backoff * 2).min(60);
                }
            }
        }
    }

    async fn send_text(&self, ch: &Arc<Chan>, peer: &str, md: &str) -> anyhow::Result<()> {
        let msg = json!({
            "to_user_id": peer,
            "message_type": 2,
            "item_list": [{"type": 1, "text_item": {"text": fmt::plain(md)}}],
        });
        self.post(ch, "ilink/bot/sendmessage", json!({"msg": msg, "base_info": base_info()}), 30).await?;
        Ok(())
    }

    /// 微信没有交互卡片：发文字 + 可回复的词
    async fn send_card(&self, ch: &Arc<Chan>, peer: &str, card: &Card) -> anyhow::Result<String> {
        let say = reply_hints(card).join(&t!("、"));
        let link = card["link"].as_array().map(|l| format!("\n\n{}", py::str_of(&l[0]))).unwrap_or_default();
        self.send_text(ch, peer, &format!("**{}**\n\n{}{}\n\n{}", py::str_of(&card["title"]), py::str_of(&card["body"]), link, t!("回复{say}。", say = say))).await?;
        Ok(String::new())
    }

    async fn edit_card(&self, ch: &Arc<Chan>, peer: &str, _msg_id: &str, card: &Card) -> anyhow::Result<()> {
        let what = fmt::title_line(card["body"].as_str().unwrap_or(""), 40);
        self.send_text(ch, peer, &format!("**{}**{}", py::str_of(&card["done"]), t!("（#{id} {what}）", id = card["id"].clone(), what = what))).await
    }

    async fn typing(&self, ch: &Arc<Chan>, peer: &str) -> anyhow::Result<()> {
        // ticket 缓存里没有就先 getconfig 拿一次（失败就静默跳过：typing 只是锦上添花）
        if self.tickets.lock().get(peer).is_none() {
            if let Ok(d) = self.post(ch, "ilink/bot/getconfig", json!({"ilink_user_id": peer, "base_info": base_info()}), 10).await {
                let ticket = py::str_of(&d["typing_ticket"]);
                if !ticket.is_empty() {
                    self.tickets.lock().insert(peer.to_string(), ticket);
                }
            }
        }
        let ticket = self.tickets.lock().get(peer).cloned().unwrap_or_default();
        if ticket.is_empty() {
            return Ok(());
        }
        let _ = self
            .post(ch, "ilink/bot/sendtyping", json!({"ilink_user_id": peer, "typing_ticket": ticket, "status": 1, "base_info": base_info()}), 10)
            .await;
        Ok(())
    }
}
