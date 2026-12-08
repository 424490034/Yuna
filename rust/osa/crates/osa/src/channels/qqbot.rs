//! QQ（官方机器人开放平台）：WebSocket 网关收消息，REST 发消息。
//!
//! - 在 QQ 开放平台（q.qq.com）建机器人拿 appId + clientSecret，填进来就能连。
//! - 收：C2C 单聊消息（C2C_MESSAGE_CREATE）和群 @ 机器人消息（GROUP_AT_MESSAGE_CREATE）。
//! - 发：回复收到消息的那条（被动回复要带 msg_id，5 分钟内有效），C2C 走 /v2/users/{openid}/messages，
//!   群走 /v2/groups/{group_openid}/messages。超出被动窗口就用主动消息（不带 msg_id；没审核过的机器人发不了主动消息，会报错并提示）。
//! - 只和配对过的那个人说话（peer：C2C 是 openid，群是 "g:<group_openid>"）。卡片降级为文字。
//! - token 两小时过期：这边提前 5 分钟刷新。网关断线指数退避重连，op=9/7 或 4004+ 就重新 identify。

use super::{Card, Chan, Platform, err_name, fmt, reply_hints};
use crate::i18n::Later;
use crate::py;
use async_trait::async_trait;
use futures::{SinkExt, StreamExt};
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

const API: &str = "https://api.sgroup.qq.com";
const TOKEN_URL: &str = "https://bots.qq.com/app/getAppAccessToken";
/// intents：频道公域消息 | 频道私聊 | 群聊+C2C | 交互回调
const INTENTS: u64 = (1 << 30) | 4096 | (1 << 25) | (1 << 26);
/// access_token 有效期（QQ 文档 7200 秒），提前 5 分钟刷新
const TOKEN_TTL: u64 = 7200 - 300;

#[derive(Debug)]
enum QqErr {
    /// 业务错误（HTTP 状态 + 文案）
    Api { code: u16, msg: String },
    /// token 失效，要刷新重试
    Auth,
    Http(&'static str),
}

impl std::fmt::Display for QqErr {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            QqErr::Api { code, msg } => write!(f, "{code} {msg}"),
            QqErr::Auth => f.write_str("token 失效"),
            QqErr::Http(n) => f.write_str(n),
        }
    }
}

impl std::error::Error for QqErr {}

fn http_err(e: &reqwest::Error) -> QqErr {
    QqErr::Http(err_name(e))
}

/// token 管理：缓存 + 提前刷新（单账号一个连接一套）
struct Tokens {
    http: reqwest::Client,
    cur: Mutex<(String, Instant)>,
}

impl Tokens {
    fn new(http: reqwest::Client) -> Tokens {
        Tokens { http, cur: Mutex::new((String::new(), Instant::now() - Duration::from_secs(7200))) }
    }

    async fn get(&self, app_id: &str, secret: &str) -> Result<String, QqErr> {
        let (t, at) = { let g = self.cur.lock(); (g.0.clone(), g.1) };
        if !t.is_empty() && at.elapsed() < Duration::from_secs(TOKEN_TTL) {
            return Ok(t);
        }
        let r = self
            .http
            .post(TOKEN_URL)
            .json(&json!({"appId": app_id, "clientSecret": secret}))
            .timeout(Duration::from_secs(20))
            .send()
            .await
            .map_err(|e| http_err(&e))?;
        let status = r.status().as_u16();
        let d: Value = r.json().await.map_err(|e| http_err(&e))?;
        let token = d["access_token"].as_str().unwrap_or("").to_string();
        if token.is_empty() {
            return Err(QqErr::Api { code: status, msg: format!("拿 access_token 失败：{}", py::head(&d["message"].as_str().unwrap_or("返回里没有 token"), 120)) });
        }
        *self.cur.lock() = (token.clone(), Instant::now());
        Ok(token)
    }
}

async fn request(c: &reqwest::Client, token: &str, method: &str, path: &str, body: Option<Value>) -> Result<Value, QqErr> {
    let mut r = c
        .request(reqwest::Method::from_bytes(method.as_bytes()).unwrap_or(reqwest::Method::GET), format!("{API}{path}"))
        .header("Authorization", format!("QQBot {token}"))
        .timeout(Duration::from_secs(30));
    if let Some(b) = &body {
        r = r.json(b);
    }
    let resp = r.send().await.map_err(|e| http_err(&e))?;
    let status = resp.status().as_u16();
    let text = resp.text().await.map_err(|e| http_err(&e))?;
    if status == 401 || status == 403 {
        return Err(QqErr::Auth);
    }
    let d: Value = serde_json::from_str(&text).map_err(|_| QqErr::Api { code: status, msg: py::head(&text, 160) })?;
    if status >= 400 {
        return Err(QqErr::Api { code: status, msg: py::head(&d["message"].as_str().unwrap_or(&text), 160) });
    }
    Ok(d)
}

