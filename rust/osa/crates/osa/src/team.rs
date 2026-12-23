//! 群聊团队协作（常驻团队）：
//! - 群设置里存 team_enabled（团队模式开关）与 team_workspace（群级共享工作区，启用时默认取协调者当前工作区，之后独立保存）；
//! - 成员（入群关系，不是新建 Agent）通过 team_* 工具读写任务板；
//! - 任务板的唯一权威在 IDE 侧，本模块只做参数整备、群身份校验与桥转发，不在本地持久化任务状态；
//! - 成员通信控制面（照 DSH Agent Teams 语义，落在同一个群消息流里，用户可见）：
//!     * inbox：定向留言（send_message）进目标成员的收件箱（持久化在 team_inbox 表），
//!       被叫醒时作为消息记录进入会话、轮次结束时自动置为已读；
//!     * wait_agent：等待自己的收件箱出现未读消息（短超时轮询），或等待指定任务/成员完成；
//!     * interrupt_agent：协调者中止成员的当前轮次（只允许协调者）；
//!     * list_agents：成员花名册与状态。
//! - 桥不可用时明确报错，不退回本地任务板。

use crate::ide_bridge;
use crate::{bots, groups, py, registry, server};
use rusqlite::params;
use serde_json::{Value, json};

/// 群级团队开关的字段名（chats 表列）
const COL_ENABLED: &str = "team_enabled";
/// 群级共享工作区路径的字段名
const COL_WORKSPACE: &str = "team_workspace";
/// 桥动作：任务板读写
const ACTIONS: [&str; 4] = ["team.list", "team.get", "team.update", "team.snapshot"];
/// 桥动作：收件箱读写
const INBOX_ACTIONS: [&str; 3] = ["team.inbox.list", "team.inbox.send", "team.inbox.ack"];

/// 增量加列（老库升级）与团队收件箱表
pub fn migrate() {
    let cols = crate::db::columns("chats");
    if !cols.iter().any(|c| c == COL_ENABLED) {
        crate::db::exec("alter table chats add column team_enabled integer not null default 0", []);
    }
    if !cols.iter().any(|c| c == COL_WORKSPACE) {
        crate::db::exec("alter table chats add column team_workspace text not null default ''", []);
    }
    crate::db::batch(
        "create table if not exists team_inbox(
            id integer primary key autoincrement,
            chat_id integer not null,
            from_bot integer not null,
            to_bot integer not null,
            body text not null,
            created real not null,
            delivered integer not null default 0,
            read integer not null default 0
        )",
    );
    crate::db::exec(
        "create index if not exists team_inbox_to on team_inbox(chat_id, to_bot, read)",
        [],
    );
}

/// 一个群是否开启了团队模式
pub fn enabled(chat: &Value) -> bool {
    py::truthy(&chat[COL_ENABLED])
}

/// 群级共享工作区（可能为空串）
pub fn workspace(chat: &Value) -> String {
    chat[COL_WORKSPACE].as_str().unwrap_or("").trim().to_string()
}

/// 规范化并校验工作区路径：必须是存在的目录；空串表示清空
pub fn clean_workspace(raw: &str) -> Result<String, String> {
    let s = raw.trim();
    if s.is_empty() {
        return Ok(String::new());
    }
    let p = bots::normalize_path(s);
    let path = std::path::Path::new(&p);
    if !path.is_absolute() || !path.is_dir() {
        return Err(t!("工作区不存在或不是目录：{p}", p = p));
    }
    Ok(p)
}

/// 协调者当前绑定的第一个工作区（启用团队时的默认值）；没有则空串
fn lead_default_workspace(chat: &Value) -> String {
    let lead = chat["lead"].as_i64().unwrap_or(0);
    bots::get(lead)
        .and_then(|b| b["workspaces"].as_array().and_then(|a| a.first()).cloned())
        .and_then(|w| w["path"].as_str().map(String::from))
        .unwrap_or_default()
}

