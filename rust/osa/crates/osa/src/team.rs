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

use crate::db::RowExt;
use crate::ide_bridge;
use crate::{approvals, bots, groups, py, registry, router, server};
use rusqlite::params;
use serde_json::{Value, json};

/// 群级团队开关的字段名（chats 表列）
const COL_ENABLED: &str = "team_enabled";
/// 群级共享工作区路径的字段名
const COL_WORKSPACE: &str = "team_workspace";
/// 群审批策略的字段名：ask（每次询问，默认）/ always（总是执行）/ never（总是拒绝）
const COL_APPROVAL: &str = "team_approval_mode";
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
    if !cols.iter().any(|c| c == COL_APPROVAL) {
        crate::db::exec("alter table chats add column team_approval_mode text not null default 'ask'", []);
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
    crate::db::exec("create index if not exists team_inbox_to on team_inbox(chat_id, to_bot, read)", []);
    crate::db::batch(
        "create table if not exists team_patrol(
            chat_id integer primary key,
            state text not null default '{}',
            last_run real not null default 0
        )",
    );
    // 子代理映射：Team Core 子任务编号（task-1）→ 派去执行的 osa 数字任务 id
    crate::db::batch(
        "create table if not exists team_task_map(
            team_task text primary key,
            osa_task integer,
            created real not null default 0
        )",
    );
}

/// 记一条子代理映射：Team Core 子任务编号（task-1）→ 派去执行的 osa 数字任务 id。
/// 同一子任务重派时覆盖旧映射；空编号或非法任务 id 不写。
pub fn map_subagent_task(team_task: &str, osa_task: i64) {
    let id = team_task.trim();
    if id.is_empty() || osa_task <= 0 {
        return;
    }
    crate::db::exec(
        "insert into team_task_map(team_task, osa_task, created) values(?, ?, ?)
        on conflict(team_task) do update set osa_task=excluded.osa_task, created=excluded.created",
        params![id, osa_task, py::now()],
    );
}

/// 查子代理映射：Team Core 子任务编号对应的 osa 数字任务 id；没派过子代理是 None
pub fn osa_task_of(team_task: &str) -> Option<i64> {
    crate::db::row("select osa_task from team_task_map where team_task=?", params![team_task.trim()])
        .and_then(|r| r.oi(0))
        .filter(|id| *id > 0)
}

/// 一个群是否开启了团队模式
pub fn enabled(chat: &Value) -> bool {
    py::truthy(&chat[COL_ENABLED])
}

/// 群级共享工作区（可能为空串）
pub fn workspace(chat: &Value) -> String {
    chat[COL_WORKSPACE].as_str().unwrap_or("").trim().to_string()
}

/// 群审批策略：ask（默认，弹卡片）/ always（团队任务自动放行）/ never（自动拒绝）
pub fn approval_mode(chat: &Value) -> String {
    let v = chat[COL_APPROVAL].as_str().unwrap_or("ask");
    if ["ask", "always", "never"].contains(&v) {
        v.to_string()
    } else {
        "ask".to_string()
    }
}

/// 设置群审批策略（非法值回落 ask）
pub fn set_approval_mode(chat_id: i64, mode: &str) -> Result<Value, String> {
    let mode = if ["ask", "always", "never"].contains(&mode) { mode } else { "ask" };
    let Some(chat) = bots::chat(chat_id).filter(|c| c["kind"] == "group") else {
        return Err(t!("没有这个群聊"));
    };
    crate::db::exec("update chats set team_approval_mode=? where id=?", params![mode, chat_id]);
    // 审计：策略变更留痕（R3.1）
    crate::audit::record("用户", "群审批策略变更", &format!("群 {chat_id} → {mode}"));
    server::broadcast(json!({"type": "chats_changed"}));
    Ok(bots::chat(chat_id).unwrap_or(chat))
}

