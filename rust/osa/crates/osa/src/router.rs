//! Router：常驻会话，负责和用户对话、派发任务。自己不执行工具（对应 DeepSeek 设计里 Router 无 shell）。
//! 一个 Bot 一个 Router，既在私聊里说话，也在它所在的群聊里说话。

use crate::computer::tools as ctools;
use crate::dm::{self, Turn};
use crate::registry::{self, Call, Out, PostFn, ROUTER};
use crate::task::{Handoff, NewTask, Task};
use crate::{
    approvals, assets, board, botadmin, bots, catalog, config, dialect, dsml, groups, i18n, mcp_hub, media, memories, memory,
    providers, py, routines, security, server, skills, stream_guard, tasklog, taskstore, worker,
};
use futures::future::BoxFuture;
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, LazyLock};
use std::time::Instant;

pub const ROUTER_PROMPT: &str = include_str!("prompts/router.txt");
pub const ATTACH_BLIND: &str = "- 消息里的“[附件] 路径”是用户上传到电脑里的文件；要读或处理它就派任务，goal 里写上完整路径。";
pub const ATTACH_SEE: &str = "- 消息里的“[附件] 路径”是用户上传到电脑里的文件。用户发的图片、别的 Bot 私信里带来的图片会直接附在消息里给你看（只带最近几张，更早的只剩路径）：看图就能回答的直接回答，不用派任务；要处理文件（读文档、裁剪图片、转格式、传到网页上）才派任务，goal 里写上完整路径。";
pub const STATE_PROMPT: &str = include_str!("prompts/state.txt");
pub const GROUP_PROMPT: &str = include_str!("prompts/group.txt");
pub const DM_TURN: &str = include_str!("prompts/dm_turn.txt");
pub const DOC_COMMENT_TURN: &str = include_str!("prompts/doc_comment_turn.txt");
pub const PRIMARY_RULE: &str = include_str!("prompts/primary_rule.txt");
pub const OTHER_RULE: &str = "- 管理 Bot 的事归主 Bot「{primary}」：用户要新建、删除 Bot，或者要改别的 Bot，或者你觉得该有个专门的 Bot 时，用 message_bot 私信它（它就在这个群里的话用 handoff），把要做什么写完整，由它请用户确认后去做。改你自己（名字、职责、头像、技能）用 update_bot，同样会弹卡片请用户确认。不要让用户自己去设置里做。定时任务和事件你只能管自己的，要动别的 Bot 的也找主 Bot（它直接改，不用确认）。\n";
pub const REPLY_TURN: &str = "\n\n这一轮是因为 {name} 回了你的私信（见最近的消息）。";
pub const REPLY_SHOWN: &str = "回信已经显示在对话里了，不用整段复述：说清结论、要用户做什么，或者接下来怎么办。回信说任务被取消或失败了，照实告诉用户就行，不要自己重派、拆开重做或换个 Bot 再做，等用户决定。";
pub const REPLY_OWED: &str =
    "你这一轮的回复会自动作为回信发给 {owed}，它看不到 {name} 的回信，把它要的内容写全；还需要别人帮忙可以继续派任务或私信。";
pub const BOTADMIN_TURN: &str = include_str!("prompts/botadmin_turn.txt");
pub const BOTADMIN_OWED: &str = "\n这是 {owed} 私信请你做的：你这一轮的回复会自动作为回信发给它，把结果写清楚，它看不到这里的系统通知。";
pub const BOTADMIN_EDITED: &str = "\n用户在卡片上改过{fields}才同意的，以改过的为准：要知道现在是怎么写的，用 get_bot 看。";

/// 回复里是不是在声称「已派发任务」（用于识别只写文字、没真调 dispatch 的假汇报）
fn claims_dispatch(content: &str) -> bool {
    content.contains("已派发") || content.contains("已派出") || content.contains("已经派出")
}

/// 回复里是不是在「宣布派单」：箭头指派 + 单据/委派类关键词。
/// 用于识别群聊里只写文字宣布委派（「→ 某某：任务单…」）却没真调 ide_delegate/handoff 的假委派——
/// 实测调度员两次纯文本宣布被业务方纠正，工作静默不启动
fn claims_delegation(content: &str) -> bool {
    if !content.contains('→') {
        return false;
    }
    ["任务单", "实现单", "取证单", "复核单", "委派", "改派", "派单", "接单", "实现单重派"].iter().any(|k| content.contains(k))
}

pub const DIRECT_PC: [&str; 13] = [    "computer_screenshot",
    "computer_click",
    "computer_type",
    "computer_key",
    "computer_scroll",
    "browser_open",
    "browser_snapshot",
    "browser_click",
    "browser_type",
    "browser_key",
    "browser_scroll",
    "browser_back",
    "browser_read",
];

/// 当前群聊是否开启团队模式（团队任务板工具只在开启后提供）
fn team_group_env() -> Value {
    json!({"scope": "router", "team": true})
}

fn router_env() -> Value {
    json!({"scope": "router"})
}

pub static TASKS: LazyLock<Mutex<BTreeMap<i64, Arc<Task>>>> = LazyLock::new(Default::default);
static RUNTIMES: LazyLock<Mutex<HashMap<i64, Arc<Router>>>> = LazyLock::new(Default::default);

pub fn task(id: i64) -> Option<Arc<Task>> {
    TASKS.lock().get(&id).cloned()
}

pub fn tasks() -> Vec<Arc<Task>> {
    TASKS.lock().values().cloned().collect()
}

/// 任务卡片上的进度（Worker 每做一个动作推一次）
pub fn progress(task: &Task) {
    server::broadcast(json!({"type": "task", "chat_id": task.chat_id, "bot_id": task.bot_id, "task": task.public()}));
}

/// 把这一轮的状态接在最新一条用户消息后面
pub fn with_state(mut history: Vec<Value>, state: &str) -> Vec<Value> {
    if let Some(last) = history.last_mut().filter(|m| m["role"] == "user") {
        if let Some(s) = last["content"].as_str() {
            last["content"] = json!(format!("{s}{state}"));
            return history;
        }
        if let Some(a) = last["content"].as_array_mut() {
            a.push(json!({"type": "text", "text": state.trim_start()}));
            return history;
        }
    }
    history.push(json!({"role": "user", "content": state.trim_start()}));
    history
}

pub fn runtime(bot_id: i64) -> Arc<Router> {
    RUNTIMES.lock().entry(bot_id).or_insert_with(|| Arc::new(Router { bot_id, lock: tokio::sync::Mutex::new(()) })).clone()
}

/// 团队中断：给某群里的某成员当前轮次打中断标记（router 在每次工具调用前检查后自行收尾）
pub fn interrupt_task(chat_id: i64, bot_id: i64) -> bool {
    INTERRUPTS.lock().insert((chat_id, bot_id))
}

/// 团队中断标记表（(chat_id, bot_id) 对应成员当前轮次；消费一次后清除）
static INTERRUPTS: LazyLock<Mutex<std::collections::HashSet<(i64, i64)>>> = LazyLock::new(Default::default);

/// 标记某成员本轮改过任务板（任务编号写入该成员当前轮次 Ctx 的 team_progress_task）
/// 通过线程本地/成员表暂存，respond 收尾时读取并清掉。
static TEAM_PROGRESS: LazyLock<Mutex<HashMap<(i64, i64), String>>> = LazyLock::new(Default::default);

/// 记下本轮任务板变更（供轮末自动汇报；同一轮多次更新只记最近一次）
pub fn mark_team_progress(chat_id: i64, bot_id: i64, task_id: Option<String>) {
    TEAM_PROGRESS.lock().insert((chat_id, bot_id), task_id.unwrap_or_default());
}

/// 取走并清除某成员本轮的任务板变更标记
pub fn take_team_progress(chat_id: i64, bot_id: i64) -> Option<String> {
    TEAM_PROGRESS.lock().remove(&(chat_id, bot_id))
}
/// 取走某成员的中断标记（true = 它应停止当前轮次）
fn take_interrupt(chat_id: i64, bot_id: i64) -> bool {
    INTERRUPTS.lock().remove(&(chat_id, bot_id))
}
pub fn forget_runtime(bot_id: i64) {
    RUNTIMES.lock().remove(&bot_id);
}

pub fn cancel(tid: i64, reason: &str) -> String {
    match task(tid) {
        Some(t) => runtime(t.bot_id).cancel(tid, reason),
        None => t!("没有任务 #{id}", id = tid),
    }
}

pub struct Router {
    pub bot_id: i64,
    lock: tokio::sync::Mutex<()>,
}