/// 设置群团队开关与共享工作区。
/// - enabled=true 且当前没有群工作区：默认预填协调者当前工作区；
/// - workspace 给了非空值：校验后保存；给了空值且 enabled=true 会保留现默认值，enabled=false 保留原值不清空；
/// - 成功后广播 chats 更新（前端群设置据此刷新）。
pub fn set_team(chat_id: i64, enabled_flag: bool, workspace_arg: Option<&str>) -> Result<Value, String> {
    let Some(chat) = bots::chat(chat_id).filter(|c| c["kind"] == "group" && !py::truthy(&c["parent"])) else {
        return Err(t!("没有这个群聊"));
    };
    let mut ws = workspace(&chat);
    if let Some(w) = workspace_arg {
        ws = clean_workspace(w)?;
    }
    if enabled_flag && ws.is_empty() {
        ws = lead_default_workspace(&chat);
    }
    crate::db::exec(
        "update chats set team_enabled=?, team_workspace=? where id=?",
        params![enabled_flag as i64, ws, chat_id],
    );
    let out = bots::chat(chat_id).unwrap_or(Value::Null);
    server::broadcast(json!({"type": "chats_changed"}));
    Ok(out)
}

/// 群内成员身份（owner 名称：协调者固定叫 lead，其余按 1-based 序号 member-1、member-2…）
/// 返回 (memberId, name, isLead, instructions) 列表；同一群内每个成员名字唯一且稳定，除非协调者变更
pub fn roster(chat: &Value) -> Vec<(i64, String, bool, String)> {
    let ids = bots::ids_of(chat);
    let lead = chat["lead"].as_i64().unwrap_or(0);
    let mut out = Vec::with_capacity(ids.len());
    let mut seq = 0usize;
    for id in &ids {
        let Some(b) = bots::get(*id) else { continue };
        let is_lead = *id == lead;
        let name = if is_lead {
            "lead".to_string()
        } else {
            seq += 1;
            format!("member-{seq}")
        };
        let instructions = py::head(b["instructions"].as_str().unwrap_or(""), 200);
        out.push((*id, name, is_lead, instructions));
    }
    out
}

/// 成员花名册快照：随每次桥调用携带，供 IDE 侧校验归属与展示 name
pub fn members_snapshot(chat: &Value) -> Value {
    let lead = chat["lead"].as_i64().unwrap_or(0);
    let list: Vec<Value> = roster(chat)
        .into_iter()
        .map(|(id, name, is_lead, instructions)| {
            json!({
                "id": id,
                "name": name,
                "isLead": is_lead,
                "instructions": instructions,
            })
        })
        .collect();
    json!({"leadId": lead, "members": list, "workspace": workspace(chat), "enabled": enabled(chat)})
}

/// 调桥：构造 teamId + 成员快照 + 动作入参；桥错误或未启用一律返回错误文本（不降级）
async fn bridge_call(chat_id: i64, actor_bot_id: i64, action: &str, payload: Value) -> Result<Value, String> {
    if !ide_bridge::available() {
        return Err(t!("团队任务板由 IDE 托管，当前 IDE 未连接；请打开 IDE 后再试"));
    }
    let Some(chat) = bots::chat(chat_id) else {
        return Err(t!("没有这个群聊"));
    };
    if !enabled(&chat) {
        return Err(t!("这个群还没开启团队模式"));
    }
    if !ACTIONS.contains(&action) && !INBOX_ACTIONS.contains(&action) {
        return Err(t!("未知的团队任务板操作：{a}", a = action));
    }
    let team_id = format!("sa-group:{chat_id}");
    let env = json!({
        "teamId": team_id,
        "actorId": actor_bot_id,
        "roster": members_snapshot(&chat),
        "payload": payload,
    });
    let r = ide_bridge::bridge_action(action, json!([env])).await?;
    if py::truthy(&r["ok"]) {
        Ok(r)
    } else {
        let e = py::str_of(&r["error"]);
        Err(if e.is_empty() { t!("团队任务板操作失败") } else { e })
    }
}