pub struct QqBot {
    http: reqwest::Client,
    tokens: Tokens,
    /// 收到的最近一条消息 id（被动回复要用），peer -> msg_id
    last_msg: Mutex<HashMap<String, String>>,
    /// 同一条收到的消息能回好几条：msg_seq 递增防重
    seq: Mutex<HashMap<String, i64>>,
}

impl QqBot {
    pub fn new() -> QqBot {
        let http = super::http(30);
        QqBot { tokens: Tokens::new(http.clone()), http, last_msg: Mutex::default(), seq: Mutex::default() }
    }

    /// 收到一条 C2C / 群 @ 消息
    async fn on_event(&self, ch: &Arc<Chan>, ev_type: &str, d: &Value) {
        let is_group = ev_type == "GROUP_AT_MESSAGE_CREATE";
        if ev_type != "C2C_MESSAGE_CREATE" && !is_group {
            return;
        }
        let openid = py::str_of(&d["author"]["user_openid"]);
        let group_openid = py::str_of(&d["group_openid"]);
        if openid.is_empty() {
            return;
        }
        let mut text = py::str_of(&d["content"]).trim().to_string();
        if text.is_empty() {
            return;
        }
        let peer = if is_group { format!("g:{group_openid}") } else { openid.clone() };
        let who = if is_group { format!("{group_openid}/{openid}") } else { openid };
        let mid = py::str_of(&d["id"]);
        self.last_msg.lock().insert(peer.clone(), mid);
        ch.inbound(&peer, &who, &text, vec![], &[]).await;
    }

    async fn send_to(&self, ch: &Arc<Chan>, peer: &str, md: &str) -> anyhow::Result<()> {
        let (group, target) = if let Some(g) = peer.strip_prefix("g:") { (true, g.to_string()) } else { (false, peer.to_string()) };
        let token = self.tokens.get(&py::str_of(&ch.config("app_id")), &ch.secret).await?;
        let text = fmt::plain(md);
        // 被动回复：带收到的 msg_id（5 分钟内有效），msg_seq 递增防重
        let msg_id = self.last_msg.lock().get(peer).cloned().unwrap_or_default();
        let seq = {
            let mut m = self.seq.lock();
            let e = m.entry(peer.to_string()).or_insert(0);
            *e += 1;
            *e
        };
        let mut body = json!({"content": text, "msg_type": 0, "msg_seq": seq});
        if !msg_id.is_empty() {
            body["msg_id"] = json!(msg_id);
        }
        let path = if group { format!("/v2/groups/{target}/messages") } else { format!("/v2/users/{target}/messages") };
        match request(&self.http, &token, "POST", &path, Some(body)).await {
            Ok(_) => Ok(()),
            Err(QqErr::Api { msg, .. }) if msg_id.contains(' ') => Err(anyhow::anyhow!("{msg}")),
            Err(QqErr::Api { code, msg }) => {
                // 被动窗口过了（msg_id 失效）：提示用户先在 QQ 里说一句话再让 Bot 回
                Err(anyhow::anyhow!(t!("QQ 发送失败（{code} {msg}）。如果是回复过期，先在 QQ 里给它发一句话再试。", code = code, msg = msg)))
            }
            Err(e) => Err(anyhow::anyhow!("{e}")),
        }
    }
}

impl Default for QqBot {
    fn default() -> Self {
        Self::new()
    }
}

/// 验证凭据：拿一次 access_token（拿不到就是 appId/secret 不对）
pub async fn check(fields: &Value) -> Result<Value, String> {
    let app_id = fields["app_id"].as_str().unwrap_or("").trim().to_string();
    let secret = fields["client_secret"].as_str().unwrap_or("").trim().to_string();
    if app_id.is_empty() || secret.is_empty() {
        return Err(t!("要填 appId 和 clientSecret：在 QQ 开放平台（q.qq.com）的机器人管理里拿"));
    }
    let tk = Tokens::new(super::http(20));
    match tk.get(&app_id, &secret).await {
        Ok(t) if !t.is_empty() => Ok(json!({"name": format!("QQ {app_id}"), "config": {"app_id": app_id}, "secret": secret})),
        Ok(_) => Err(t!("appId 或 clientSecret 不对（返回里没有 token）")),
        Err(QqErr::Api { msg, .. }) => Err(t!("QQ 返回错误：{msg}", msg = msg)),
        Err(_) => Err(t!("连不上 QQ 的服务器，稍后再试")),
    }
}