/// 一轮里的状态（一个 Bot 一次只说一轮）
pub struct Ctx {
    pub chat: Value,
    pub turn: Turn,
    pub turn_tasks: Vec<i64>,
    pub turn_dms: i64,
    pub turn_waits: i64,
    pub files: Arc<Mutex<Vec<Value>>>,
    /// 这一轮是用户的消息引起的：那条消息 (id, 原话)。别的 Bot 的私信、交接、小应用替你发的、系统叫醒的是 None（不归卡）
    pub user_msg: Option<(i64, String)>,
    /// 这一轮是从看板开始的卡（替你发的那条消息 meta.need_id）：这一轮派的任务都归它
    pub board_need: Option<i64>,
    /// 这一轮第一个任务归的卡：同一轮里派的几个任务归同一张
    pub turn_need: Option<i64>,
    /// 团队模式：本轮调用过 team_task_update 时的任务编号（用于轮末自动汇报进度）
    pub team_progress_task: Option<String>,
}

/// 这一轮是不是用户的消息引起的：(那条消息, 从看板开始的卡)
fn user_turn(bot_id: i64, chat_id: i64, turn: &Turn) -> (Option<(i64, String)>, Option<i64>) {
    if turn.woke.is_some() || turn.reply.is_some() {
        return (None, None);
    }
    let Some(r) = crate::db::row(
        "select id, content, meta from messages where chat_id=? and role='user' order by id desc limit 1",
        rusqlite::params![chat_id],
    ) else {
        return (None, None);
    };
    use crate::db::RowExt;
    let (mid, meta) = (r.i(0), r.j(2));
    if py::truthy(&meta["applet"]) {
        return (None, None);
    }
    // 群里别的 Bot 交接给我的（那条用户消息之后有交给我的交接）：不是用户直接提的
    let handed = crate::db::exists(
        "select 1 from messages where chat_id=? and id>? and role='task' and json_extract(meta, '$.kind')='handoff'
         and json_extract(meta, '$.to')=?",
        rusqlite::params![chat_id, mid, bot_id],
    );
    if handed {
        return (None, None);
    }
    (Some((mid, r.s(1))), meta["need_id"].as_i64())
}