/// 注册 router 可用的团队工具（仅群聊且开启团队模式时提供）
pub fn register_tools(ctx: &registry::Context) {
    // 判断当前环境是否处于开启团队的群聊
    fn is_team_group(env: &Value) -> bool {
        env["team"].as_bool().unwrap_or(false)
    }
    // 工具名必须与 assets/schemas.json 的 function.name 完全一致（模型看到的名字就是调用名）
    let all = [
        "team_task_create",
        "team_task_list",
        "team_task_get",
        "team_task_update",
        "team_snapshot",
        "send_message",
        "list_agents",
        "wait_agent",
        "interrupt_agent",
    ];
    for name in all {
        let schema = crate::assets::schemas()[name].clone();
        let run: registry::RunFn = std::sync::Arc::new(move |call| Box::pin(run_team_tool(call, name)));
        let tool = registry::Tool {
            when: Some(is_team_group),
            ..registry::Tool::new(name, schema, run)
        };
        if let Err(e) = ctx.tool(tool) {
            tracing::warn!("注册团队工具 {name} 失败：{e}");
        }
    }
}

/// 执行一次团队工具调用（任务板 / 收件箱 / 等待 / 中断）
async fn run_team_tool(call: registry::Call, action: &str) -> registry::Out {
    let chat_id = call.chat_id;
    let bot_id = call.bot_id();
    let chat = bots::chat(chat_id);
    let Some(chat) = chat.filter(|c| c["kind"] == "group") else {
        return t!("团队任务板只能在群聊里使用").into();
    };
    if !enabled(&chat) {
        return t!("这个群还没开启团队模式").into();
    }
    let args = call.args.clone();
    match action {
        "send_message" => tool_send_message(&chat, bot_id, &args).await,
        "list_agents" => tool_list_agents(&chat, bot_id),
        "wait_agent" => tool_wait_agent(&chat, bot_id, &args).await,
        "interrupt_agent" => tool_interrupt_agent(&chat, bot_id, &args),
        "team_task_create" => {
            // 独立建任务工具：等价于 team_task_update{action:create}
            let mut a = translate_owner(&chat, bot_id, args);
            a["action"] = json!("create");
            let task_id = a["task_id"].as_str().map(String::from);
            match bridge_call(chat_id, bot_id, "team.update", a).await {
                Ok(v) => {
                    crate::router::mark_team_progress(chat_id, bot_id, task_id);
                    registry::Out::Text(compact_result(v))
                }
                Err(e) => registry::Out::Text(format!("团队任务板操作失败：{e}")),
            }
        }
        "team_task_list" | "team_task_get" | "team_task_update" | "team_snapshot" => {
            // 模型面名字 → 桥 action
            let bridge_action = match action {
                "team_task_list" => "team.list",
                "team_task_get" => "team.get",
                "team_task_update" => "team.update",
                _ => "team.snapshot",
            };
            // 把外界传的 owner（群内名称 / lead / member-N）翻译成本群成员的 Bot id，再交给桥
            let a = translate_owner(&chat, bot_id, args);
            let task_id = a["task_id"].as_str().map(String::from);
            match bridge_call(chat_id, bot_id, bridge_action, a).await {
                Ok(v) => {
                    if bridge_action == "team.update" {
                        crate::router::mark_team_progress(chat_id, bot_id, task_id);
                    }
                    registry::Out::Text(compact_result(v))
                }
                Err(e) => registry::Out::Text(format!("团队任务板操作失败：{e}")),
            }
        }
        _ => registry::Out::Text(format!("未知的团队工具：{action}")),
    }
}

/// 结果压成紧凑 JSON 文本（模型读的）
fn compact_result(v: Value) -> String {
    serde_json::to_string(&v).unwrap_or_else(|_| "{}".into())
}

/// 把工具参数里的名字 / 显示名解析成群成员：支持 lead、member-N、@真实名字、Bot id 数字串
fn resolve_member(chat: &Value, key: &str) -> Option<(i64, String, bool)> {
    let k = key.trim().trim_start_matches('@').to_lowercase();
    if k.is_empty() {
        return None;
    }
    for (id, name, is_lead, _) in roster(chat) {
        if name.to_lowercase() == k
            || id.to_string() == k
            || bots::get(id)
                .and_then(|b| b["name"].as_str().map(|n| n.to_lowercase() == k))
                .unwrap_or(false)
        {
            return Some((id, name, is_lead));
        }
    }
    None
}