#[async_trait]
impl Platform for QqBot {
    fn max_len(&self) -> usize {
        2000
    }

    async fn run(&self, ch: Arc<Chan>) -> anyhow::Result<()> {
        let app_id = py::str_of(&ch.config("app_id"));
        let mut backoff = 3u64;
        loop {
            let r: anyhow::Result<()> = async {
                let token = self.tokens.get(&app_id, &ch.secret).await.map_err(|e| anyhow::anyhow!("{e}"))?;
                let gw = request(&self.http, &token, "GET", "/gateway", None).await?;
                let url = py::str_of(&gw["url"]);
                if url.is_empty() {
                    anyhow::bail!("拿不到网关地址");
                }
                let (ws, _) = tokio_tungstenite::connect_async(&url).await?;
                let (mut tx, mut rx) = ws.split();
                let mut last_seq: i64 = 0;
                let mut identified = false;
                let mut heartbeat = tokio::time::interval(Duration::from_secs(3600));   // Hello 里会改
                heartbeat.reset();
                ch.set_state("connected", None);
                loop {
                    tokio::select! {
                        _ = heartbeat.tick() => {
                            let payload = json!({"op": 1, "d": last_seq});
                            tx.send(tokio_tungstenite::tungstenite::Message::Text(payload.to_string().into())).await?;
                        }
                        msg = rx.next() => {
                            let Some(msg) = msg else { anyhow::bail!("网关连接断了") };
                            let data = msg?.into_data();
                            let Ok(text) = std::str::from_utf8(&data) else { continue };
                            let Ok(v) = serde_json::from_str::<Value>(text) else { continue };
                            match v["op"].as_i64().unwrap_or(-1) {
                                10 => {
                                    // Hello：按服务端给的时间起心跳，第一次 identify
                                    let ms = v["d"]["heartbeat_interval"].as_u64().unwrap_or(30000).max(5000);
                                    heartbeat = tokio::time::interval(Duration::from_millis(ms));
                                    heartbeat.reset();
                                    if !identified {
                                        let identify = json!({"op": 2, "d": {"token": format!("QQBot {token}"), "intents": INTENTS, "shard": [0, 1]}});
                                        tx.send(tokio_tungstenite::tungstenite::Message::Text(identify.to_string().into())).await?;
                                        identified = true;
                                    }
                                }
                                0 => {
                                    // Dispatch
                                    last_seq = v["s"].as_i64().unwrap_or(last_seq);
                                    let ev_type = py::str_of(&v["t"]);
                                    if ev_type == "C2C_MESSAGE_CREATE" || ev_type == "GROUP_AT_MESSAGE_CREATE" {
                                        // 顺序处理（单主人场景消息量小）；last_msg/seq 状态要共享，不能另起实例
                                        self.on_event(&ch, &ev_type, &v["d"]).await;
                                    }
                                }
                                7 | 9 => anyhow::bail!("网关要求重连（op={}）", v["op"].as_i64().unwrap_or(0)),
                                _ => {}
                            }
                        }
                    }
                }
            }.await;
            match r {
                Ok(()) => return Ok(()),
                Err(e) => {
                    ch.set_state("error", Some(Later::new("QQ 连接断了：{error}，稍后自动重连", &[("error", json!(e.to_string()))])));
                    tokio::time::sleep(Duration::from_secs(backoff)).await;
                    backoff = (backoff * 2).min(60);
                }
            }
        }
    }

    async fn send_text(&self, ch: &Arc<Chan>, peer: &str, md: &str) -> anyhow::Result<()> {
        self.send_to(ch, peer, md).await
    }

    /// QQ 群/C2C 文本消息没有交互卡片：发文字 + 可回复的词
    async fn send_card(&self, ch: &Arc<Chan>, peer: &str, card: &Card) -> anyhow::Result<String> {
        let say = reply_hints(card).join(&t!("、"));
        let tail = if say.is_empty() { String::new() } else { format!("\n\n{}", t!("回复{say}。", say = say)) };
        self.send_text(ch, peer, &format!("**{}**\n\n{}{}", py::str_of(&card["title"]), py::str_of(&card["body"]), tail)).await?;
        Ok(String::new())
    }

    async fn edit_card(&self, ch: &Arc<Chan>, peer: &str, _msg_id: &str, card: &Card) -> anyhow::Result<()> {
        let what = fmt::title_line(card["body"].as_str().unwrap_or(""), 40);
        self.send_text(ch, peer, &format!("**{}**{}", py::str_of(&card["done"]), t!("（#{id} {what}）", id = card["id"].clone(), what = what))).await
    }
}