/// 群聊文字直通审批：「允许 #12」「拒绝 #12」等卡片动作词 + 编号，群成员均可操作。
/// 命中且该编号确有 pending 卡片：resolve 并在群里落一条简短回执，返回 true（消息不再进调度）。
pub fn approval_direct(text: &str, chat_id: i64) -> bool {
    // 复用渠道层的动作词解析（允许/拒绝/总是允许…+ #编号）
    let Some((act, aid)) = crate::channels::word_cmd_public(text) else {
        return false;
    };
    // 只处理本群的卡片：审批的 origin 会话必须是这个群
    let Some(item) = approvals::PENDING.lock().get(&aid).filter(|p| p.tx.is_some()).map(|p| p.item.clone()) else {
        return false;
    };
    if item["origin_chat_id"].as_i64() != Some(chat_id) && item["chat_id"].as_i64() != Some(chat_id) {
        return false;
    }
    let scope = match act {
        "always" => Some("always"),
        "task" => Some("task"),
        _ => None,
    };
    let ok = ["ok", "always", "task"].contains(&act);
    let note = approvals::resolve(aid, ok, "", false, &Value::Null, scope, None);
    // 审计：群内直通的操作留痕（R3.1）
    crate::audit::record("群成员", if ok { "允许" } else { "拒绝" }, &format!("#{aid} {note}"));
    // 简短回执：防抢答与重复回复；失败原因随回执带出
    groups::note(chat_id, &t!("{act} #{aid}：{note}", act = if ok { t!("已允许") } else { t!("已拒绝") }, aid = aid, note = note));
    true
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

/// 群更新请求里的团队开关：显式布尔值优先；缺省或 null 时沿用当前值
/// （chat 的 team_enabled 是 JSON 布尔值，不能按整数取）
pub fn enabled_from_patch(patch: &Value, chat: &Value) -> bool {
    match patch.get("team_enabled") {
        Some(v) if !v.is_null() => py::truthy(v),
        _ => py::truthy(&chat["team_enabled"]),
    }
}

/// 协调者当前绑定的第一个工作区（启用团队时的默认值）；没有则空串
fn lead_default_workspace(chat: &Value) -> String {
    let lead = chat["lead"].as_i64().unwrap_or(0);
    bots::get(lead).and_then(|b| b["workspaces"].as_array().and_then(|a| a.first()).cloned()).and_then(|w| w["path"].as_str().map(String::from)).unwrap_or_default()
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
    crate::db::exec("update chats set team_enabled=?, team_workspace=? where id=?", params![enabled_flag as i64, ws, chat_id]);
    // 审计：团队开关/工作区变更留痕（R3.1）
    crate::audit::record(
        "用户",
        if enabled_flag { "开启团队" } else { "关闭团队" },
        &format!("群 {chat_id}，工作区 {ws}"),
    );
    // 团队开关/工作区变了：清掉巡检基线，避免拿旧任务板状态做变化比较
    crate::db::exec("delete from team_patrol where chat_id=?", params![chat_id]);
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
    json!({"leadId": lead, "members": list, "workspace": workspace(chat), "enabled": enabled(chat), "approvalMode": approval_mode(chat)})
}

/// 成员在其它群/后台的忙状态（R3.7）：A 群派了活，B 群调度员也能看见。
/// 返回 bot_id → true（其它群轮次忙或后台任务在跑）；只在有跨群忙时才有键。
pub fn cross_group_busy(chat: &Value, exclude_chat_id: i64) -> Value {
    let mut out = json!({});
    for id in bots::ids_of(chat) {
        // 其它群的轮次忙
        let cross_turn = {
            let busy = groups::busy_all();
            busy.iter().any(|(cid, set)| *cid != exclude_chat_id && *set == id)
        };
        // 后台任务在跑（其它会话；当前群自己的后台任务不算跨群）
        let cross_task = router::tasks()
            .into_iter()
            .any(|t| t.bot_id == id && t.status() == "running" && t.chat_id != exclude_chat_id);
        if cross_turn || cross_task {
            out[id.to_string()] = json!(true);
        }
    }
    out
}

/// 调桥：构造 teamId + 成员快照 + 动作入参；桥错误或未启用一律返回错误文本（不降级）。
/// actor 可以是成员 Bot id，也可以是 sub:<成员 id>/sub-N 这样的子代理身份路径。
async fn bridge_call_as(chat_id: i64, actor: &str, action: &str, payload: Value) -> Result<Value, String> {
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
        "actorId": actor,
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

/// 调桥（成员 Bot 身份）
async fn bridge_call(chat_id: i64, actor_bot_id: i64, action: &str, payload: Value) -> Result<Value, String> {
    bridge_call_as(chat_id, &actor_bot_id.to_string(), action, payload).await
}

/// 当前调用的团队身份：成员是 Bot id，子代理取 worker 环境里登记的 sub 路径。
fn actor_of(call: &registry::Call) -> String {
    call.env.get("team_actor").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(String::from).unwrap_or_else(|| call.bot_id().to_string())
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
        "team_spawn_subagent",
    ];
    for name in all {
        let schema = crate::assets::schemas()[name].clone();
        let run: registry::RunFn = std::sync::Arc::new(move |call| Box::pin(run_team_tool(call, name)));
        let tool = registry::Tool { when: Some(is_team_group), ..registry::Tool::new(name, schema, run) };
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
    let actor = actor_of(&call);
    // 子代理只在所属成员的任务树里干活：不能向成员发留言、等待或中断成员轮次
    if call.env.get("team_actor").and_then(Value::as_str).is_some() && matches!(action, "send_message" | "wait_agent" | "interrupt_agent") {
        return t!("子代理不能使用 {tool}；只处理自己的团队子任务，结果交给派生的成员汇总。", tool = action).into();
    }
    match action {
        "send_message" => tool_send_message(&chat, bot_id, &args).await,
        "list_agents" => tool_list_agents(&chat, bot_id),
        "wait_agent" => tool_wait_agent(&chat, bot_id, &args).await,
        "interrupt_agent" => tool_interrupt_agent(&chat, bot_id, &args),
        "team_spawn_subagent" => tool_spawn_subagent(&chat, &call, &actor, args).await,
        "team_task_create" => {
            // 独立建任务工具：等价于 team_task_update{action:create}
            let mut a = translate_owner(&chat, bot_id, args);
            a["action"] = json!("create");
            let task_id = a["task_id"].as_str().map(String::from);
            match bridge_call_as(chat_id, &actor, "team.update", a).await {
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
            match bridge_call_as(chat_id, &actor, bridge_action, a).await {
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

/// 子代理的任务路径：成员 `sub:<id>/sub-1`，嵌套时继续追加 `/sub-N`。
fn next_sub_actor(actor: &str, tasks: &[Value]) -> String {
    let prefix = if actor.starts_with("sub:") { format!("{actor}/sub-") } else { format!("sub:{actor}/sub-") };
    let mut max = 0u32;
    for task in tasks {
        let Some(rest) = task["owner"].as_str().and_then(|s| s.strip_prefix(&prefix)) else {
            continue;
        };
        if let Ok(n) = rest.parse::<u32>() {
            max = max.max(n);
        }
    }
    format!("{prefix}{}", max + 1)
}

/// 任务板里的 owner 是否就是当前 actor（成员名、Bot id 或子代理路径）。
fn actor_matches_owner(chat: &Value, actor: &str, owner: &str) -> bool {
    if actor == owner {
        return true;
    }
    let Ok(bot_id) = actor.parse::<i64>() else {
        return false;
    };
    roster(chat).into_iter().find(|(id, _, _, _)| *id == bot_id).is_some_and(|(id, name, _, _)| owner == name || owner == id.to_string())
        || bots::get(bot_id).is_some_and(|b| py::str_of(&b["name"]) == owner)
}

/// 子代理的系统提示段：限定它只在所属成员的任务树里工作。
pub fn subagent_prompt(actor: &str) -> String {
    t!(
        "你是团队成员派生的子代理（身份 {actor}）。你不是群花名册成员，不能 @ 其他成员、不能给其他成员发留言；只执行分给你的团队子任务。先用 team_task_get 读任务详情，再用 team_task_update 认领/完成自己的任务（带 expected_revision）；需要继续拆分时，只能在自己的任务下调用 team_spawn_subagent。完成后用中文向派生你的成员汇总：做了什么、验证结果、遗留风险。",
        actor = actor
    )
}

/// 把子任务的状态收尾：成功时未完成就由子代理补齐 complete；失败时释放回 pending 供上级决定。
async fn settle_child_task(chat_id: i64, child_actor: &str, task_id: &str, success: bool) -> Result<(), String> {
    let got = bridge_call_as(chat_id, child_actor, "team.get", json!({"task_id": task_id})).await?;
    let task = &got["task"];
    let status = task["status"].as_str().unwrap_or("");
    if !success {
        if status == "in_progress" {
            bridge_call_as(chat_id, child_actor, "team.update", json!({"action": "release", "task_id": task_id, "expected_revision": task["revision"]})).await?;
        }
        return Ok(());
    }
    if status == "completed" {
        return Ok(());
    }
    let mut revision = task["revision"].as_i64().unwrap_or(0);
    let mut status = status.to_string();
    if status == "pending" {
        let claimed = bridge_call_as(chat_id, child_actor, "team.update", json!({"action": "claim", "task_id": task_id, "expected_revision": revision})).await?;
        revision = claimed["task"]["revision"].as_i64().unwrap_or(revision + 1);
        status = "in_progress".into();
    }
    if status == "in_progress" {
        bridge_call_as(chat_id, child_actor, "team.update", json!({"action": "complete", "task_id": task_id, "expected_revision": revision})).await?;
    }
    Ok(())
}

/// team_spawn_subagent：成员在自己的任务下建一个子任务，派自己的子代理在独立循环里执行并等它交回结果。
async fn tool_spawn_subagent(chat: &Value, call: &registry::Call, actor: &str, args: Value) -> registry::Out {
    let chat_id = chat["id"].as_i64().unwrap_or(0);
    let parent_id = args["parent_task_id"].as_str().unwrap_or("").trim().to_string();
    let title = args["title"].as_str().unwrap_or("").trim().to_string();
    let detail = args["task"].as_str().unwrap_or("").trim().to_string();
    if parent_id.is_empty() || title.is_empty() || detail.is_empty() {
        return "team_spawn_subagent 需要 parent_task_id、title 和 task（完整任务说明）".into();
    }
    let parent = match bridge_call_as(chat_id, actor, "team.get", json!({"task_id": parent_id})).await {
        Ok(v) => v,
        Err(e) => return format!("子代理下派失败：{e}").into(),
    };
    let parent_task = &parent["task"];
    if parent_task["status"].as_str() != Some("in_progress") {
        return format!("父任务 {parent_id} 还没在进行中：请先认领父任务，再派子代理").into();
    }
    if !actor_matches_owner(chat, actor, parent_task["owner"].as_str().unwrap_or("")) {
        return format!("只能在自己负责的任务下派子代理：{parent_id} 的负责人不是当前身份").into();
    }
    let snap = match bridge_call_as(chat_id, actor, "team.snapshot", json!({})).await {
        Ok(v) => v,
        Err(e) => return format!("子代理下派失败：{e}").into(),
    };
    let tasks = snap["snapshot"]["tasks"].as_array().cloned().unwrap_or_default();
    let child_actor = next_sub_actor(actor, &tasks);
    let mut create = json!({
        "action": "create",
        "title": title,
        "detail": detail,
        "parent_task_id": parent_id,
        "owner": child_actor,
    });
    if args["write_scopes"].is_array() {
        create["write_scopes"] = args["write_scopes"].clone();
    }
    if args["depends_on"].is_array() {
        create["depends_on"] = args["depends_on"].clone();
    }
    let created = match bridge_call_as(chat_id, actor, "team.update", create).await {
        Ok(v) => v,
        Err(e) => return format!("子代理下派失败：{e}").into(),
    };
    let child_task_id = created["task"]["id"].as_str().unwrap_or("").to_string();
    let child_revision = created["task"]["revision"].as_i64().unwrap_or(1);
    if let Err(e) = bridge_call_as(chat_id, &child_actor, "team.update", json!({"action": "claim", "task_id": child_task_id, "expected_revision": child_revision})).await {
        return format!("子代理下派失败：子任务 {child_task_id} 认领失败：{e}").into();
    }
    let goal = format!(
        "你被派来执行团队子任务 {child_task_id}（父任务 {parent_id}）。\n任务标题：{title}\n\n任务详情：\n{detail}\n\n子任务已经由你认领（in_progress），不用再 claim。请先读任务板确认，再完成工作；完成时调用 team_task_update complete（带 expected_revision）。结束前用中文给出简明结果、验证与遗留风险。"
    );
    let task = crate::router::runtime(call.bot_id())
        .dispatch(crate::router::Dispatch { goal, mode: "single".into(), background: true, chat_id: Some(chat_id), team_actor: Some(child_actor.clone()), ..Default::default() })
        .await;
    // 记映射（子任务编号 → 子代理的 osa 任务 id）：任务板的展开详情靠它拉「子代理流水」
    map_subagent_task(&child_task_id, task.id);
    let timeout_s = crate::config::get_i64("limits.team_subagent_timeout_s", 1800).clamp(60, 7200);
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(timeout_s as u64);
    loop {
        let status = task.status();
        if status != "running" {
            let ok = status == "done";
            if let Err(e) = settle_child_task(chat_id, &child_actor, &child_task_id, ok).await {
                tracing::warn!("子代理 {child_actor} 的任务 {child_task_id} 收尾失败：{e}");
            }
            let result = task.st.lock().result.clone();
            crate::router::mark_team_progress(chat_id, call.bot_id(), Some(child_task_id.clone()));
            return if ok {
                format!("子代理 {child_actor} 已完成子任务 {child_task_id}（结果由你汇总）：\n{result}").into()
            } else {
                format!("子代理 {child_actor} 未完成子任务 {child_task_id}（{status}）：{result}").into()
            };
        }
        if std::time::Instant::now() >= deadline {
            let why = t!("团队子代理超过 {n} 秒未完成，已中止", n = timeout_s);
            let _ = crate::router::runtime(call.bot_id()).cancel(task.id, &why);
            let _ = settle_child_task(chat_id, &child_actor, &child_task_id, false).await;
            return format!("{why}；子任务 {child_task_id} 已释放，可稍后重试或改派").into();
        }
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    }
}

/// 巡检间隔（秒）；配置在 config.yaml 的 limits.team_patrol_interval_s，夹取到合理范围。
fn patrol_interval_s() -> i64 {
    crate::config::get_i64("limits.team_patrol_interval_s", 60).clamp(5, 3600)
}

/// 巡检判定进行中任务停滞的时长（秒）。
fn patrol_stall_s() -> i64 {
    crate::config::get_i64("limits.team_patrol_stall_s", 300).clamp(5, 86400)
}

/// 从 Task Core 任务里取巡检需要的稳定子集，并按编号排序。
fn patrol_compact(tasks: &[Value]) -> Vec<Value> {
    let mut out: Vec<Value> = tasks
        .iter()
        .filter(|t| !py::truthy(&t["deleted"]))
        .map(|t| {
            let mut item = json!({
                "id": t["id"],
                "title": t["title"],
                "status": t["status"],
                "owner": t["owner"],
                "revision": t["revision"],
                "updatedAt": t["updatedAt"],
                "dependsOn": t["dependsOn"].is_array().then(|| t["dependsOn"].clone()).unwrap_or(json!([])),
            });
            if t["parentTaskId"].is_string() {
                item["parentTaskId"] = t["parentTaskId"].clone();
            }
            item
        })
        .collect();
    out.sort_by(|a, b| a["id"].as_str().unwrap_or("").cmp(b["id"].as_str().unwrap_or("")));
    out
}

/// 读任务板异常：无主待认领、依赖阻塞、进行中停滞/接近停滞。
fn patrol_alerts(tasks: &[Value], now_ms: f64, stall_s: i64) -> Vec<String> {
    let mut by_id = std::collections::HashMap::new();
    for t in tasks {
        if let Some(id) = t["id"].as_str() {
            by_id.insert(id, t);
        }
    }
    let mut out = Vec::new();
    for t in tasks {
        let id = t["id"].as_str().unwrap_or("");
        let title = t["title"].as_str().unwrap_or("");
        let status = t["status"].as_str().unwrap_or("pending");
        let owner = t["owner"].as_str().unwrap_or("");
        if status == "pending" {
            let deps: Vec<String> = t["dependsOn"].as_array().map(|a| a.iter().map(py::str_of).collect()).unwrap_or_default();
            let blocked: Vec<String> = deps.into_iter().filter(|d| by_id.get(d.as_str()).is_none_or(|x| x["status"].as_str() != Some("completed"))).collect();
            if !blocked.is_empty() {
                out.push(format!("依赖阻塞：{id}「{title}」等待 {}", blocked.join("、")));
            } else if owner.is_empty() {
                out.push(format!("无主待认领：{id}「{title}」"));
            }
        } else if status == "in_progress" {
            let updated = t["updatedAt"].as_f64().unwrap_or(0.0);
            let idle = ((now_ms - updated) / 1000.0).max(0.0) as i64;
            if idle >= stall_s {
                out.push(format!("进行中停滞：{id}（{owner}）已 {idle} 秒未更新"));
            } else if idle * 4 >= stall_s * 3 {
                out.push(format!("接近停滞：{id}（{owner}）已 {idle} 秒未更新"));
            }
        }
    }
    out
}

/// 巡检告警的稳定指纹：去掉「已 N 秒未更新」这类逐轮增长的易变部分，
/// 只留类型与任务编号，用于跨轮次去重（同类告警只提醒一次，升级才再提醒）。
fn patrol_alert_key(alert: &str) -> String {
    let Some((kind, rest)) = alert.split_once('：') else {
        return alert.to_string();
    };
    let kind = match kind {
        "进行中停滞" => "停滞",
        "接近停滞" => "接近停滞",
        "无主待认领" => "无主",
        "依赖阻塞" => "阻塞",
        other => other,
    };
    // 任务编号是首个分隔段（「task-1（成员）…」「task-3「标题」…」）
    let id = rest.split(['（', '「', ' ']).next().unwrap_or(rest).trim().to_string();
    format!("{kind}:{id}")
}

/// 比较两次任务板子集，输出人可读的变化摘要。
fn patrol_diff(prev: &[Value], cur: &[Value]) -> Vec<String> {
    let mut old = std::collections::HashMap::new();
    for t in prev {
        if let Some(id) = t["id"].as_str() {
            old.insert(id.to_string(), t);
        }
    }
    let mut now_ids = std::collections::HashSet::new();
    let mut out = Vec::new();
    for t in cur {
        let id = t["id"].as_str().unwrap_or("");
        now_ids.insert(id.to_string());
        let title = t["title"].as_str().unwrap_or("");
        match old.get(id) {
            None => out.push(format!("新增 {id}「{title}」（{}，负责人 {}）", t["status"].as_str().unwrap_or("pending"), t["owner"].as_str().unwrap_or("无"))),
            Some(p) => {
                let ps = p["status"].as_str().unwrap_or("pending");
                let cs = t["status"].as_str().unwrap_or("pending");
                let po = p["owner"].as_str().unwrap_or("");
                let co = t["owner"].as_str().unwrap_or("");
                if ps != cs {
                    out.push(format!("状态变化：{id} {ps} → {cs}"));
                } else if po != co {
                    out.push(format!("负责人变化：{id} {} → {}", if po.is_empty() { "无" } else { po }, if co.is_empty() { "无" } else { co }));
                } else if p["revision"] != t["revision"] {
                    out.push(format!("任务更新：{id} revision {} → {}", p["revision"], t["revision"]));
                } else if p["title"] != t["title"] {
                    out.push(format!("标题变化：{id}「{}」→「{title}」", p["title"].as_str().unwrap_or("")));
                }
            }
        }
    }
    for t in prev {
        let id = t["id"].as_str().unwrap_or("");
        if !now_ids.contains(id) {
            out.push(format!("任务已删除或移出看板：{id}「{}」", t["title"].as_str().unwrap_or("")));
        }
    }
    out
}

/// 巡检输入文本：只列变化与异常，明确巡检不替调度员做决定。
fn patrol_prompt(changes: &[String], alerts: &[String]) -> String {
    let mut lines = vec!["【团队巡检】这是一条只读巡检提醒，巡检不会修改任务板。".to_string()];
    if !changes.is_empty() {
        lines.push("任务板变化：".into());
        lines.extend(changes.iter().take(10).map(|x| format!("- {x}")));
        if changes.len() > 10 {
            lines.push(format!("- ……还有 {} 项变化", changes.len() - 10));
        }
    }
    if !alerts.is_empty() {
        lines.push("需要关注：".into());
        lines.extend(alerts.iter().take(10).map(|x| format!("- {x}")));
        if alerts.len() > 10 {
            lines.push(format!("- ……还有 {} 项异常", alerts.len() - 10));
        }
    }
    lines.push("请由你（lead）判断：给成员发留言催办、改派，或继续观察；需要谁行动就用 send_message 或 handoff。".into());
    lines.join("\n")
}

/// 巡检并发去重：同一团队同一时刻只允许一个巡检轮次。
static PATROLLING: std::sync::LazyLock<parking_lot::Mutex<std::collections::HashSet<i64>>> = std::sync::LazyLock::new(Default::default);

/// 巡检去重守卫，任务结束或 panic 时自动释放团队。
struct PatrolGuard(i64);

impl Drop for PatrolGuard {
    fn drop(&mut self) {
        PATROLLING.lock().remove(&self.0);
    }
}

/// 构造一帧巡检状态广播（team_patrol）：前端巡检胶囊据此显示计数与明细。
fn patrol_frame(chat_id: i64, alerts: Vec<String>, checked_at_ms: f64, tasks: &[Value]) -> Value {
    // 三态计数与胶囊任务摘要：待认领/进行中/已完成 + 每个任务的一行状态（编号+状态+负责人）
    let mut pending = 0u32;
    let mut doing = 0u32;
    let mut done = 0u32;
    let mut lines: Vec<Value> = Vec::new();
    for t in tasks {
        match t["status"].as_str().unwrap_or("pending") {
            "completed" => done += 1,
            "in_progress" => doing += 1,
            _ => pending += 1,
        }
        lines.push(json!({
            "id": t["id"],
            "status": t["status"],
            "owner": t["owner"].as_str().unwrap_or(""),
            "title": t["title"],
        }));
    }
    json!({
        "type": "team_patrol",
        "chat_id": chat_id,
        "alerts": alerts,
        "checkedAt": checked_at_ms,
        "counts": {"pending": pending, "inProgress": doing, "completed": done},
        "tasks": lines,
    })
}

/// 检查一个团队：读任务板、算变化/异常、必要时唤醒 lead 做只读巡检判断。
async fn patrol_once(chat_id: i64) -> Result<(), String> {
    let Some(chat) = bots::chat(chat_id).filter(|c| c["kind"] == "group" && enabled(c)) else {
        return Ok(());
    };
    let lead_id = chat["lead"].as_i64().unwrap_or(0);
    if lead_id == 0 || !bots::ids_of(&chat).contains(&lead_id) {
        return Ok(());
    }
    let snap = bridge_call(chat_id, lead_id, "team.snapshot", json!({})).await?;
    let tasks = snap["snapshot"]["tasks"].as_array().cloned().unwrap_or_default();
    if !tasks.iter().any(|t| t["status"].as_str() != Some("completed")) {
        // 没有未完成任务时清空基线、只记检查时间：之后有新任务从新基线开始，且不会每个 tick 都查一次；
        // 同步广播一帧空告警，前端巡检胶囊据此归零
        server::broadcast(patrol_frame(chat_id, vec![], py::now() * 1000.0, &patrol_compact(&tasks)));
        crate::db::exec(
            "insert into team_patrol(chat_id, state, last_run) values(?,'{}',?)
             on conflict(chat_id) do update set state='{}', last_run=excluded.last_run",
            params![chat_id, py::now()],
        );
        return Ok(());
    }
    let cur = patrol_compact(&tasks);
    let now_ms = py::now() * 1000.0;
    let mut alerts = patrol_alerts(&cur, now_ms, patrol_stall_s());
    // 留言超时提醒并入巡检告警（有积压才追加，无额外开销）
    let stale = inbox_stale_alerts(chat_id, &chat);
    if !stale.is_empty() {
        alerts.extend(stale);
    }
    // info 每次检查结果都广播一帧巡检状态：前端群聊左上角的巡检胶囊据此显示计数与明细，
    // info 不再往对话流里写巡检记录（太占位置），lead 的巡检输入仍走收件箱语义唤醒。
    server::broadcast(patrol_frame(chat_id, alerts.clone(), now_ms, &cur));
    let prev_raw = crate::db::scalar("select state from team_patrol where chat_id=?", params![chat_id]);
    let prev: Option<Value> = prev_raw.as_str().and_then(|s| serde_json::from_str(s).ok());
    let prev_tasks = prev.as_ref().and_then(|v| v["tasks"].as_array().cloned()).unwrap_or_default();
    let prev_alerts: Vec<String> = prev.as_ref().and_then(|v| v["alerts"].as_array()).map(|a| a.iter().map(py::str_of).collect()).unwrap_or_default();
    let changes = if prev.is_some() { patrol_diff(&prev_tasks, &cur) } else { vec![] };
    // info 用稳定指纹去重：告警文本带「已 N 秒未更新」逐轮增长，直接比文本会每轮都判「变化」，
    // info 实测导致巡检每分钟重复打扰 lead、lead 轮次反复抢锁把成员饿死。同类告警只提醒一次。
    let alert_keys: Vec<String> = alerts.iter().map(|a| patrol_alert_key(a)).collect();
    let should_notify = !changes.is_empty() || (!alert_keys.is_empty() && alert_keys != prev_alerts);
    let state = json!({"tasks": cur, "alerts": alert_keys});
    // 先落盘状态与本次检查时间：即使 lead 本轮失败，也不会每个 tick 重复发同一条巡检
    crate::db::exec(
        "insert into team_patrol(chat_id, state, last_run) values(?,?,?)
         on conflict(chat_id) do update set state=excluded.state, last_run=excluded.last_run",
        params![chat_id, serde_json::to_string(&state).unwrap_or_else(|_| "{}".into()), py::now()],
    );
    if !should_notify {
        return Ok(());
    }
    let prompt = patrol_prompt(&changes, &alerts);
    let Some(chat) = bots::chat(chat_id).filter(|c| c["kind"] == "group" && enabled(c)) else {
        return Ok(());
    };
    if !bots::ids_of(&chat).contains(&lead_id) {
        return Ok(());
    }
    // info 巡检只提醒，不抢群调度锁：群锁可能被成员的长工具调用（如 IDE 委派）长期占用，
    // info 同步持锁等待会卡住巡检节拍（实测 last_run 冻结 40 分钟）。落盘已完成，这里把
    // info 「唤醒 lead」交给后台按 groups::wake 的锁序排队，巡检协程立即返回。
    // info 对话流里不再落巡检记录（改由前端巡检胶囊承载状态），lead 仍通过 woke=patrol 拿到输入。
    let turn = crate::dm::Turn { woke: Some(crate::dm::Woke { kind: "patrol".into(), from: 0, text: prompt.clone(), edited: vec![] }), ..Default::default() };
    tokio::spawn(groups::wake(chat_id, lead_id, turn));
    Ok(())
}

/// 调度员巡检后台循环：只提醒、不改任务；无未完成任务时不产生巡检输入。
pub async fn patrol_loop() {
    // 等启动握手与应用初始化稳定后再开始第一个巡检 tick
    tokio::time::sleep(std::time::Duration::from_secs(5)).await;
    loop {
        patrol_tick().await;
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
    }
}

/// 巡检调度的一轮 tick：按团队检查是否到期，并发去重后异步执行。
async fn patrol_tick() {
    if !ide_bridge::available() {
        return;
    }
    let now = py::now();
    let interval = patrol_interval_s() as f64;
    for chat in bots::list_chats() {
        if chat["kind"] != "group" || !enabled(&chat) {
            continue;
        }
        let chat_id = chat["id"].as_i64().unwrap_or(0);
        if chat_id == 0 {
            continue;
        }
        let last = crate::db::scalar("select last_run from team_patrol where chat_id=?", params![chat_id]).as_f64().unwrap_or(0.0);
        if now - last < interval {
            continue;
        }
        if !PATROLLING.lock().insert(chat_id) {
            continue;
        }
        tokio::spawn(async move {
            let _guard = PatrolGuard(chat_id);
            if let Err(e) = patrol_once(chat_id).await {
                tracing::warn!("团队巡检（群 {chat_id}）失败：{e}");
            }
        });
    }
}

/// 把工具参数里的名字 / 显示名解析成群成员：支持 lead、member-N、@真实名字、Bot id 数字串
fn resolve_member(chat: &Value, key: &str) -> Option<(i64, String, bool)> {
    let k = key.trim().trim_start_matches('@').to_lowercase();
    if k.is_empty() {
        return None;
    }
    for (id, name, is_lead, _) in roster(chat) {
        if name.to_lowercase() == k || id.to_string() == k || bots::get(id).and_then(|b| b["name"].as_str().map(|n| n.to_lowercase() == k)).unwrap_or(false) {
            return Some((id, name, is_lead));
        }
    }
    None
}

/// 把工具参数里的 owner 翻译成 Bot id：支持 lead、member-N、或真实名字；找不到保留原值让 IDE 侧报错
fn translate_owner(chat: &Value, actor_bot_id: i64, mut args: Value) -> Value {
    let _ = actor_bot_id;
    if let Some(owner) = args.get("owner").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty())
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
    let Some(v) = bridge_call(chat_id, bot_id, "team.snapshot", json!({})).await.ok() else {
        return;
    };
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
    crate::db::insert("insert into team_inbox(chat_id, from_bot, to_bot, body, created) values(?,?,?,?,?)", params![chat_id, from_bot, to_bot, body, py::now()])
}

/// 某成员未读收件箱条数
fn inbox_unread_count(chat_id: i64, bot_id: i64) -> i64 {
    crate::db::scalar_i64("select count(*) from team_inbox where chat_id=? and to_bot=? and read=0", params![chat_id, bot_id])
}

/// 取未读收件箱（按时间正序）
fn inbox_unread(chat_id: i64, bot_id: i64) -> Vec<Value> {
    crate::db::rows("select id, from_bot, body, created from team_inbox where chat_id=? and to_bot=? and read=0 order by id", params![chat_id, bot_id])
        .into_iter()
        .map(|r| json!({"id": r[0], "from": r[1], "body": r[2], "created": r[3]}))
        .collect()
}

/// 留言超时提醒（R3.4）：成员有超过 N 小时未投递的留言时，在群里提醒 lead 安排唤醒或改派。
/// 触发点挂在巡检 tick（每 5 秒巡一次调度、到期才真正检查），每群每轮最多提醒一次，避免刷屏。
pub fn inbox_stale_alerts(chat_id: i64, chat: &Value) -> Vec<String> {
    let hours = crate::config::get_i64("limits.team_inbox_stale_hours", 2).clamp(1, 72) as f64;
    let cutoff = py::now() - hours * 3600.0;
    let rows = crate::db::rows(
        "select to_bot, count(*) from team_inbox where chat_id=? and delivered=0 and read=0 and created<?
         group by to_bot order by to_bot",
        params![chat_id, cutoff],
    );
    let mut out = vec![];
    for r in rows {
        let to_id = r[0].as_i64().unwrap_or(0);
        let n = r[1].as_i64().unwrap_or(0);
        if n <= 0 || !bots::ids_of(chat).contains(&to_id) {
            continue;
        }
        let name = bots::get(to_id).map(|b| py::str_of(&b["name"])).unwrap_or_else(|| t!("已删除的成员"));
        out.push(t!("{name} 有 {n} 条留言超过 {h} 小时未投递（成员未被唤醒），请 send_message 催办或 handoff 处理", name = name, n = n, h = hours as i64));
    }
    out
}

/// 标记收件箱已读（传 ids 只标这些；不传则全部未读置读）
pub fn inbox_ack(chat_id: i64, bot_id: i64, ids: Option<&[i64]>) {
    match ids {
        Some(list) if !list.is_empty() => {
            for id in list {
                crate::db::exec("update team_inbox set read=1 where id=? and chat_id=? and to_bot=?", params![id, chat_id, bot_id]);
            }
        }
        _ => {
            crate::db::exec("update team_inbox set read=1 where chat_id=? and to_bot=? and read=0", params![chat_id, bot_id]);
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
        let from_name = bots::get(from_id).map(|b| py::str_of(&b["name"])).unwrap_or_else(|| t!("已删除的 Bot"));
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
    // 跨群忙状态（R3.7）：别的群在用这个成员或它在跑后台任务
    let cross = cross_group_busy(chat, chat_id);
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
                "crossBusy": py::truthy(&cross[id.to_string()]),
                "isSelf": id == self_bot,
            })
        })
        .collect();
    let out = json!({"agents": agents});
    if crate::ide_bridge::available() { registry::Out::Text(compact_result(out)) } else { registry::Out::Text(compact_result(out)) }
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
    let approval_line = match approval_mode(chat).as_str() {
        "always" => t!("本群审批策略是「总是执行」：成员干活需要确认的操作会自动放行，不需要向用户请示。"),
        "never" => t!("本群审批策略是「总是拒绝」：需要确认的操作会被自动拒绝，请安排不需要确认的做法，或提醒用户调整群设置。"),
        _ => t!("本群审批策略是「每次询问」：需要确认的操作会请用户确认。"),
    };
    let cross_line = t!("list_agents 的 crossBusy 表示该成员正在别的群或后台干活——派急活前先看负载，别把活压给忙的人。");
    format!(
        "{} {}\n{}\n{}\n{}",
        t!("本群已开启团队模式，成员共享同一块任务板（由 IDE 托管，持久化），团队内用 lead / member-1… 称呼成员（list_agents 可查）。"),
        ws_line,
        approval_line,
        cross_line,
        t!(
            "任务板流程：team_task_list 看板 → team_task_get 读详情 → team_task_update 认领（claim，带 expected_revision，成功后拿到新 revision）→ 干活 → complete；依赖没完成的 pending 任务不能认领。每个成员都是独立智能体，不是协调员的子代理：自己的任务自己做，也可按任务用 ide_delegate 或 team_spawn_subagent 下放。只有协调者能建顶层任务或把任务改派给别的成员；成员只在自己负责的任务下用 parent_task_id 建子任务，或用 team_spawn_subagent 派自己的子代理。子代理用 sub:<身份>/sub-N 记账，不进花名册、不能被 @，产出由所属成员汇总；嵌套最多 3 层。要转给平级成员时，用 send_message 给 lead 说清任务编号、原因和建议接手人，请求改派；需要立即处理就再 handoff 给 lead，由 lead 决定改派。写范围重叠只是提示不是锁。任务变化不会自动叫醒谁——需要谁行动就用 send_message 发留言（对方下次被叫醒时收到未读留言，群里也会出现一条留言记录），也可以用 handoff 马上交给它接着说。wait_agent 只等自己的收件箱新留言（任务完成不会结束等待）；只有协调者能 interrupt_agent 中止成员的当前轮次。"
        ),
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
    crate::db::exec("delete from team_patrol where chat_id=?", params![chat_id]);
    groups::forget(chat_id);
}

// ---------- 失败任务的群内一键改派 ----------

/// 校验「用户请求改派任务 #N」的前提：群是开启团队模式的团队群、任务存在且已终态（failed/cancelled）。
/// 校验通过返回 (结果文本, 协调者 bot id)；任何一条不满足都返回明确的错误文案。
pub fn reassign_check(chat_id: i64, task_id: i64) -> Result<(String, i64), String> {
    let Some(chat) = bots::chat(chat_id) else {
        return Err(t!("没有这个群聊"));
    };
    if chat["kind"] != "group" {
        return Err(t!("只在团队群可用"));
    }
    if !enabled(&chat) {
        return Err(t!("只在团队群可用"));
    }
    let lead_id = chat["lead"].as_i64().unwrap_or(0);
    if lead_id == 0 || !bots::ids_of(&chat).contains(&lead_id) {
        return Err(t!("群里没有调度员"));
    }
    let Some(r) = crate::db::row(
        "select content, meta from messages where id=? and role='task' and json_extract(meta, '$.kind')='result'",
        params![task_id],
    ) else {
        return Err(t!("没有这个任务"));
    };
    let status = r.j(1)["status"].as_str().unwrap_or("done").to_string();
    if status != "failed" && status != "cancelled" {
        return Err(t!("任务 #{id} 还没失败，不用改派", id = task_id));
    }
    let result = crate::tasklog::strip_result_prefix(&r.s(0));
    Ok((result, lead_id))
}

/// 落一条用户可见的改派留言（群里能看到用户请求了改派）；唤醒 lead 由调用方异步执行
pub fn reassign_note(chat_id: i64, task_id: i64) {
    groups::note(chat_id, &t!("用户请求改派任务 #{id}（原因见结果）", id = task_id));
}

/// 改派入口：校验 + 落留言 + 构造给 lead 的 agenda 唤醒帧；HTTP handler 只负责把它异步执行
pub fn reassign(chat_id: i64, task_id: i64) -> Result<Value, String> {
    let (result, lead_id) = reassign_check(chat_id, task_id)?;
    reassign_note(chat_id, task_id);
    let text = t!(
        "请安排改派任务 #{id}，失败原因：{why}",
        id = task_id,
        why = crate::py::head(result.trim(), 200)
    );
    let turn = crate::dm::Turn { woke: Some(crate::dm::Woke { kind: "agenda".into(), from: 0, text, edited: vec![] }), ..Default::default() };
    tokio::spawn(groups::wake(chat_id, lead_id, turn));
    Ok(json!({"ok": true, "chat_id": chat_id, "task_id": task_id}))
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
        crate::db::insert("insert into bots(name, avatar, instructions, is_primary, created) values(?, '{}', ?, 0, 0)", params![name, format!("职责：{name}")])
    }

    #[test]
    fn enabled_from_patch_keeps_current_bool_when_omitted() {
        // 当前已开启团队：只改工作区（不带 team_enabled）或显式 null 时都必须保持开启
        let on = json!({"team_enabled": true, "team_workspace": "D:\\work"});
        assert!(enabled_from_patch(&json!({}), &on));
        assert!(enabled_from_patch(&json!({"team_enabled": null}), &on));
        assert!(enabled_from_patch(&json!({"team_workspace": "D:\\new"}), &on));
        // 显式 false 才关闭；当前关闭时不带开关仍保持关闭
        assert!(!enabled_from_patch(&json!({"team_enabled": false}), &on));
        let off = json!({"team_enabled": false});
        assert!(!enabled_from_patch(&json!({"team_workspace": "D:\\new"}), &off));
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
        let direct =
            crate::db::insert("insert into chats(kind, title, bot_ids, updated) values('direct', ?, ?, 0)", rusqlite::params![t!("私聊测试B"), crate::py::dumps_u(&json!([m2]))]);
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

    #[test]
    fn subagent_actor_paths_increment_and_nest() {
        let tasks = vec![json!({"owner": "sub:12/sub-1"}), json!({"owner": "sub:12/sub-7"}), json!({"owner": "member-1"})];
        assert_eq!(next_sub_actor("12", &tasks), "sub:12/sub-8");
        let nested = vec![json!({"owner": "sub:12/sub-2/sub-1"}), json!({"owner": "sub:12/sub-2/sub-3"})];
        assert_eq!(next_sub_actor("sub:12/sub-2", &nested), "sub:12/sub-2/sub-4");
        assert!(actor_matches_owner(&json!({}), "sub:12/sub-1", "sub:12/sub-1"));
        assert!(!actor_matches_owner(&json!({}), "sub:12/sub-1", "sub:12/sub-2"));
    }

    #[test]
    fn subagent_tool_schema_and_prompt_are_wired() {
        let schema = &crate::assets::schemas()["team_spawn_subagent"];
        assert_eq!(schema["function"]["name"], "team_spawn_subagent");
        let required = schema["function"]["parameters"]["required"].as_array().unwrap();
        assert!(required.contains(&json!("parent_task_id")));
        assert!(required.contains(&json!("task")));
        let prompt = subagent_prompt("sub:12/sub-1");
        assert!(prompt.contains("sub:12/sub-1"));
        assert!(prompt.contains("不是群花名册成员"));
        assert!(prompt.contains("team_spawn_subagent"));
    }

    #[test]
    fn patrol_alerts_cover_unowned_blocked_and_stalled_tasks() {
        let now = 1_000_000_000.0;
        let tasks = vec![
            json!({"id": "task-1", "title": "待认领", "status": "pending", "owner": "", "dependsOn": [], "revision": 1, "updatedAt": now}),
            json!({"id": "task-2", "title": "依赖未完成", "status": "pending", "owner": "member-1", "dependsOn": ["task-1"], "revision": 1, "updatedAt": now}),
            json!({"id": "task-3", "title": "停滞", "status": "in_progress", "owner": "member-1", "dependsOn": [], "revision": 2, "updatedAt": now - 301_000.0}),
            json!({"id": "task-4", "title": "接近停滞", "status": "in_progress", "owner": "member-2", "dependsOn": [], "revision": 2, "updatedAt": now - 230_000.0}),
            json!({"id": "task-5", "title": "完成", "status": "completed", "owner": "member-2", "dependsOn": [], "revision": 3, "updatedAt": now}),
        ];
        let alerts = patrol_alerts(&tasks, now, 300);
        let text = alerts.join("\n");
        assert!(text.contains("无主待认领：task-1"), "{text}");
        assert!(text.contains("依赖阻塞：task-2"), "{text}");
        assert!(text.contains("进行中停滞：task-3"), "{text}");
        assert!(text.contains("接近停滞：task-4"), "{text}");
        assert!(!text.contains("task-5"), "{text}");
    }

    #[test]
    fn patrol_diff_and_prompt_describe_changes_without_mutations() {
        let prev = vec![
            json!({"id": "task-1", "title": "实现", "status": "pending", "owner": "", "dependsOn": [], "revision": 1, "updatedAt": 1.0}),
            json!({"id": "task-2", "title": "验证", "status": "completed", "owner": "member-1", "dependsOn": [], "revision": 3, "updatedAt": 1.0}),
        ];
        let cur = vec![
            json!({"id": "task-1", "title": "实现", "status": "in_progress", "owner": "member-1", "dependsOn": [], "revision": 2, "updatedAt": 2.0}),
            json!({"id": "task-3", "title": "补充", "status": "pending", "owner": "", "dependsOn": [], "revision": 1, "updatedAt": 2.0}),
        ];
        let changes = patrol_diff(&prev, &cur);
        let text = changes.join("\n");
        assert!(text.contains("状态变化：task-1 pending → in_progress"), "{text}");
        assert!(text.contains("新增 task-3"), "{text}");
        assert!(text.contains("任务已删除或移出看板：task-2"), "{text}");
        let prompt = patrol_prompt(&changes, &["无主待认领：task-3".to_string()]);
        assert!(prompt.contains("只读巡检提醒"), "{prompt}");
        assert!(prompt.contains("任务板变化"), "{prompt}");
        assert!(prompt.contains("需要关注"), "{prompt}");
        assert!(prompt.contains("send_message 或 handoff"), "{prompt}");
    }

    #[test]
    fn patrol_alert_key_is_stable_across_seconds_growth() {
        assert_eq!(patrol_alert_key("进行中停滞：task-1（member-2）已 2715 秒未更新"), "停滞:task-1");
        assert_eq!(patrol_alert_key("进行中停滞：task-1（member-2）已 3947 秒未更新"), "停滞:task-1");
        assert_eq!(patrol_alert_key("接近停滞：task-4（member-2）已 230 秒未更新"), "接近停滞:task-4");
        assert_eq!(patrol_alert_key("无主待认领：task-1「标题」"), "无主:task-1");
        assert_eq!(patrol_alert_key("依赖阻塞：task-3「整体验收」等待 task-1、task-2"), "阻塞:task-3");
        // 同类告警文本变了（秒数增长）但指纹不变 → 不重复提醒
        let a = patrol_alert_key("进行中停滞：task-1（member-2）已 100 秒未更新");
        let b = patrol_alert_key("进行中停滞：task-1（member-2）已 4000 秒未更新");
        assert_eq!(a, b);
        // 停滞升级（接近→停滞）指纹变化 → 再次提醒
        assert_ne!(patrol_alert_key("接近停滞：task-1（m）已 100 秒未更新"), patrol_alert_key("进行中停滞：task-1（m）已 400 秒未更新"));
    }

    #[test]
    fn patrol_frame_carries_type_chat_and_alerts() {
        let tasks = vec![
            json!({"id": "task-1", "title": "登录接口", "status": "in_progress", "owner": "member-1"}),
            json!({"id": "task-2", "title": "H5 页面", "status": "pending", "owner": "member-2"}),
            json!({"id": "task-3", "title": "验收", "status": "completed", "owner": "member-1"}),
        ];
        let frame = patrol_frame(4, vec!["停滞:task-1".to_string()], 1_800_000_000_000.0, &tasks);
        assert_eq!(frame["type"], "team_patrol");
        assert_eq!(frame["chat_id"], 4);
        assert_eq!(frame["alerts"][0], "停滞:task-1");
        assert_eq!(frame["checkedAt"], 1_800_000_000_000.0f64);
        // 三态计数
        assert_eq!(frame["counts"]["pending"], 1);
        assert_eq!(frame["counts"]["inProgress"], 1);
        assert_eq!(frame["counts"]["completed"], 1);
        // 任务摘要：编号/状态/负责人/标题都在
        assert_eq!(frame["tasks"].as_array().map(|a| a.len()), Some(3));
        assert_eq!(frame["tasks"][0]["id"], "task-1");
        assert_eq!(frame["tasks"][0]["owner"], "member-1");
        assert_eq!(frame["tasks"][2]["status"], "completed");
        // 空告警帧（胶囊归零用）结构一致
        let empty = patrol_frame(7, vec![], 0.0, &[]);
        assert_eq!(empty["type"], "team_patrol");
        assert_eq!(empty["alerts"].as_array().map(|a| a.len()), Some(0));
        assert_eq!(empty["counts"]["pending"], 0);
        assert_eq!(empty["tasks"].as_array().map(|a| a.len()), Some(0));
    }

    #[test]
    fn taskstore_persists_team_actor_for_resume() {
        setup();
        crate::taskstore::migrate();
        let task = crate::task::Task::new(crate::task::NewTask { id: 990_001, goal: "子代理任务".into(), team_actor: Some("sub:12/sub-1".into()), ..Default::default() });
        crate::taskstore::create(&task, None);
        let raw = crate::db::scalar("select args from task_runs where task_id=?", params![990_001]);
        let args: Value = serde_json::from_str(raw.as_str().unwrap_or("{}")).unwrap();
        assert_eq!(args["team_actor"].as_str(), Some("sub:12/sub-1"));
    }

    #[test]
    fn subagent_task_map_roundtrip_and_overwrite() {
        setup();
        // 没派过：查不到
        assert_eq!(osa_task_of("task-1"), None);
        // 写入后能查到
        map_subagent_task("task-1", 42);
        assert_eq!(osa_task_of("task-1"), Some(42));
        // 同一子任务重派：覆盖旧映射
        map_subagent_task("task-1", 43);
        assert_eq!(osa_task_of("task-1"), Some(43));
        // 编号两边空白与非法 id 不入库
        map_subagent_task("  task-2  ", 7);
        assert_eq!(osa_task_of("task-2"), Some(7));
        map_subagent_task("", 9);
        map_subagent_task("task-3", 0);
        map_subagent_task("task-3", -5);
        assert_eq!(osa_task_of("task-3"), None);
        assert_eq!(osa_task_of("  "), None);
        // created 落了时间
        assert!(crate::db::scalar_i64("select count(*) from team_task_map where created > 0", params![]) > 0);
    }

    #[test]
    fn approval_mode_persists_and_rejects_bad_values() {
        setup();
        let lead = make_bot("审批员");
        let m2 = make_bot("审批员B");
        let g = bots::create_group(&json!([lead, m2]), "审批小组", &json!(lead)).unwrap();
        let gid = g["id"].as_i64().unwrap();
        // 默认 ask
        assert_eq!(approval_mode(&bots::chat(gid).unwrap()), "ask");
        // 合法值落盘并广播后可读回
        set_approval_mode(gid, "always").unwrap();
        assert_eq!(approval_mode(&bots::chat(gid).unwrap()), "always");
        set_approval_mode(gid, "never").unwrap();
        assert_eq!(approval_mode(&bots::chat(gid).unwrap()), "never");
        // 非法值回落 ask
        set_approval_mode(gid, "yolo").unwrap();
        assert_eq!(approval_mode(&bots::chat(gid).unwrap()), "ask");
        // 成员快照带策略（供策略提示与桥）
        set_approval_mode(gid, "always").unwrap();
        assert_eq!(members_snapshot(&bots::chat(gid).unwrap())["approvalMode"], "always");
    }

    #[tokio::test]
    async fn approval_direct_resolves_matching_card_and_posts_receipt() {
        setup();
        let lead = make_bot("直通员");
        let m2 = make_bot("直通员B");
        let g = bots::create_group(&json!([lead, m2]), "直通小组", &json!(lead)).unwrap();
        let gid = g["id"].as_i64().unwrap();
        // 伪造一张 pending 卡（origin 指向本群；带回传通道模拟真实卡片）
        let aid = 77_001;
        let (_tx, _rx) = tokio::sync::oneshot::channel::<(bool, String)>();
        approvals::PENDING.lock().insert(
            aid,
            approvals::Pending {
                item: json!({"id": aid, "kind": "approval", "chat_id": gid, "origin_chat_id": gid, "tool": "run_code"}),
                tx: Some(_tx),
                args: json!({}),
            },
        );
        // 非动作文本不拦截
        assert!(!approval_direct("帮我看下任务板", gid));
        // 别的群的编号不拦截
        assert!(!approval_direct("允许 #77002", gid));
        // 命中：resolve 成功、群里落回执
        assert!(approval_direct("允许 #77001", gid));
        assert!(!approvals::PENDING.lock().get(&aid).is_some_and(|p| p.tx.is_some()));
        let msgs = crate::db::rows("select content from messages where chat_id=?", params![gid]);
        use crate::db::RowExt;
        assert!(msgs.iter().any(|r| r.s(0).contains(&t!("已允许 #77001"))));
        // 再次回复同一编号：卡已不在 pending → 不拦截
        assert!(!approval_direct("允许 #77001", gid));
    }

    /// 伪造一条失败任务的结果消息（router::run 完成任务时的落库格式），返回消息 id
    fn seed_failed_result(chat_id: i64, task_id: i64, status: &str, result: &str) -> i64 {
        crate::memory::add(
            "task",
            &format!("[任务 #{task_id} 结果]\n{result}"),
            chat_id,
            None,
            &json!({"kind": "result", "task_id": task_id, "status": status, "round": 1}),
        )
    }

    #[test]
    fn reassign_check_validates_team_group_and_final_status() {
        setup();
        let lead = make_bot("改派员");
        let m2 = make_bot("改派员B");
        let g = bots::create_group(&json!([lead, m2]), "改派小组", &json!(lead)).unwrap();
        let gid = g["id"].as_i64().unwrap();
        // 没开团队模式的群：明确报错
        assert_eq!(reassign_check(gid, 1).unwrap_err(), t!("只在团队群可用"));
        crate::team::set_team(gid, true, None).unwrap();
        // 任务不存在
        assert_eq!(reassign_check(gid, 42).unwrap_err(), t!("没有这个任务"));
        // 任务做完（done）不算终态失败：不用改派
        let done = seed_failed_result(gid, 101, "done", "完成了");
        assert!(reassign_check(gid, done).unwrap_err().contains("不用改派"));
        // 失败的任务：返回结果正文和协调者 id
        let bad = seed_failed_result(gid, 102, "failed", "编译没过");
        let (result, lead_id) = reassign_check(gid, bad).unwrap();
        assert_eq!(result, "编译没过");
        assert_eq!(lead_id, lead);
    }

    #[test]
    fn reassign_note_posts_visible_message() {
        setup();
        let lead = make_bot("留言员");
        let m2 = make_bot("留言员B");
        let g = bots::create_group(&json!([lead, m2]), "留言小组", &json!(lead)).unwrap();
        let gid = g["id"].as_i64().unwrap();
        reassign_note(gid, 55);
        let msgs = crate::db::rows("select content from messages where chat_id=?", params![gid]);
        use crate::db::RowExt;
        assert!(msgs.iter().any(|r| r.s(0).contains("用户请求改派任务 #55")), "留言要落在群里");
    }

    #[tokio::test]
    async fn reassign_posts_note_and_wakes_lead() {
        setup();
        let lead = make_bot("改派触发员");
        let m2 = make_bot("改派触发员B");
        let g = bots::create_group(&json!([lead, m2]), "改派触发小组", &json!(lead)).unwrap();
        let gid = g["id"].as_i64().unwrap();
        set_team(gid, true, None).unwrap();
        let bad = seed_failed_result(gid, 66, "failed", "磁盘满了，写不进去");
        let out = reassign(gid, bad).unwrap();
        assert_eq!(out["ok"], true);
        // 可见的改派留言已落群（带结果消息的真实编号）
        let msgs = crate::db::rows("select content from messages where chat_id=?", params![gid]);
        use crate::db::RowExt;
        let want = format!("用户请求改派任务 #{bad}");
        assert!(msgs.iter().any(|r| r.s(0).contains(&want)), "留言要落在群里");
        // 唤醒帧在后台排队（groups::wake 拿群锁）；等锁释放后轮次真正跑完，不会阻塞这里
        for _ in 0..200 {
            if crate::groups::busy_bots(gid).is_empty() && crate::db::scalar_i64("select count(*) from messages where chat_id=?", params![gid]) > 1 {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
    }

    #[test]
    fn strip_result_prefix_keeps_body_only() {
        assert_eq!(crate::tasklog::strip_result_prefix("[任务 #3 结果]\n磁盘满了"), "磁盘满了");
        assert_eq!(crate::tasklog::strip_result_prefix("[任务 #12 结果]直接接正文"), "直接接正文");
        // 非结果标记的方括号正文不动
        assert_eq!(crate::tasklog::strip_result_prefix("[任务已派发] 做点什么"), "[任务已派发] 做点什么");
        assert_eq!(crate::tasklog::strip_result_prefix("没有标记的正文"), "没有标记的正文");
    }

    #[test]
    fn inbox_stale_alerts_report_undelivered_only() {
        setup();
        let lead = make_bot("积压员");
        let m2 = make_bot("积压员B");
        let g = bots::create_group(&json!([lead, m2]), "积压小组", &json!(lead)).unwrap();
        let gid = g["id"].as_i64().unwrap();
        let chat = bots::chat(gid).unwrap();
        // 新留言（3 小时前）不算超时（默认阈值 2 小时才报）；这里直接控制 created 验证 SQL 条件
        inbox_add(gid, lead, m2, "新留言");
        assert!(inbox_stale_alerts(gid, &chat).is_empty());
        // 把 created 拨到 5 小时前：应出现一条告警
        crate::db::exec("update team_inbox set created=? where chat_id=?", params![py::now() - 5.0 * 3600.0, gid]);
        let alerts = inbox_stale_alerts(gid, &chat);
        assert_eq!(alerts.len(), 1);
        assert!(alerts[0].contains("积压员B"), "{}", alerts[0].as_str());
        assert!(alerts[0].contains("未投递"), "{}", alerts[0].as_str());
        // 已投递的不再报
        crate::db::exec("update team_inbox set delivered=1 where chat_id=?", params![gid]);
        assert!(inbox_stale_alerts(gid, &chat).is_empty());
    }
}