/// 把工具参数里的 owner 翻译成 Bot id：支持 lead、member-N、或真实名字；找不到保留原值让 IDE 侧报错
fn translate_owner(chat: &Value, actor_bot_id: i64, mut args: Value) -> Value {
    let _ = actor_bot_id;
    if let Some(owner) = args
        .get("owner")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        && let Some((id, _, _)) = resolve_member(chat, owner)
    {
        args["owner"] = json!(id.to_string());
    }
    args
}

/// 轮末自动汇报进度：本轮改过任务板（team_progress_task 有值）或刚开启团队时，查一次快照并把任务板摘要发成可见群消息
/// 不依赖模型复述，也不叫醒任何成员（DSH 语义：任务板变化不唤醒）。
pub async fn report_progress_after_turn(chat: &Value, bot_id: i64, changed_task: Option<&str>) {
    let chat_id = chat["id"].as_i64().unwrap_or(0);
    let Some(v) = bridge_call(chat_id, bot_id, "team.snapshot", json!({})).await.ok() else { return };
    let snap = &v["snapshot"];
    let tasks = snap["tasks"].as_array().cloned().unwrap_or_default();
    let total = tasks.len();
    let mut pending = 0;
    let mut doing = 0;
    let mut done = 0;
    let mut lines = Vec::new();
    for t in &tasks {
        let st = t["status"].as_str().unwrap_or("pending");
        match st {
            "completed" => done += 1,
            "in_progress" => doing += 1,
            _ => pending += 1,
        }
        let id = t["id"].as_str().unwrap_or("");
        let title = t["title"].as_str().unwrap_or("");
        let owner = t["owner"].as_str().unwrap_or("");
        let mark = match st {
            "completed" => "✓",
            "in_progress" => "▶",
            _ => "○",
        };
        let who = if owner.is_empty() { String::new() } else { format!(" @{owner}") };
        lines.push(format!("{mark} {id} {title}{who}"));
    }
    let head = if let Some(task_id) = changed_task {
        t!("任务板已更新（{id}）：待认领 {p} · 进行中 {d} · 已完成 {c}，共 {n} 项", id = task_id, p = pending, d = doing, c = done, n = total)
    } else {
        t!("任务板快照：待认领 {p} · 进行中 {d} · 已完成 {c}，共 {n} 项", p = pending, d = doing, c = done, n = total)
    };
    let text = if lines.is_empty() { head } else { format!("{head}\n{}", lines.join("\n")) };
    groups::note(chat_id, &text);
}
// ---------- 成员通信控制面（DSH Agent Teams 语义） ----------

/// 写一条收件箱记录（未读），返回 id
fn inbox_add(chat_id: i64, from_bot: i64, to_bot: i64, body: &str) -> i64 {
    crate::db::insert(
        "insert into team_inbox(chat_id, from_bot, to_bot, body, created) values(?,?,?,?,?)",
        params![chat_id, from_bot, to_bot, body, py::now()],
    )
}

/// 某成员未读收件箱条数
fn inbox_unread_count(chat_id: i64, bot_id: i64) -> i64 {
    crate::db::scalar_i64(
        "select count(*) from team_inbox where chat_id=? and to_bot=? and read=0",
        params![chat_id, bot_id],
    )
}

/// 取未读收件箱（按时间正序）
fn inbox_unread(chat_id: i64, bot_id: i64) -> Vec<Value> {
    crate::db::rows(
        "select id, from_bot, body, created from team_inbox where chat_id=? and to_bot=? and read=0 order by id",
        params![chat_id, bot_id],
    )
    .into_iter()
    .map(|r| json!({"id": r[0], "from": r[1], "body": r[2], "created": r[3]}))
    .collect()
}