pub fn fmt(template: &str, kv: &[(&str, &str)]) -> String {
    // str.format：只替换给了的 {名字}
    let mut out = String::with_capacity(template.len() + 256);
    let mut rest = template;
    while let Some(i) = rest.find('{') {
        out.push_str(&rest[..i]);
        let after = &rest[i + 1..];
        match after.find('}') {
            Some(j) if kv.iter().any(|(k, _)| *k == &after[..j]) => {
                let key = &after[..j];
                out.push_str(kv.iter().find(|(k, _)| *k == key).map(|(_, v)| *v).unwrap_or(""));
                rest = &after[j + 1..];
            }
            _ => {
                out.push('{');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

impl Router {
    pub fn bot(&self) -> Value {
        bots::get(self.bot_id).unwrap_or(Value::Null)
    }

    pub fn chat_id(&self) -> i64 {
        self.bot()["chat_id"].as_i64().unwrap_or(0)
    }

    pub fn tasks(&self) -> Vec<Arc<Task>> {
        TASKS.lock().values().filter(|t| t.bot_id == self.bot_id).cloned().collect()
    }

    pub fn emit(&self, mut event: Value, chat_id: Option<i64>) {
        let mut base = json!({"chat_id": chat_id.unwrap_or_else(|| self.chat_id()), "bot_id": self.bot_id});
        if let (Some(b), Some(e)) = (base.as_object_mut(), event.as_object_mut()) {
            for (k, v) in std::mem::take(e) {
                b.insert(k, v);
            }
        }
        server::broadcast(base);
    }

    pub fn add(&self, role: &str, content: &str, chat_id: Option<i64>, meta: Value) -> i64 {
        let cid = chat_id.unwrap_or_else(|| self.chat_id());
        let meta = if meta.is_object() { meta } else { json!({}) };
        let mid = memory::add(role, content, cid, Some(self.bot_id), &meta);
        self.emit(json!({"type": "message", "message": {"id": mid, "ts": py::now(), "role": role, "content": content, "meta": meta, "bot_id": self.bot_id}}), Some(cid));
        mid
    }

    fn post_fn(self: &Arc<Self>) -> PostFn {
        let me = self.clone();
        Arc::new(move |role: String, content: String, chat_id: i64, meta: Value| -> BoxFuture<'static, i64> {
            let me = me.clone();
            Box::pin(async move { me.add(&role, &content, Some(chat_id), meta) })
        })
    }

    fn over_budget(&self) -> bool {
        memory::tokens_today() > config::get_i64("limits.daily_token_budget", 2_000_000)
    }

    /// 用户在私聊（或私聊里的讨论串）里发了一条消息
    pub async fn handle_user(
        self: &Arc<Self>,
        text: &str,
        via: &str,
        chat_id: Option<i64>,
        attachments: &[Value],
        applet: Option<Value>,
    ) -> anyhow::Result<()> {
        self.handle_user_with(text, via, chat_id, attachments, applet, json!({})).await
    }

    /// 同上，消息的 meta 里多带几个字段（看板替你发的带 need_id）
    pub async fn handle_user_with(
        self: &Arc<Self>,
        text: &str,
        via: &str,
        chat_id: Option<i64>,
        attachments: &[Value],
        applet: Option<Value>,
        extra: Value,
    ) -> anyhow::Result<()> {
        let cid = chat_id.unwrap_or_else(|| self.chat_id());
        let mut meta = if extra.is_object() { extra } else { json!({}) };
        if !via.is_empty() {
            meta["via"] = json!(via);
        }
        if !attachments.is_empty() {
            meta["attachments"] = json!(attachments);
        }
        if let Some(a) = applet {
            meta["applet"] = a;
        }
        if let Some((skill, rest)) = skills::parse(self.bot_id, text) {
            meta["skill"] = skill["name"].clone();
            meta["skill_prompt"] = json!(skills::expand(&skill, &rest));
        }
        let need = meta["need_id"].as_i64();
        let mid = self.add("user", text, Some(cid), meta);
        if let Some(n) = need {
            board::started_msg(n, mid);
        }
        self.respond(cid, Turn::default()).await
    }

    /// 在某个对话里说一轮话
    pub fn respond(self: &Arc<Self>, chat_id: i64, turn: Turn) -> BoxFuture<'static, anyhow::Result<()>> {
        let me = self.clone();
        Box::pin(async move { me.respond_inner(chat_id, turn).await })
    }

    async fn respond_inner(self: Arc<Self>, chat_id: i64, turn: Turn) -> anyhow::Result<()> {
        let _l = self.lock.lock().await;
        let owed = turn.reply.clone();
        let who = memory::Who { bot_id: Some(self.bot_id), chat_id: Some(chat_id), task_id: None };
        let me = self.clone();
        let r = memory::WHO
            .scope(who, async move {
                let Some(chat) = bots::chat(chat_id) else { return Ok(()) };
                let (user_msg, board_need) = user_turn(me.bot_id, chat_id, &turn);
                let mut ctx = Ctx {
                    chat,
                    turn,
                    turn_tasks: vec![],
                    turn_dms: 0,
                    turn_waits: 0,
                    files: Arc::new(Mutex::new(vec![])),
                    user_msg,
                    board_need,
                    turn_need: None,
                    team_progress_task: None,
                };
                // info 进入新一轮前清掉上一轮遗留的团队中断标记，避免误伤本轮第一个工具调用
                take_interrupt(chat_id, me.bot_id);
                match me.think(&mut ctx).await {
                    Ok(shown) => {
                        // 团队模式：本轮改过任务板就自动往群里汇报一条进度（不靠模型复述）
                        let team_on = crate::team::enabled(&ctx.chat);
                        if team_on {
                            let changed = take_team_progress(chat_id, me.bot_id);
                            crate::team::report_progress_after_turn(&ctx.chat, me.bot_id, changed.as_deref().filter(|s| !s.is_empty())).await;
                        }
                        if let Some(o) = &owed
                            && ctx.turn_tasks.is_empty()
                            && ctx.turn_dms == 0
                            && ctx.turn_waits == 0
                        {
                            let text = if shown.is_empty() { t!("（没有回复内容）") } else { shown };
                            dm::answer(me.bot_id, o, &text, chat_id, json!({})).await;
                        }
                        Ok(())
                    }
                    Err(e) => {
                        if let Some(o) = &owed {
                            let name = me.bot()["name"].as_str().unwrap_or("Bot").to_string();
                            dm::answer(
                                me.bot_id,
                                o,
                                &t!("（{name} 处理时出错：{error}）", name = name, error = providers::brief(&e)),
                                chat_id,
                                json!({}),
                            )
                            .await;
                        }
                        Err(e)
                    }
                }
            })
            .await;
        self.release_desk().await;
        r
    }

    async fn release_desk(&self) {
        crate::computer::desk_release(&format!("chat-{}", self.bot_id)).await;
    }

    async fn stream(
        &self,
        ctx: &Ctx,
        client: &providers::Client,
        model: &str,
        msgs: &mut Vec<Value>,
        sid: &str,
        use_tools: bool,
    ) -> anyhow::Result<(String, String, Vec<(String, String, String)>)> {
        let tools = self.tools(ctx);
        let cid = ctx.chat["id"].as_i64();
        let dialect = dialect::resolve(model);
        let mut req_msgs: Vec<Value> = msgs.clone();
        if let Some(d) = dialect {
            dialect::flatten_tool_history(&mut req_msgs, d);
        }
        let make = |msgs: &[Value]| {
            let mut body = json!({"model": model, "messages": msgs, "stream": true, "stream_options": {"include_usage": true}});
            if use_tools {
                body["tools"] = json!(tools);
            }
            for (k, v) in config::call_kwargs("router") {
                body[k] = v;
            }
            body
        };
        let t0 = Instant::now();
        let err_rec = |t0: Instant| memory::UsageRec { ms: Some(t0.elapsed().as_secs_f64() * 1000.0), ..Default::default() };
        let mut reasoning = String::new();
        let mut calls: BTreeMap<i64, (String, String, String)> = BTreeMap::new();
        let mut final_leaked = vec![];
        let mut final_truncated = false;
        let mut emitted = String::new();
        let mut content = String::new();
        for attempt in 0..=stream_guard::MAX_CONTINUATIONS {
            let mut attempt_raw = String::new();
            let mut request_msgs: Vec<Value> = req_msgs.clone();
            let mut blind = None;   // 去掉图片重试的：是哪个模型
            let mut stream = match client.stream(make(&request_msgs)).await {
                Ok(s) => s,
                Err(e) if e.status == Some(400) && media::strip_images(&mut request_msgs) => {
                    blind = Some(config::role("router"));
                    match client.stream(make(&request_msgs)).await {
                        Ok(s) => s,
                        Err(e) => {
                            memory::record_error("router", model, &providers::explain(&e, &e.origin), err_rec(t0));
                            return Err(e.into());
                        }
                    }
                }
                Err(e) => {
                    memory::record_error("router", model, &providers::explain(&e, &e.origin), err_rec(t0));
                    return Err(e.into());
                }
            };
            let mut usage: Option<Value> = None;
            let mut first: Option<Instant> = None;
            let mut finish: Option<String> = None;
            let mut team_interrupted = false;
            loop {
                // 团队中断：协调者 interrupt_agent 后，正在流的这一轮在下个 chunk 边界立即收尾
                if take_interrupt(cid.unwrap_or(0), self.bot_id) {
                    team_interrupted = true;
                    break;
                }
                let chunk = match stream.next().await {
                    None => break,
                    Some(Ok(c)) => c,
                    Some(Err(e)) => {
                        memory::record_error("router", model, &providers::explain(&e, &e.origin), err_rec(t0));
                        return Err(e.into());
                    }
                };
                if chunk.get("usage").is_some_and(|u| !u.is_null()) {
                    usage = Some(chunk["usage"].clone());
                }
                if let Some(r) = stream_guard::finish_reason_of(&chunk) {
                    finish = Some(r);
                }
                let Some(delta) = chunk["choices"].as_array().and_then(|c| c.first()).map(|c| c["delta"].clone()) else { continue };
                let rc = delta["reasoning_content"].as_str().unwrap_or("");
                let dc = delta["content"].as_str().unwrap_or("");
                let tcs = delta["tool_calls"].as_array().cloned().unwrap_or_default();
                if first.is_none() && (!dc.is_empty() || !rc.is_empty() || !tcs.is_empty()) {
                    first = Some(Instant::now());
                }
                if !rc.is_empty() {
                    reasoning.push_str(rc);
                    self.emit(json!({"type": "stream", "sid": sid, "thinking": rc}), cid);
                }
                if !dc.is_empty() {
                    attempt_raw.push_str(dc);
                    // 仅首轮边收边显示；续写轮次等整段清理后再统一补齐，避免截断标记中途闪现
                    if attempt == 0 {
                        let n = dsml::visible(&attempt_raw);
                        let n = dialect.map_or(n, |d| n.min(dialect::visible(&attempt_raw, d)));
                        if n > emitted.len() {
                            let piece = attempt_raw[emitted.len()..n].to_string();
                            self.emit(json!({"type": "stream", "sid": sid, "delta": &piece}), cid);
                            emitted.push_str(&piece);
                        }
                    }
                }
                for tc in tcs {
                    let c = calls.entry(tc["index"].as_i64().unwrap_or(0)).or_default();
                    if let Some(id) = tc["id"].as_str().filter(|s| !s.is_empty()) {
                        c.0 = id.to_string();
                    }
                    if tc["function"].is_object() {
                        c.1.push_str(tc["function"]["name"].as_str().unwrap_or(""));
                        c.2.push_str(tc["function"]["arguments"].as_str().unwrap_or(""));
                    }
                }
            }
            // 去掉图片后整段回复都收完了，才算这个模型不收图片。400 也可能是别的原因，而记下来以后不会自己恢复，要重新点“测试”
            if let Some((p, m)) = blind {
                media::remember_test(&p, &m, "no");
            }
            if team_interrupted {
                // 丢弃半截工具调用，只保留已经流出的文本，终止本轮模型循环
                calls.clear();
                let outcome = stream_guard::clean_reply(&attempt_raw, dialect);
                content.push_str(&outcome.clean);
                break;
            }
            memory::record_usage(
                "router",
                model,
                usage.as_ref(),
                memory::UsageRec {
                    ms: Some(t0.elapsed().as_secs_f64() * 1000.0),
                    ttft: first.map(|f| (f - t0).as_secs_f64() * 1000.0),
                    ..Default::default()
                },
            );
            let outcome = stream_guard::clean_reply(&attempt_raw, dialect);
            let calls_ready = if calls.is_empty() {
                !outcome.leaked.is_empty()
            } else {
                stream_guard::has_complete_calls(&calls)
            };
            content.push_str(&outcome.clean);
            final_leaked.extend(outcome.leaked);
            let cut = !calls_ready
                && (outcome.truncated
                    || finish.as_deref() == Some("length")
                    || (!calls.is_empty() && !calls_ready));
            final_truncated = cut;
            if attempt == stream_guard::MAX_CONTINUATIONS || !stream_guard::needs_continue(finish.as_deref(), cut, calls_ready) {
                // 截断的原生调用参数不可执行：丢弃，绝不把半截参数当完整调用去执行
                if !calls_ready {
                    calls.clear();
                }
                // 续写轮次或首轮被截断时，按清理后的正文补齐已显示部分（已发出的前缀不重复推送）
                let piece = stream_guard::flush_suffix(&content, &emitted).to_string();
                if !piece.is_empty() {
                    self.emit(json!({"type": "stream", "sid": sid, "delta": &piece}), cid);
                    emitted.push_str(&piece);
                }
                break;
            }
            if !calls_ready {
                calls.clear();
                final_leaked.clear();
            }
            stream_guard::append_continuation(&mut req_msgs, &attempt_raw, cut, attempt + 1);
        }
        let calls: Vec<(String, String, String)> = calls.into_values().collect();
        let out = if !calls.is_empty() {
            calls
        } else if use_tools {
            // 泄漏调用照常执行：名字不认识时执行层回「未知工具 + 可用清单」，模型能自纠；
            // 静默丢弃会让模型以为调用已成功（实测出现过编造「已派发」的情况）
            final_leaked
                .into_iter()
                .map(|l| {
                    eprintln!("[方言] 正文泄漏调用 {}（参数 {}）→ 按真实调用执行", l.name, py::head(&l.args, 120));
                    (l.id, l.name, l.args)
                })
                .collect()
        } else {
            vec![]
        };
        if final_truncated && out.is_empty() {
            self.emit(
                json!({"type": "stream", "sid": sid, "delta": stream_guard::TRUNCATED_NOTICE}),
                cid,
            );
            content.push_str(stream_guard::TRUNCATED_NOTICE);
        }
        Ok((content, reasoning, out))
    }

    pub fn tools(&self, ctx: &Ctx) -> Vec<Value> {
        let mut out = assets::router_tools();
        let group_team = ctx.chat["kind"] == "group" && crate::team::enabled(&ctx.chat);
        let env = if group_team { team_group_env() } else { router_env() };
        out.extend(registry::schemas(ROUTER, &env));
        out.extend(ctools::desk_schemas());
        if ctx.chat["kind"] == "group" {
            out.push(assets::schemas()["handoff"].clone());
        }
        if bots::list_bots().len() > 1 {
            out.push(assets::schemas()["message_bot"].clone());
        }
        out.extend(botadmin::tools_for(&self.bot()));
        out
    }

    fn group_block(&self, chat: &Value) -> String {
        if chat["kind"] != "group" {
            return String::new();
        }
        let lead_id = chat["lead"].as_i64();
        let mut lines = vec![];
        for i in bots::ids_of(chat) {
            if let Some(m) = bots::get(i) {
                let ins = m["instructions"].as_str().unwrap_or("");
                let role = py::head(&(if ins.is_empty() { "职责没写明，看群里的对话" } else { ins }).replace('\n', " "), 120);
                // 成员绑定的工作区（开发助手团队）：写进成员介绍，协调者好按人派活
                let ws: Vec<String> = m["workspaces"].as_array()
                    .map(|a| a.iter().filter_map(|w| w["name"].as_str().filter(|n| !n.is_empty()).or(w["path"].as_str()).map(String::from)).collect())
                    .unwrap_or_default();
                let ws_s = if ws.is_empty() { String::new() } else { format!("（工作区：{}）", ws.join("、")) };
                lines.push(format!(
                    "- {}{}{}{ws_s}：{role}",
                    py::str_of(&m["name"]),
                    if i == self.bot_id { "（你）" } else { "" },
                    if Some(i) == lead_id { "（协调者）" } else { "" }
                ));
            }
        }
        let lead = if lead_id == Some(self.bot_id) {
            "你是这个群的协调者：用户没有 @ 任何人的消息由你接。能自己答就答；适合别人做的，用 handoff 分给对应的 Bot（可以分给几个），再简短告诉用户谁在做什么。"
        } else {
            "用户 @ 你、或者别的 Bot 把工作交给你时才轮到你。"
        };
        fmt(GROUP_PROMPT, &[("title", chat["title"].as_str().unwrap_or("")), ("members", &lines.join("\n")), ("lead", lead)])
    }

    fn turn_block(&self, turn: &Turn) -> String {
        let Some(woke) = &turn.woke else { return String::new() };
        // 团队巡检 / 定时议程：系统输入，不是用户消息，也不是成员交接
        if woke.kind == "patrol" || woke.kind == "agenda" {
            return format!("\n\n{}", woke.text);
        }
        if woke.kind == "botadmin" {
            let o = turn.reply.as_ref().and_then(|r| bots::get(r.bot));
            let mut s = BOTADMIN_TURN.to_string();
            if !woke.edited.is_empty() {
                s += &fmt(BOTADMIN_EDITED, &[("fields", &woke.edited.join("、"))]);
            }
            if let Some(o) = o {
                s += &fmt(BOTADMIN_OWED, &[("owed", o["name"].as_str().unwrap_or(""))]);
            }
            return s;
        }
        if woke.kind == "doc_comment" {
            return fmt(DOC_COMMENT_TURN, &[("prompt", &woke.text)]);
        }
        let name = bots::get(woke.from).map(|b| py::str_of(&b["name"])).unwrap_or_else(|| "已删除的 Bot".into());
        if woke.kind == "dm" {
            return fmt(DM_TURN, &[("name", &name)]);
        }
        if let Some(owed) = &turn.reply {
            let o = bots::get(owed.bot).map(|b| py::str_of(&b["name"])).unwrap_or_else(|| "等回信的 Bot".into());
            return fmt(REPLY_TURN, &[("name", &name)]) + &fmt(REPLY_OWED, &[("owed", &o), ("name", &name)]);
        }
        fmt(REPLY_TURN, &[("name", &name)]) + REPLY_SHOWN
    }

    fn others(&self) -> String {
        let rows: Vec<Value> = bots::list_bots().into_iter().filter(|b| b["id"].as_i64() != Some(self.bot_id)).collect();
        let mut lines: Vec<String> = rows
            .iter()
            .take(30)
            .map(|b| {
                let ins = b["instructions"].as_str().unwrap_or("");
                format!(
                    "- {}：{}",
                    py::str_of(&b["name"]),
                    py::head(&(if ins.is_empty() { "职责没写明" } else { ins }).replace('\n', " "), 80)
                )
            })
            .collect();
        if rows.len() > 30 {
            lines.push(format!("- ……还有 {} 个", rows.len() - 30));
        }
        if lines.is_empty() { "暂无（只有你一个 Bot）".into() } else { lines.join("\n") }
    }

    async fn think(self: &Arc<Self>, ctx: &mut Ctx) -> anyhow::Result<String> {
        let (client, model) = providers::client_for("router")?;
        let b = self.bot();
        let cid = ctx.chat["id"].as_i64().unwrap_or(0);
        let last = crate::db::scalar(
            "select content from messages where chat_id=? and role='user' order by id desc limit 1",
            rusqlite::params![cid],
        );
        let probe = match &ctx.turn.woke {
            Some(w) => w.text.clone(),
            None => last.as_str().unwrap_or("").to_string(),
        };
        let related = memories::related(self.bot_id, &probe).await;
        if let Some(started) = &ctx.turn.started {
            started();
        }
        let see = media::can_see("", "");
        let ins = b["instructions"].as_str().unwrap_or("");
        let primary = bots::primary_name();
        let bot_rule = if b["is_primary"] == true {
            PRIMARY_RULE.to_string()
        } else if !primary.is_empty() {
            fmt(OTHER_RULE, &[("primary", &primary)])
        } else {
            String::new()
        };
        let mut system = fmt(
            ROUTER_PROMPT,
            &[
                ("name", b["name"].as_str().unwrap_or("")),
                ("instructions", if ins.is_empty() { "你的具体职责以用户在对话里交代的为准。" } else { ins }),
                ("date", &py::strftime("%Y-%m-%d")),
                ("skills", &skills::summary(self.bot_id)),
                ("routines", &self.routine_list()),
                ("capabilities", &self.capabilities()),
                ("memories", &memories::prompt_block(self.bot_id)),
                ("group", &{ let gb = self.group_block(&ctx.chat); let tb = crate::team::policy_block(&ctx.chat); if tb.is_empty() { gb } else { format!("{gb}`n{tb}") } }),
                ("others", &self.others()),
                ("bot_rule", &bot_rule),
                ("attach_rule", if see { ATTACH_SEE } else { ATTACH_BLIND }),
            ],
        ) + i18n::model_hint();
        // 方言模型：历史里的工具调用/结果被改写成文本，必须提醒模型自己仍要走 function calling，
        // 否则它会把「已派发任务 #…」这类历史记录当模板，直接写一句话冒充派发（实测发生过）
        let (_, router_model) = config::role("router");
        if let Some(d) = dialect::resolve(&router_model) {
            system += "\n\n";
            system += dialect::hint(d);
        }
        let recent = memories::turn_block(self.bot_id, &related);
        let tool_names: Vec<String> = self.tools(ctx).iter().map(|t| py::str_of(&t["function"]["name"])).collect();
        let state = fmt(
            STATE_PROMPT,
            &[
                ("tasks", &self.task_list()),
                ("approvals", &approvals::summary(Some(self.bot_id))),
                ("tools", &tool_names.join("、")),
                ("memories", &if recent.is_empty() { String::new() } else { format!("\n\n{recent}") }),
                ("turn", &self.turn_block(&ctx.turn)),
                ("board", &self.board_block(cid)),
            ],
        );
        let viewer = if ctx.chat["kind"] == "group" { Some(self.bot_id) } else { None };
        let mut msgs = vec![json!({"role": "system", "content": system})];
        msgs.extend(with_state(memory::context(cid, viewer, Some(self.bot_id), if see { media::MODEL_IMAGES } else { 0 }), &state));
        let sid = format!("s{}", py::now_ns());
        let started = py::now();
        let (mut shown, mut thinking, mut reasoning) = (String::new(), String::new(), String::new());
        let mut shots: Vec<(Vec<u8>, Option<String>, bool)> = vec![];
        self.emit(json!({"type": "stream_start", "sid": sid}), Some(cid));
        let body = async {
            // 用户这条消息是不是明确要求派后台任务（要派却没真调 dispatch 时纠正一次）
            let wants_dispatch = ctx
                .user_msg
                .as_ref()
                .is_some_and(|(_, t)| t.contains('派') && (t.contains("任务") || t.contains("后台")));
            let mut repaired_dispatch = false;
            // info 委派意向修复（dispatch 同款问题的第二形态）：群聊里宣布了「→ 某某：任务单…」却没真调
            // info ide_delegate/handoff，对方收不到任何工作。本轮用过委派类工具就不判
            let mut used_ide = false;
            let mut used_handoff = false;
            let mut repaired_delegation = false;
            for _ in 0..10 {
                let (content, r, calls) = self.stream(ctx, &client, &model, &mut msgs, &sid, true).await?;
                reasoning = r.clone();
                shown.push_str(&content);
                thinking.push_str(&r);
                if calls.is_empty() {
                    // 模型只写一句「已派发任务 #…」却没真正调用 dispatch（实测 glm 会模仿历史里被改写的记录，
                    // 编造一个不存在的任务号）。给一次明确纠正：真正调用 dispatch，别用文字冒充派发。
                    if !repaired_dispatch && wants_dispatch && ctx.turn_tasks.is_empty() && claims_dispatch(&content) {
                        repaired_dispatch = true;
                        msgs.push(json!({"role": "assistant", "content": content}));
                        msgs.push(json!({"role": "user", "content": "（系统纠正：你刚才只是写了一句「已派发任务…」，并没有真正调用 dispatch 工具，后台任务没有创建。请现在真正调用 dispatch 工具派发任务；确实不需要派发就如实说明没有派发。）"}));
                        continue;
                    }
                    // info 群聊里的纯文本派单纠正：宣布了箭头指派但没有任何委派类工具调用，工作不会开始
                    if !repaired_delegation
                        && ctx.chat["kind"] == "group"
                        && !used_ide
                        && !used_handoff
                        && ctx.turn_tasks.is_empty()
                        && claims_delegation(&shown)
                    {
                        repaired_delegation = true;
                        msgs.push(json!({"role": "assistant", "content": content}));
                        msgs.push(json!({"role": "user", "content": "（系统纠正：你刚才的回复里有「→ 某某：任务单/委派…」式的派单内容，但这一轮没有真正调用 ide_delegate 或 handoff 工具，对方不会收到任何工作，群里也不会有「已交给」回执。请现在真正调用 ide_delegate（写清 workspace 与 task）或 handoff（把话交出去）；确实只是通报状态、不需要谁动手，就如实说明并避免箭头指派的写法，防止别人误以为已经派了工。）"}));
                        continue;
                    }
                    break;
                }
                for (id, name, args) in &calls {
                    // info 记录本轮用过的委派类工具：委派意向判定要排除「已经真委派/真交接」的轮次
                    if *name == "ide_delegate" || *name == "ide_result" || *name == "ide_approve" {
                        used_ide = true;
                    }
                    if *name == "handoff" {
                        used_handoff = true;
                    }
                }
                msgs.push(json!({"role": "assistant", "content": content, "reasoning_content": r,
                    "tool_calls": calls.iter().map(|(id, name, args)| json!({"id": id, "type": "function",
                        "function": {"name": name, "arguments": if args.is_empty() { "{}" } else { args }}})).collect::<Vec<_>>()}));
                for (id, name, args) in &calls {
                    let a: Value = serde_json::from_str(if args.is_empty() { "{}" } else { args }).unwrap_or(json!({}));
                    let a = if a.is_object() { a } else { json!({}) };
                    // 团队中断：协调者 interrupt_agent 后，本成员当前轮次在下一个工具调用前收尾
                    let current_chat = ctx.chat["id"].as_i64().unwrap_or(0);
                    if take_interrupt(current_chat, self.bot_id) {
                        msgs.push(json!({"role": "user", "content": "（系统：协调者中止了你这一轮。请简短说明当前进展后停止，不要再调用别的工具。）"}));
                        break;
                    }
                    let out = self.call_tool(ctx, name, a).await;
                    let text = match out {
                        Out::Text(s) => s,
                        Out::Shot(s, png) => {
                            if let Some(p) = png {
                                let whole = name == "look_at_screen";
                                shots.push((p, if whole { Some("电脑的整个屏幕".to_string()) } else { None }, !whole));
                            }
                            s
                        }
                        Out::Pic(s, png, cap) => {
                            shots.push((png, Some(cap), true));
                            s
                        }
                    };
                    msgs.push(json!({"role": "tool", "tool_call_id": id, "content": text}));
                }
                if let Some((png, cap, coords)) = shots.last() {
                    msgs.push(ctools::image_message(png, cap.as_deref(), *coords));
                    shots.clear();
                }
                if !shown.is_empty() && !shown.ends_with('\n') {
                    shown.push_str("\n\n");
                    self.emit(json!({"type": "stream", "sid": sid, "delta": "\n\n"}), Some(cid));
                }
            }
            if shown.trim().is_empty() {
                msgs.push(json!({"role": "user", "content": "（系统：这一轮能调用工具的次数用完了。现在不要再调用任何工具，直接用文字告诉用户做到哪一步了；没做完的，告诉用户下一条消息里你会派任务接着做。）"}));
                let (content, r, _) = self.stream(ctx, &client, &model, &mut msgs, &sid, false).await?;
                shown = content;
                thinking.push_str(&r);
                reasoning = r;
            }
            anyhow::Ok(())
        }
        .await;
        self.emit(json!({"type": "stream_end", "sid": sid}), Some(cid));
        body?;
        let shown = shown.trim().to_string();
        let mut meta = json!({"reasoning": reasoning, "thinking": thinking, "thought_s": py::round_n(py::now() - started, 1), "sid": sid, "tasks": ctx.turn_tasks});
        let files = ctx.files.lock().clone();
        if !files.is_empty() {
            meta["attachments"] = json!(files);
        }
        self.add("assistant", &shown, Some(cid), meta);
        Ok(shown)
    }

    fn member(&self, ctx: &Ctx, name: &str) -> Option<Value> {
        let key = name.trim().trim_start_matches('@').to_lowercase();
        bots::ids_of(&ctx.chat).into_iter().filter_map(bots::get).find(|m| m["name"].as_str().unwrap_or("").to_lowercase() == key)
    }

    async fn call_tool(self: &Arc<Self>, ctx: &mut Ctx, name: &str, args: Value) -> Out {
        let s = |k: &str| -> String {
            args[k].as_str().map(String::from).unwrap_or_else(|| if args[k].is_null() { String::new() } else { py::str_of(&args[k]) })
        };
        let chat_id = ctx.chat["id"].as_i64().unwrap_or(0);
        match name {
            "dispatch" => {
                if self.over_budget() {
                    return "今日 token 预算已用完，没有派发。请告诉用户。".into();
                }
                let mut handoff = None;
                let mut to_name = String::new();
                if py::truthy(&args["handoff_to"]) && ctx.chat["kind"] == "group" {
                    match self.member(ctx, &s("handoff_to")) {
                        Some(to) if to["id"].as_i64() != Some(self.bot_id) => {
                            to_name = py::str_of(&to["name"]);
                            handoff = Some(Handoff { to: to["id"].as_i64().unwrap_or(0), note: s("handoff_note") });
                        }
                        _ => return format!("没派发：群里没有叫 {} 的其他成员", s("handoff_to")).into(),
                    }
                }
                let mut mac = None;
                if !s("mac").trim().is_empty() {
                    match pick_mac(&s("mac")) {
                        (Some(m), _) => mac = Some(m),
                        (None, why) => return why.into(),
                    }
                }
                if let Some(h) = &handoff {
                    groups::expect(chat_id, h.to);
                }
                let mode = if s("mode").is_empty() { "single".to_string() } else { s("mode") };
                // 归卡：只有用户的消息引起的这一轮；从看板开始的、同一轮里先派的，都归同一张
                let explicit = board::resolve_need(&args["need_id"]);
                if py::truthy(&args["need_id"]) && explicit.is_none() {
                    return format!("没派发：没有卡片 {}（不确定就不写 need_id，会新建一张）", s("need_id")).into();
                }
                let need = ctx.user_msg.as_ref().map(|(mid, text)| board::NeedReq {
                    need: s("need"),
                    need_id: explicit.or(ctx.board_need).or(ctx.turn_need),
                    project: s("project"),
                    user_text: text.clone(),
                    chat_id,
                    origin_msg: Some(*mid),
                });
                let task = self
                    .dispatch(Dispatch {
                        goal: s("goal"),
                        mode,
                        chat_id: Some(chat_id),
                        handoff: handoff.clone(),
                        reply: ctx.turn.reply.clone(),
                        depth: ctx.turn.depth(),
                        mac: mac.clone(),
                        need,
                        ..Default::default()
                    })
                    .await;
                ctx.turn_tasks.push(task.id);
                let card = board::need_of_task(task.id);
                if ctx.turn_need.is_none() {
                    ctx.turn_need = card["id"].as_i64();
                }
                let on_card = match card["key"].as_str() {
                    Some(k) => format!("（卡片 {k}）"),
                    None if card.is_object() => format!("（卡片 #{}）", py::str_of(&card["id"])),
                    None => String::new(),
                };
                if handoff.is_some() {
                    return format!("已派发任务 #{}{on_card}，做完后结果会自动交给 {to_name}。本轮已派发 {} 个任务；没有别的要做的就用文字向用户交代，不要重复派发同一个任务。", task.id, ctx.turn_tasks.len()).into();
                }
                if let Some(r) = task.st.lock().reply.clone() {
                    return format!("已派发任务 #{}{on_card}，做完后结果会自动发给 {}。本轮已派发 {} 个任务；没有别的要做的就用文字向用户交代，不要重复派发同一个任务。", task.id, dm::name_of(Some(r.bot)), ctx.turn_tasks.len()).into();
                }
                if let Some(m) = mac {
                    return format!(
                        "已派发任务 #{}{on_card}，在用户的 Mac「{}」上做（开始前会先请用户确认）。本轮已派发 {} 个任务；没有别的要做的就用文字向用户交代，不要重复派发同一个任务。",
                        task.id,
                        py::str_of(&m["name"]),
                        ctx.turn_tasks.len()
                    )
                    .into();
                }
                format!("已派发任务 #{}{on_card}。本轮已派发 {} 个任务；没有别的要做的就用文字向用户交代，不要重复派发同一个任务。", task.id, ctx.turn_tasks.len()).into()
            }
            "message_bot" => {
                let to = bots::by_name(&s("to"));
                if to.as_ref().is_some_and(|t| t["id"].as_i64() == Some(self.bot_id)) {
                    return "没发：这是你自己".into();
                }
                let Some(to) = to else {
                    let others: Vec<String> = bots::list_bots()
                        .iter()
                        .filter(|b| b["id"].as_i64() != Some(self.bot_id))
                        .map(|b| py::str_of(&b["name"]))
                        .collect();
                    let fix = if self.bot()["is_primary"] == true {
                        "要用它就先用 create_bot 新建（用户在卡片上确认后建好），不要让用户自己去设置里建".to_string()
                    } else {
                        format!("需要这样一个 Bot 的话，私信主 Bot「{}」请它新建", bots::primary_name())
                    };
                    let o = others.join("、");
                    return format!(
                        "没发：没有叫 {} 的其他 Bot（没建成或已删除，记忆里说有也不算）。现有：{}。{fix}",
                        py::str_of(&args["to"]),
                        if o.is_empty() { "无" } else { &o }
                    )
                    .into();
                };
                if ctx.chat["kind"] == "group" && bots::ids_of(&ctx.chat).contains(&to["id"].as_i64().unwrap_or(0)) {
                    return format!("没发：{} 就在这个群里，用 handoff 交给它", py::str_of(&to["name"])).into();
                }
                let out = dm::send(self.bot_id, &to, &s("text"), chat_id, ctx.turn.reply.clone(), ctx.turn.depth()).await;
                if out.starts_with("已私信") {
                    ctx.turn_dms += 1;
                }
                out.into()
            }
            "handoff" => {
                if ctx.chat["kind"] != "group" {
                    return "handoff 只能在群聊里用".into();
                }
                match self.member(ctx, &s("to")) {
                    Some(to) if to["id"].as_i64() != Some(self.bot_id) => {
                        groups::handoff(chat_id, self.bot_id, to["id"].as_i64().unwrap_or(0), &s("request"));
                        format!("已交给 {}，你这轮说完它就接着做", py::str_of(&to["name"])).into()
                    }
                    _ => format!("群里没有叫 {} 的其他成员", py::str_of(&args["to"])).into(),
                }
            }
            "save_skill" => match skills::save(self.bot_id, &s("name"), &s("body"), &s("description"), "chat") {
                Ok(sk) => {
                    self.emit(json!({"type": "skills_changed"}), None);
                    format!("已保存技能 /{}", py::str_of(&sk["name"])).into()
                }
                Err(e) => format!("没保存：{e}").into(),
            },
            "remember" => self.remember(&args).into(),
            "forget" => {
                let mid = &args["id"];
                match mid.as_i64().filter(|m| mid.is_i64() && memories::visible(*m, self.bot_id)) {
                    Some(m) => {
                        memories::delete(m);
                        self.emit(json!({"type": "memories_changed"}), None);
                        format!("已删除记忆 #{m}").into()
                    }
                    None => format!("没有 #{} 这条记忆", py::str_of(mid)).into(),
                }
            }
            "list_tasks" => self.task_list().into(),
            "update_need" => board::update_need(self.bot_id, &args).into(),
            "tell_task" => taskstore::tell(self.bot_id, py::to_int(&args["task_id"]).unwrap_or(0), &s("text")).await.into(),
            "cancel_task" => {
                let tid = py::to_int(&args["task_id"]).unwrap_or(0);
                let Some(woke) = &ctx.turn.woke else {
                    return self.cancel(tid, &t!("用户要求取消")).into();
                };
                if let Some(t) = self.tasks().into_iter().find(|t| t.id == tid) {
                    let mut st = t.st.lock();
                    if st.reply.is_some() && ctx.turn.reply.is_some() && dm::same(&st.reply, &ctx.turn.reply) {
                        st.reply = None;
                    }
                }
                let reason = t!(
                    "{name} 收到 {sender} 的新消息后自己取消的",
                    name = self.bot()["name"].as_str().unwrap_or(""),
                    sender = dm::name_of(Some(woke.from))
                );
                self.cancel(tid, &reason).into()
            }
            "resolve_approval" => approvals::resolve(
                py::to_int(&args["id"]).unwrap_or(0),
                py::truthy(&args["approve"]),
                &s("note"),
                py::truthy(&args["always"]),
                &Value::Null,
                args["scope"].as_str(),
                None,
            )
            .into(),
            "recall" => memory::recall(py::to_int(&args["id"]).unwrap_or(0), chat_id).into(),
            n if botadmin::TOOLS.contains(&n) => {
                let out =
                    botadmin::call(self, n, &self.bot(), chat_id, self.chat_id(), &args, ctx.turn.reply.clone(), ctx.turn.depth()).await;
                if out.starts_with("已弹出") {
                    ctx.turn_waits += 1;
                }
                out.into()
            }
            "look_at_screen" => crate::computer::look_for_router().await,
            n if DIRECT_PC.contains(&n) || ctools::is_desktop(n) => self.direct(n, &args).await,
            n => match registry::available(n, ROUTER, &{ if ctx.chat["kind"] == "group" && crate::team::enabled(&ctx.chat) { team_group_env() } else { router_env() } }) {
                Some(tool) => {
                    let call = Call {
                        scope: ROUTER,
                        bot: self.bot(),
                        chat_id,
                        private_chat_id: self.chat_id(),
                        args,
                        task: None,
                        post: Some(self.post_fn()),
                        files: ctx.files.clone(),
                        apps: Arc::new(Mutex::new(vec![])),
                        env: if ctx.chat["kind"] == "group" && crate::team::enabled(&ctx.chat) {
                            team_group_env()
                        } else {
                            router_env()
                        },
                    };
                    use futures::FutureExt;
                    match std::panic::AssertUnwindSafe((tool.run)(call)).catch_unwind().await {
                        Ok(o) => o,
                        Err(_) => "工具出错：内部错误".into(),
                    }
                }
                None => {
                    // 名字不认识：把可用清单回给模型，才能自纠（静默失败会让模型编造「已完成」）
                    let names: Vec<String> =
                        self.tools(ctx).iter().filter_map(|s| s["function"]["name"].as_str().map(String::from)).collect();
                    format!("未知工具 {n}。可用的工具有：{}", names.join("、")).into()
                }
            },
        }
    }

    fn remember(&self, args: &Value) -> String {
        let project = args["project"].as_str().unwrap_or("").trim().to_string();
        if !project.is_empty() && !args["replace_id"].is_i64() {
            let Some(pid) = board::project_id_by_key(&project) else { return format!("没记住：没有项目 {project}") };
            let until = match memories::parse_until(args.get("until")) {
                Ok(u) => u.flatten(),
                Err(e) => return format!("没记住：{e}"),
            };
            return match memories::add_project(pid, args["text"].as_str().unwrap_or(""), "chat", until) {
                Ok(m) => {
                    self.emit(json!({"type": "memories_changed"}), None);
                    let until = m["until"].as_f64().map(|u| format!("，到 {} 为止", memories::until_day(u))).unwrap_or_default();
                    format!(
                        "已记住 #{}（项目 {}，只有这个项目的任务读到{until}）：{}",
                        py::str_of(&m["id"]),
                        board::project_label(pid).unwrap_or_default(),
                        py::str_of(&m["text"])
                    )
                }
                Err(e) => format!("没记住：{e}"),
            };
        }
        let owner = if py::truthy(&args["shared"]) { None } else { Some(self.bot_id) };
        let rid = &args["replace_id"];
        let text = args["text"].as_str().unwrap_or("");
        let until = match memories::parse_until(args.get("until")) {
            Ok(u) => u,
            Err(e) => return format!("没记住：{e}"),
        };
        let r = match rid.as_i64().filter(|r| rid.is_i64() && memories::visible(*r, self.bot_id)) {
            Some(r) => {
                let keep = memories::get(r).map(|m| m["bot_id"].as_i64()).unwrap_or(None);
                memories::update(r, Some(text), Some(if args.get("shared").is_some() { owner } else { keep })).map(|m| match until {
                    Some(u) => {
                        memories::set_until(r, u);
                        memories::get(r).unwrap_or(m)
                    }
                    None => m,
                })
            }
            None => memories::add_until(owner, text, "chat", until.flatten()),
        };
        match r {
            Ok(m) => {
                self.emit(json!({"type": "memories_changed"}), None);
                let until = m["until"].as_f64().map(|u| format!("，到 {} 为止", memories::until_day(u))).unwrap_or_default();
                format!(
                    "已记住 #{}（{}{until}）：{}",
                    py::str_of(&m["id"]),
                    if m["shared"] == true { "所有 Bot 共享" } else { "只有你知道" },
                    py::str_of(&m["text"])
                )
            }
            Err(e) => format!("没记住：{e}"),
        }
    }

    async fn direct(&self, name: &str, args: &Value) -> Out {
        crate::computer::direct(self.bot_id, &py::str_of(&self.bot()["name"]), self.chat_id(), name, args).await
    }

    fn capabilities(&self) -> String {
        let mut lines: Vec<String> = registry::all()
            .iter()
            .filter(|t| !t.describe.is_empty() && t.group.is_empty())
            .map(|t| format!("- {}：{}", t.name, t.describe))
            .collect();
        if config::get_bool("computer.enabled", true) {
            lines.push(format!(
                "- 电脑：{}遇到登录、验证码、付款这类必须用户本人做的步骤，Worker 会在任务中途暂停，在对话里请用户「接手电脑」，用户交还后同一个任务接着做完。所以这类事情派一个任务就够，不要拆成两个任务，也不要让用户做完后再来找你。提交、付款、发送、删除这类有后果的操作，Worker 会先用 ask_approval 弹确认卡片，用户同意才做；用户要求“先问我再做”时，把这个要求写进 goal 就行。你自己也能用 look_at_screen 直接看屏幕：用户问屏幕上是什么、任务做到哪了，先看再答，不要说你看不见。",
                ctools::capability()
            ));
        }
        let macs = if security::demo() { vec![] } else { crate::computer::link_rows() };
        if !macs.is_empty() {
            let names: Vec<String> = macs
                .iter()
                .map(|r| format!("「{}」（{}）", py::str_of(&r["name"]), if r["connected"] == true { "在线" } else { "没连上" }))
                .collect();
            lines.push(format!("- 用户的 Mac：{}。有的事只有用户自己的 Mac 才做得了（要用那台 Mac 上登录着的 App 或网站、Mac 上的文件、只装在 Mac 上的软件）：dispatch 时 mac 写那台的名字，任务就在那台 Mac 上做，开始前会请用户确认。别的事照常在你自己的电脑上做，不要写 mac。", names.join("、")));
        }
        let groups: Vec<(String, Vec<String>)> = registry::by_group()
            .into_iter()
            .map(|(srv, ts)| {
                (
                    srv,
                    ts.iter()
                        .filter(|t| t.where_.contains(&registry::WORKER))
                        .map(|t| t.name.split_once("__").map(|x| x.1.to_string()).unwrap_or_default())
                        .collect(),
                )
            })
            .collect();
        let label = |n: &str| -> String {
            let t = catalog::title(n);
            if t == format!("@{n}") { format!("@{n}") } else { format!("@{n}（{t}）") }
        };
        for (srv, ts) in &groups {
            if !ts.is_empty() {
                lines.push(format!("- 应用 {}：{}", label(srv), ts.join(", ")));
            }
        }
        let off: Vec<String> = mcp_hub::all_apps().into_iter().filter(|n| !groups.iter().any(|(g, _)| g == n)).collect();
        if !off.is_empty() {
            lines.push(format!(
                "- 未连接的应用（现在用不了，请用户到「应用」页面重新连接）：{}",
                off.iter().map(|n| label(n)).collect::<Vec<_>>().join(", ")
            ));
        }
        lines.join("\n")
    }

    pub async fn dispatch(self: &Arc<Self>, d: Dispatch) -> Arc<Task> {
        let cid = d.chat_id.unwrap_or_else(|| self.chat_id());
        let mut meta = json!({"kind": "dispatch", "mode": d.mode, "status": "running"});
        if let Some(actor) = &d.team_actor {
            meta["team_actor"] = json!(actor);
        }
        if let Some(h) = &d.handoff {
            meta["handoff_to"] = json!(h.to);
        }
        if let Some(r) = &d.reply {
            meta["reply_to"] = json!(r.bot);
        }
        if let Some(m) = &d.mac {
            meta["mac"] = m["name"].clone();
        }
        let label = if d.label.is_empty() { String::new() } else { format!("{} ", d.label) };
        // 归卡（看板）：派发消息的 meta 带 need_id
        let need_id = d.need.as_ref().and_then(|r| board::pick(self.bot_id, r));
        if let Some(n) = need_id {
            meta["need_id"] = json!(n);
        }
        let tid = self.add("task", &format!("[任务已派发] {label}{}", d.goal), Some(cid), meta);
        let mut notes = d.notes;
        if let Some(n) = need_id {
            board::link_task(n, tid);
            // 项目的简介和目录接在任务交代后面
            notes.push_str(&board::notes_for(tid));
        }
        let store = d.mode.is_empty() || d.mode == "single";
        let task = Task::new(NewTask {
            id: tid,
            goal: d.goal,
            mode: d.mode,
            bot_id: self.bot_id,
            chat_id: cid,
            approval_chat_id: self.chat_id(),
            background: d.background,
            handoff: d.handoff,
            reply: d.reply,
            depth: d.depth,
            quiet_ok: d.quiet_ok,
            notes,
            mac: d.mac.as_ref().and_then(|m| m["id"].as_i64()).unwrap_or(0),
            mac_name: d.mac.as_ref().map(|m| py::str_of(&m["name"])).unwrap_or_default(),
            round: 1,
            store,
            team_actor: d.team_actor,
            ..Default::default()
        });
        if let Some(f) = d.on_done {
            *task.on_done.lock() = Some(f);
        }
        taskstore::create(&task, d.mac.as_ref());
        self.start(task.clone());
        task
    }

    /// 让一个建好的任务跑起来（新派的、接着做的、重启后恢复的）
    pub fn start(self: &Arc<Self>, task: Arc<Task>) {
        TASKS.lock().insert(task.id, task.clone());
        let me = self.clone();
        let t2 = task.clone();
        let fut: BoxFuture<'static, ()> = Box::pin(async move { me.run(t2).await });
        tokio::spawn(fut);
        self.emit(json!({"type": "task", "task": task.public()}), Some(task.chat_id));
        board::task_changed(task.id);
    }

    fn routine_list(&self) -> String {
        let rs: Vec<String> = routines::list_for(Some(self.bot_id))
            .iter()
            .map(|r| {
                format!(
                    "- #{} {}「{}」（{}{}）",
                    py::str_of(&r["id"]),
                    routines::noun(r),
                    py::str_of(&r["name"]),
                    routines::describe(&r["trigger"], Some("zh")),
                    if py::truthy(&r["enabled"]) { "" } else { "，已暂停" }
                )
            })
            .collect();
        if rs.is_empty() { "暂无".into() } else { rs.join("\n") }
    }

    fn task_list(&self) -> String {
        let live = self.tasks();
        let mut rs: Vec<String> = live
            .iter()
            .map(|t| {
                let waiting = t.waiting_kind();
                let s = t.st.lock();
                let state = match waiting.as_deref() {
                    Some("question") => "等用户回答".to_string(),
                    Some(_) => "等待确认".to_string(),
                    None => s.status.clone(),
                };
                let more = if s.status != "running" && t.store { taskstore::CAN_TELL } else { "" };
                format!("#{} [{state}] {} 步数={} {}{more}", t.id, t.mode, s.steps, py::head(&t.goal, 50))
            })
            .collect();
        let ids: Vec<i64> = live.iter().map(|t| t.id).collect();
        rs.extend(taskstore::recent_lines(self.bot_id, &ids));
        if rs.is_empty() { "暂无任务".into() } else { rs.join("\n") }
    }

    /// 状态里的看板：项目列表和进行中的卡（board::state_block），加上这个对话里进行中的卡所属项目的记忆
    fn board_block(&self, chat_id: i64) -> String {
        let mut parts = vec![];
        let b = board::state_block(self.bot_id);
        if !b.is_empty() {
            parts.push(format!("看板（用户提的每件事一张卡；派任务时用 need_id 归到已有的卡，改卡用 update_need）：\n{b}"));
        }
        for p in board::chat_projects(chat_id) {
            let lines = memories::project_lines(p);
            if !lines.is_empty() {
                parts.push(format!(
                    "项目 {}的记忆（这个对话里有它进行中的卡；#后面是编号，只和这个项目有关的事 remember 时写 project）：\n{lines}",
                    board::project_label(p).unwrap_or_default()
                ));
            }
        }
        if parts.is_empty() { String::new() } else { format!("\n\n{}", parts.join("\n\n")) }
    }

    async fn use_mac(&self, task: &Arc<Task>) -> String {
        crate::computer::use_mac(task).await
    }

    async fn run(self: Arc<Self>, task: Arc<Task>) {
        let token = task.cancel.clone();
        let t2 = task.clone();
        let me = self.clone();
        let work = async move {
            if t2.mac != 0 {
                let why = me.use_mac(&t2).await;
                if !why.is_empty() {
                    return Ok::<Option<String>, anyhow::Error>(Some(why));
                }
            }
            let goal = format!("{}{}", t2.goal, t2.notes);
            let r = if t2.mode == "heavy" {
                worker::run_heavy(t2.clone()).await
            } else {
                worker::run_worker(t2.clone(), goal, String::new()).await
            };
            r.map(|s| {
                t2.st.lock().result = s;
                None
            })
        };
        let work = crate::computer::with_task_pc(work);
        let outcome = tokio::select! {
            r = work => Some(r),
            _ = token.cancelled() => None,
        };
        match outcome {
            None => {
                // 取消了：cancel() 已经标好状态、记好消息
                let asked = task.status() == "cancelled";
                task.st.lock().status = "cancelled".into();
                let (h, reply) = {
                    let s = task.st.lock();
                    (s.handoff.clone(), s.reply.clone())
                };
                if let Some(h) = h {
                    groups::unexpect(task.chat_id, h.to);
                }
                if reply.is_some() && asked {
                    tokio::spawn(dm::after_task(task.clone()));
                }
                taskstore::finished(&task, "cancelled");
                board::task_changed(task.id); // 看板：重新算列，等它的卡可能开始
                let _ = taskstore::doubt_note(&task); // 取消了没有结果可注明：了结的标成注明过，没了结的接着带
                self.done(&task).await;
                taskstore::after_round(&task);
                return;
            }
            Some(Ok(Some(why))) => {
                let mut s = task.st.lock();
                s.status = "failed".into();
                s.result = why;
            }
            Some(Ok(None)) => {
                task.st.lock().status = "done".into();
                if !task.background {
                    memories::log_work(self.bot_id, task.id, &task.goal);
                }
            }
            Some(Err(e)) if e.downcast_ref::<taskstore::Parked>().is_some() => {
                // 停服务时停在了步与步之间：状态留着 running，启动后接着做
                task.parked.store(true, std::sync::atomic::Ordering::SeqCst);
                return;
            }
            Some(Err(e)) => {
                let mut s = task.st.lock();
                s.status = "failed".into();
                s.result = t!("任务失败：{error}", error = providers::brief(&e));
            }
        }
        let note = taskstore::doubt_note(&task);
        if !note.is_empty() {
            task.st.lock().result.push_str(&note);
        }
        let (status, result, started, steps) = {
            let s = task.st.lock();
            (s.status.clone(), s.result.clone(), s.started, s.steps)
        };
        if status != "done" {
            taskstore::keep_open_steps(&task); // 还开着的工具步：重试、接着做时照“说不准”处理
        }
        tasklog::close(&task, &status, if status == "failed" { &result } else { "" });
        let elapsed = py::round0(py::now() - started);
        if status == "done" && task.quiet_ok && routines::is_quiet(&result) {
            task.st.lock().quiet = true;
            memory::update_meta(task.id, &json!({"status": "done", "quiet": true, "elapsed": elapsed, "steps": steps}));
            self.emit(json!({"type": "task", "task": task.public()}), Some(task.chat_id));
            taskstore::finished(&task, "done");
            board::task_changed(task.id); // 看板：重新算列，等它的卡可能开始
            self.done(&task).await;
            taskstore::after_round(&task);
            return;
        }
        memory::update_meta(task.id, &json!({"status": status, "elapsed": elapsed, "steps": steps}));
        let mut meta = json!({"kind": "result", "task_id": task.id, "status": status, "elapsed": py::round0(py::now() - started), "round": task.round});
        let files = task.files.lock().clone();
        if !files.is_empty() {
            meta["attachments"] = json!(files);
        }
        let apps = task.apps.lock().clone();
        if !apps.is_empty() {
            meta["apps"] = json!(apps);
        }
        // 在讨论串里回复过这个任务的，结果发进讨论串
        let result_chat = task.st.lock().result_chat.unwrap_or(task.chat_id);
        // 群审批策略「总是执行」的汇总：本任务被自动放行的操作次数，随结果卡一并可见（R3.3）
        let auto_ok = approvals::take_auto_approved(&task.id_value());
        // 任务成本（R3.2）：本次任务累计的模型花费；团队群在花费超阈值时多一条提醒
        let cost = memory::task_cost(task.id);
        let cost_note = if cost > 0.01 { format!("（模型花费 {cost:.2}）") } else { String::new() };
        self.add("task", &format!("[任务 #{} 结果]{cost_note}\n{result}", task.id), Some(result_chat), meta);
        if let Some(chat) = bots::chat(task.chat_id).filter(|c| c["kind"] == "group" && crate::team::enabled(c)) {
            let warn_at = config::get_f64("limits.team_task_cost_warn", 5.0);
            if cost >= warn_at {
                groups::note(
                    task.chat_id,
                    &t!("💰 任务 #{id} 已消耗模型花费 {cost:.2}（超过提醒阈值 {warn:.2}），继续加任务前请留意预算。", id = task.id, cost = cost, warn = warn_at),
                );
            }
            let _ = chat;
        }
        if auto_ok > 0
            && let Some(chat) = bots::chat(task.chat_id).filter(|c| c["kind"] == "group" && crate::team::enabled(c))
        {
            let line = if status == "done" {
                t!("本任务按群策略「总是执行」自动放行了 {n} 项需要确认的操作。", n = auto_ok)
            } else {
                t!("本任务按群策略「总是执行」自动放行过 {n} 项操作后失败/中止。", n = auto_ok)
            };
            groups::note(task.chat_id, &line);
        }
        self.emit(json!({"type": "task", "task": task.public()}), Some(task.chat_id));
        registry::fire("task_done", json!({"task": task.public(), "bot": self.bot(), "result": result}));
        let (h, reply) = {
            let s = task.st.lock();
            (s.handoff.is_some(), s.reply.is_some())
        };
        if h {
            tokio::spawn(groups::after_task(task.clone()));
        }
        if reply {
            tokio::spawn(dm::after_task(task.clone()));
        }
        taskstore::finished(&task, &status);
        board::task_changed(task.id); // 看板：重新算列，等它的卡可能开始
        self.done(&task).await;
        taskstore::after_round(&task);
    }

    async fn done(&self, task: &Arc<Task>) {
        approvals::end_task(task.id);
        let f = task.on_done.lock().take();
        if let Some(f) = f {
            f(task.clone()).await;
        }
    }

    pub fn cancel(&self, tid: i64, reason: &str) -> String {
        let Some(t) = self.tasks().into_iter().find(|t| t.id == tid).filter(|t| t.status() == "running") else {
            return t!("任务 #{id} 不在运行中", id = tid);
        };
        approvals::cancel_for_task(tid);
        let result = t!("已取消：{reason}", reason = reason);
        let (started, steps) = {
            let mut s = t.st.lock();
            s.status = "cancelled".into();
            s.result = result.clone();
            (s.started, s.steps)
        };
        t.cancel.cancel();
        memory::update_meta(tid, &json!({"status": "cancelled", "elapsed": py::round0(py::now() - started), "steps": steps}));
        taskstore::keep_open_steps(&t); // 停下时正在执行的写操作：重试、接着做时照“说不准”处理
        tasklog::close(&t, "cancelled", &result);
        self.add(
            "task",
            &t!("[任务 #{id} 已取消：{reason}]", id = tid, reason = reason),
            Some(t.chat_id),
            json!({"kind": "cancel", "task_id": tid}),
        );
        self.emit(json!({"type": "task", "task": t.public()}), Some(t.chat_id));
        board::task_changed(tid);
        t!("已取消 #{id}", id = tid)
    }
}

#[derive(Default)]
pub struct Dispatch {
    pub goal: String,
    pub mode: String,
    pub background: bool,
    pub on_done: Option<crate::task::OnDone>,
    pub label: String,
    pub chat_id: Option<i64>,
    pub handoff: Option<Handoff>,
    pub reply: Option<crate::task::Reply>,
    pub depth: i64,
    pub quiet_ok: bool,
    pub notes: String,
    pub mac: Option<Value>,
    /// 归到哪张卡（看板）：None 是不归卡（不是用户提的事）
    pub need: Option<board::NeedReq>,
    /// 团队子代理身份（sub:<成员 id>/sub-N）；普通派发为空
    pub team_actor: Option<String>,
}

/// dispatch 的 mac：按名字找用户登记过的 Mac
fn pick_mac(name: &str) -> (Option<Value>, String) {
    if security::demo() {
        return (None, "没派发：演示服务器上不能把任务派到用户的 Mac".into());
    }
    crate::computer::pick_mac(name)
}