/// 标记收件箱已读（传 ids 只标这些；不传则全部未读置读）
pub fn inbox_ack(chat_id: i64, bot_id: i64, ids: Option<&[i64]>) {
    match ids {
        Some(list) if !list.is_empty() => {
            for id in list {
                crate::db::exec(
                    "update team_inbox set read=1 where id=? and chat_id=? and to_bot=?",
                    params![id, chat_id, bot_id],
                );
            }
        }
        _ => {
            crate::db::exec(
                "update team_inbox set read=1 where chat_id=? and to_bot=? and read=0",
                params![chat_id, bot_id],
            );
        }
    }
}

/// 被叫醒的成员在本轮开始前消费收件箱：取未读、标已读，并作为可见消息发进群里
/// 返回本轮新增的未读条数（0=没有新留言）
pub fn deliver_inbox_to_group(chat_id: i64, bot_id: i64) -> usize {
    let items = inbox_unread(chat_id, bot_id);
    if items.is_empty() {
        return 0;
    }
    for it in &items {
        let from_id = it["from"].as_i64().unwrap_or(0);
        let from_name = bots::get(from_id)
            .map(|b| py::str_of(&b["name"]))
            .unwrap_or_else(|| t!("已删除的 Bot"));
        let body = it["body"].as_str().unwrap_or("");
        groups::note_pair(
            chat_id,
            bot_id,
            from_id,
            &t!("{from} 给 {to} 的留言：{body}", from = from_name, to = name_of(bot_id), body = body),
            json!({"kind": "team_message", "from": from_id, "to": bot_id}),
        );
    }
    inbox_ack(chat_id, bot_id, None);
    items.len()
}

/// 某个 Bot 的展示名
fn name_of(bot_id: i64) -> String {
    bots::get(bot_id).map(|b| py::str_of(&b["name"])).unwrap_or_else(|| t!("已删除的 Bot"))
}

/// send_message 工具：定向留言给群成员（进对方收件箱），并广播一条可见的协作记录
async fn tool_send_message(chat: &Value, from_bot: i64, args: &Value) -> registry::Out {
    let chat_id = chat["id"].as_i64().unwrap_or(0);
    let to_key = args["to"].as_str().unwrap_or("").trim().to_string();
    let body = args["message"].as_str().unwrap_or("").trim().to_string();
    if to_key.is_empty() || body.is_empty() {
        return "send_message 需要 to（成员名）和 message（留言内容）".into();
    }
    let Some((to_bot, to_name, _)) = resolve_member(chat, &to_key) else {
        return format!("群里没有叫 {to_key} 的成员").into();
    };
    if to_bot == from_bot {
        return "不能给自己发留言".into();
    }
    let id = inbox_add(chat_id, from_bot, to_bot, &body);
    groups::note_pair(
        chat_id,
        to_bot,
        from_bot,
        &t!("{from} 给 {to} 的留言：{body}", from = name_of(from_bot), to = name_of(to_bot), body = body),
        json!({"kind": "team_message", "from": from_bot, "to": to_bot, "inbox_id": id}),
    );
    format!("已发给 {to_name}（收件箱 #{id}）；对方下次被叫醒时会看到这条未读留言。").into()
}

/// list_agents 工具：花名册（名称/是否协调者/职责/未读留言数/是否在忙）
fn tool_list_agents(chat: &Value, self_bot: i64) -> registry::Out {
    let chat_id = chat["id"].as_i64().unwrap_or(0);
    let busy = crate::groups::busy_bots(chat_id);
    let agents: Vec<Value> = roster(chat)
        .into_iter()
        .map(|(id, name, is_lead, instructions)| {
            json!({
                "name": name,
                "bot": name_of(id),
                "isLead": is_lead,
                "instructions": instructions,
                "unread": inbox_unread_count(chat_id, id),
                "busy": busy.contains(&id),
                "isSelf": id == self_bot,
            })
        })
        .collect();
    let out = json!({"agents": agents});
    if crate::ide_bridge::available() {
        registry::Out::Text(compact_result(out))
    } else {
        registry::Out::Text(compact_result(out))
    }
}

/// wait_agent 工具：等待自己的收件箱出现未读消息，或等待某个任务/成员完成
/// args: { timeout_ms? (默认 20000，上限 60000), task_id?, agent? }
async fn tool_wait_agent(chat: &Value, self_bot: i64, args: &Value) -> registry::Out {
    let chat_id = chat["id"].as_i64().unwrap_or(0);
    let timeout_ms = args["timeout_ms"].as_u64().unwrap_or(20_000).clamp(1_000, 60_000);
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(timeout_ms);
    // 轮询间隔：先快后慢，避免空转占 CPU
    let mut wait_ms: u64 = 500;
    loop {
        // DSH 语义：只等自己的收件箱；有未读就立刻返回（也顺手把它们发到群里）。
        // 任务变化、成员空闲不会结束等待——需要谁行动要用 send_message 显式通知。
        let unread = inbox_unread_count(chat_id, self_bot);
        if unread > 0 {
            let n = deliver_inbox_to_group(chat_id, self_bot);
            return format!("收到 {n} 条新留言（已列在群里）。").into();
        }
        if std::time::Instant::now() >= deadline {
            return "等待超时：收件箱还没有新留言。任务板变化不会结束等待；需要谁行动就用 send_message 通知。".into();
        }
        tokio::time::sleep(std::time::Duration::from_millis(wait_ms)).await;
        wait_ms = (wait_ms * 2).min(3_000);
    }
}

/// interrupt_agent 工具：协调者中止指定成员的当前轮次（只允许 lead）
fn tool_interrupt_agent(chat: &Value, self_bot: i64, args: &Value) -> registry::Out {
    let chat_id = chat["id"].as_i64().unwrap_or(0);
    let lead = chat["lead"].as_i64().unwrap_or(0);
    if self_bot != lead {
        return "只有协调者（lead）可以使用 interrupt_agent".into();
    }
    let target_key = args["agent"].as_str().unwrap_or("").trim().to_string();
    if target_key.is_empty() {
        return "interrupt_agent 需要 agent（成员名）".into();
    }
    let Some((target_id, target_name, is_lead)) = resolve_member(chat, &target_key) else {
        return format!("群里没有叫 {target_key} 的成员").into();
    };
    if target_id == self_bot || is_lead {
        return "不能中断协调者自己".into();
    }
    let n = crate::groups::interrupt_member(chat_id, target_id);
    if n {
        groups::note(chat_id, &t!("协调者中止了 {name} 的当前轮次。", name = target_name));
        format!("已中止 {target_name} 的当前轮次；未认领的排队留言保留。").into()
    } else {
        format!("{target_name} 当前没有在执行的轮次。").into()
    }
}

/// 给模型的团队策略提示段（开启团队模式时拼进群聊系统提示）
pub fn policy_block(chat: &Value) -> String {
    if !enabled(chat) {
        return String::new();
    }
    let ws = workspace(chat);
    let ws_line = if ws.is_empty() {
        t!("本群没有设置共享工作区：需要写文件的任务无法认领，请先提醒用户到群设置里绑定工作区。")
    } else {
        t!("本群共享工作区：{w}。所有成员的写入都在这个目录下，write_scopes 用相对它的路径。", w = ws)
    };
    format!(
        "{} {}\n{}",
        t!("本群已开启团队模式，成员共享同一块任务板（由 IDE 托管，持久化），团队内用 lead / member-1… 称呼成员（list_agents 可查）。"),
        ws_line,
        t!("任务板流程：team_task_list 看板 → team_task_get 读详情 → team_task_update 认领（claim，带 expected_revision，成功后拿到新 revision）→ 干活 → complete；依赖没完成的 pending 任务不能认领。只有协调者能把任务重新分配给别人；其他成员自己认领就绪任务。写范围重叠只是提示不是锁。任务变化不会自动叫醒谁——需要谁行动就用 send_message 发留言（对方下次被叫醒时收到未读留言，群里也会出现一条留言记录），也可以用 handoff 马上交给它接着说。wait_agent 只等自己的收件箱新留言（任务完成不会结束等待）；只有协调者能 interrupt_agent 中止成员的当前轮次。"),
    )
}

/// 启动时注册工具（由 lib 调用一次）
pub fn install() -> Result<(), String> {
    let ctx = registry::Context::new("osa-team-tools");
    register_tools(&ctx);
    // 保留 ctx 到进程结束：dispose 才会撤销注册
    std::mem::forget(ctx);
    Ok(())
}

/// 删除群聊时同步清理（任务板在 IDE 侧，不在此处处理；收件箱随库表删除）
pub fn forget(chat_id: i64) {
    crate::db::exec("delete from team_inbox where chat_id=?", params![chat_id]);
    groups::forget(chat_id);
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::params;

    /// 独立临时数据目录（不碰真实 data/）
    fn setup() {
        static ONCE: std::sync::Once = std::sync::Once::new();
        ONCE.call_once(|| {
            let tmp = std::env::temp_dir().join("osa-team-test");
            let _ = std::fs::remove_dir_all(&tmp);
            std::fs::create_dir_all(tmp.join("data")).unwrap();
            let root = tmp.join("root");
            std::fs::create_dir_all(&root).unwrap();
            std::fs::write(root.join("config.yaml"), "providers: {}\nroles: {}\n").unwrap();
            std::fs::write(tmp.join("config.yaml"), "providers: {}\nroles: {}\n").unwrap();
            // SAFETY: 测试开头、还没有别的线程读环境变量（OSA_CONFIG 为相对 ROOT 的文件名）
            unsafe {
                std::env::set_var("OSA_ROOT", &tmp);
                std::env::set_var("OSA_DATA_DIR", tmp.join("data"));
                std::env::set_var("OSA_CONFIG", "config.yaml");
            }
            crate::memory::migrate();
            bots::migrate();
            migrate();
        });
    }

    /// 建一个 Bot
    fn make_bot(name: &str) -> i64 {
        crate::db::insert(
            "insert into bots(name, avatar, instructions, is_primary, created) values(?, '{}', ?, 0, 0)",
            params![name, format!("职责：{name}")],
        )
    }

    #[test]
    fn set_team_enables_and_inherits_lead_workspace() {
        setup();
        let lead = make_bot("协调员");
        let m2 = make_bot("成员二");
        let g = bots::create_group(&json!([lead, m2]), "开发小组", &json!(lead)).unwrap();
        let gid = g["id"].as_i64().unwrap();
        let ws = std::env::temp_dir().join("osa-team-test-ws");
        std::fs::create_dir_all(&ws).unwrap();
        bots::update(lead, &json!({"workspaces": [ws.to_string_lossy().to_string()]})).unwrap();
        let out = set_team(gid, true, None).unwrap();
        assert!(py::truthy(&out["team_enabled"]));
        assert_eq!(out["team_workspace"].as_str().unwrap(), bots::normalize_path(&ws.to_string_lossy()));
        let off = set_team(gid, false, None).unwrap();
        assert!(!py::truthy(&off["team_enabled"]));
        assert!(!off["team_workspace"].as_str().unwrap().is_empty());
    }

    #[test]
    fn set_team_rejects_missing_workspace_and_non_group() {
        setup();
        let lead = make_bot("协调员B");
        let m2 = make_bot("成员二B");
        let g = bots::create_group(&json!([lead, m2]), "开发小组B", &json!(lead)).unwrap();
        let gid = g["id"].as_i64().unwrap();
        let r = set_team(gid, true, Some("Z:\\__osa_no_such_dir__"));
        assert!(r.is_err());
        // 私聊不能被当作群组开启团队：先建一个 Bot 的私聊对话（kind=direct）
        let direct = crate::db::insert(
            "insert into chats(kind, title, bot_ids, updated) values('direct', ?, ?, 0)",
            rusqlite::params![t!("私聊测试B"), crate::py::dumps_u(&json!([m2]))],
        );
        assert!(set_team(direct, true, None).is_err());
    }

    #[test]
    fn roster_names_lead_and_members_stably() {
        setup();
        let lead = make_bot("协调员C");
        let a = make_bot("成员甲C");
        let b = make_bot("成员乙C");
        let g = bots::create_group(&json!([a, lead, b]), "开发小组C", &json!(lead)).unwrap();
        let names: Vec<String> = roster(&g).into_iter().map(|(_, n, _, _)| n).collect();
        assert!(names.contains(&"lead".to_string()));
        assert!(names.contains(&"member-1".to_string()));
        assert!(names.contains(&"member-2".to_string()));
        let snap = members_snapshot(&g);
        assert_eq!(snap["leadId"].as_i64(), Some(lead));
        assert!(snap["members"].as_array().unwrap().iter().any(|m| m["name"] == "lead" && m["isLead"] == true));
    }

    #[test]
    fn inbox_message_delivered_once_and_visible() {
        setup();
        let lead = make_bot("协调员D");
        let m2 = make_bot("成员二D");
        let g = bots::create_group(&json!([lead, m2]), "开发小组D", &json!(lead)).unwrap();
        let gid = g["id"].as_i64().unwrap();
        set_team(gid, true, None).unwrap();
        let id = inbox_add(gid, lead, m2, "请先跑一下测试");
        assert_eq!(inbox_unread_count(gid, m2), 1);
        // 交付一次：发到群里并置已读
        let n = deliver_inbox_to_group(gid, m2);
        assert_eq!(n, 1);
        assert_eq!(inbox_unread_count(gid, m2), 0);
        // 再交付不会重复
        assert_eq!(deliver_inbox_to_group(gid, m2), 0);
        let _ = id;
        let count = crate::db::scalar_i64("select count(*) from messages where chat_id=?", params![gid]);
        assert!(count >= 1);
    }

    #[test]
    fn resolve_member_by_alias_and_real_name() {
        setup();
        let lead = make_bot("协调员E");
        let m2 = make_bot("成员二E");
        let g = bots::create_group(&json!([lead, m2]), "开发小组E", &json!(lead)).unwrap();
        let r = resolve_member(&g, "member-1").expect("alias");
        assert_eq!(r.0, m2);
        let r2 = resolve_member(&g, "成员二E").expect("real name");
        assert_eq!(r2.0, m2);
        assert!(resolve_member(&g, "lead").unwrap().2);
    }

    #[tokio::test]
    async fn wait_agent_returns_immediately_with_unread_inbox() {
        setup();
        let lead = make_bot("协调员F");
        let m2 = make_bot("成员二F");
        let g = bots::create_group(&json!([lead, m2]), "开发小组F", &json!(lead)).unwrap();
        let gid = g["id"].as_i64().unwrap();
        set_team(gid, true, None).unwrap();
        inbox_add(gid, lead, m2, "有新任务");
        let started = std::time::Instant::now();
        let out = tool_wait_agent(&g, m2, &json!({"timeout_ms": 5000})).await;
        let registry::Out::Text(text) = out else { panic!("unexpected out") };
        assert!(text.contains("收到 1 条新留言"), "text={text}");
        assert!(started.elapsed().as_millis() < 1000, "should return quickly");
        assert_eq!(inbox_unread_count(gid, m2), 0);
    }

    #[tokio::test]
    async fn wait_agent_times_out_when_inbox_empty() {
        setup();
        let lead = make_bot("协调员G");
        let m2 = make_bot("成员二G");
        let g = bots::create_group(&json!([lead, m2]), "开发小组G", &json!(lead)).unwrap();
        let gid = g["id"].as_i64().unwrap();
        set_team(gid, true, None).unwrap();
        let started = std::time::Instant::now();
        let out = tool_wait_agent(&g, m2, &json!({"timeout_ms": 1000})).await;
        let registry::Out::Text(text) = out else { panic!("unexpected out") };
        assert!(text.contains("等待超时"), "text={text}");
        assert!(started.elapsed().as_millis() >= 900);
    }
}
