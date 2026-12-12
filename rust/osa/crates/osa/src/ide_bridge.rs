//! ide_bridge — Super Agent 调 IDE 内核的桥客户端（委派模式）
//!
//! 链路：osa-server → 宿主 nodeServer 的 `/osa-bridge`（token 鉴权）→ IDE chat RPC。
//! 宿主 spawn osa-server 时经 OSA_IDE_BRIDGE_URL / OSA_IDE_BRIDGE_TOKEN 注入地址与令牌；
//! 没注入（老宿主/独立运行）时桥不可用，工具返回明确报错而不是挂死。
//!
//! 委派语义：在绑定的工作区路径上开一条 IDE 委派线程，把任务交给 IDE 自带的 agent 内核
//! 执行（文件、终端、搜索、git 全是 IDE 原生工具），osa 这边轮询等待并取回结果。

use crate::py;
use crate::registry::{Call, Out};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

/// 桥地址（宿主注入）；空 = 不可用
static BRIDGE_URL: LazyLock<String> = LazyLock::new(|| {
    std::env::var("OSA_IDE_BRIDGE_URL").unwrap_or_default().trim_end_matches('/').to_string()
});
/// 桥令牌
static BRIDGE_TOKEN: LazyLock<String> = LazyLock::new(|| std::env::var("OSA_IDE_BRIDGE_TOKEN").unwrap_or_default());

/// 桥是否可用（宿主注入了地址与令牌）
pub fn available() -> bool {
    !BRIDGE_URL.is_empty() && !BRIDGE_TOKEN.is_empty()
}

/// 当前桥令牌（auth.rs 的宿主豁免比对用）
pub fn token() -> &'static str {
    &BRIDGE_TOKEN
}

/// 归一化路径：统一反斜杠、去尾、盘符大写（与宿主 osaIdeBridge.ts 同口径）
fn norm_path(p: &str) -> String {
    crate::bots::normalize_path(p)
}

/// 调桥：POST {action, args}，返回 JSON；HTTP/网络错误转成中文报错
async fn call(action: &str, args: Value) -> Result<Value, String> {
    let url = format!("{}/{action}", BRIDGE_URL.as_str());
    let c = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|e| t!("桥客户端建不起来（{e}）", e = e.to_string()))?;
    let r = c
        .post(&url)
        .header("x-osa-bridge", BRIDGE_TOKEN.as_str())
        .json(&json!({"action": action, "args": args}))
        .send()
        .await
        .map_err(|e| {
            if e.is_connect() {
                t!("IDE 桥没连上（IDE 可能没在运行）。等 IDE 打开后再试，或把这个情况告诉用户")
            } else {
                t!("IDE 桥调用失败（{e}）", e = e.to_string())
            }
        })?;
    let code = r.status().as_u16();
    let v: Value = r.json().await.map_err(|e| t!("IDE 桥返回的不是 JSON（{e}）", e = e.to_string()))?;
    if code == 401 || code == 503 {
        return Err(t!("IDE 桥没有授权或没启用（重启 IDE 后再试）"));
    }
    Ok(v)
}

/// 同一工作区并行委派登记（规范化路径 → 正在执行的委派数）
static ACTIVE_DELEGATIONS: LazyLock<Mutex<HashMap<String, usize>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// 委派名额守卫：Drop 时归还（任何提前返回路径都会释放）
struct DelegationSlot {
    path: String,
}

impl DelegationSlot {
    /// 申请名额：达到 limits.parallel_delegations_per_workspace（默认 2）时返回 None
    fn acquire(path: &str) -> Option<Self> {
        Self::acquire_with_limit(path, delegation_limit())
    }

    /// 按显式上限申请名额（配置缺省/单测用）
    fn acquire_with_limit(path: &str, limit: usize) -> Option<Self> {
        let limit = limit.max(1);
        let mut map = ACTIVE_DELEGATIONS.lock().unwrap();
        let cur = *map.get(path).unwrap_or(&0);
        if cur >= limit {
            return None;
        }
        map.insert(path.to_string(), cur + 1);
        Some(Self { path: path.to_string() })
    }
}

impl Drop for DelegationSlot {
    fn drop(&mut self) {
        let mut map = ACTIVE_DELEGATIONS.lock().unwrap();
        if let Some(n) = map.get_mut(&self.path) {
            *n = n.saturating_sub(1);
            if *n == 0 {
                map.remove(&self.path);
            }
        }
    }
}

/// 同一工作区并行委派上限（limits.parallel_delegations_per_workspace，默认 2）
fn delegation_limit() -> usize {
    crate::config::get_i64("limits.parallel_delegations_per_workspace", 2).max(1) as usize
}

/// 建委派线程 + 把任务发进去，返回线程号。桥连不上时先尽力拉起 IDE 再重试一次。
async fn create_and_send(workspace: &str, goal: &str) -> Result<String, String> {
    let made = match call("chat.createThread", json!([{"workspacePath": workspace}])).await {
        Ok(x) => x,
        Err(first_err) => {
            if first_err.contains("IDE 桥没连上") {
                // 尽力拉起 IDE（失败不阻塞：错误吞掉），给宿主一点初始化时间后重试一次
                let _ = call("ide.launch", json!([])).await;
                tokio::time::sleep(Duration::from_secs(5)).await;
                match call("chat.createThread", json!([{"workspacePath": workspace}])).await {
                    Ok(x) => x,
                    Err(e) => {
                        return Err(t!(
                            "IDE 没在运行，已尝试自动打开但仍连不上（{e}）。等 IDE 打开后再试一次",
                            e = e
                        ))
                    }
                }
            } else {
                return Err(first_err);
            }
        }
    };
    if !py::truthy(&made["ok"]) {
        return Err(t!("IDE 里建不了委派线程（{why}）", why = py::str_of(&made["error"])));
    }
    let thread = py::str_of(&made["id"]);
    let sent = call("chat.send", json!([{"threadId": thread.clone(), "text": goal}])).await?;
    if !py::truthy(&sent["ok"]) {
        return Err(t!("任务发不进 IDE（{why}）", why = py::str_of(&sent["error"])));
    }
    Ok(thread)
}

/// 启动握手超时：limits.ide_delegate_start_timeout_s（默认 90 秒，夹取 20~300）
fn start_timeout_s() -> i64 {
    crate::config::get_i64("limits.ide_delegate_start_timeout_s", 90).clamp(20, 300)
}

/// 委派是否已经真的跑起来：有 assistant 文本产出 / 有成功的工具调用 / 有待办（审批、提问）/ 会话运行中 / 工作区指纹变化。
/// 只读任务可能 90 秒以上都在静默 read（无文本产出、工作区不变），所以成功的工具调用同样算启动；
/// 轮次开始时 IDE 侧就登记 running 会话条目（早于任何消息落库），running 也是最直接的「已启动」信号。
/// 只作为正向证据：没有这些信号不等于卡死，但等到超时还没有，就可以判定线程没启动。
fn delegation_started(act: &Value, base_fp: &str) -> bool {
    if act["assistant"].as_i64().unwrap_or(0) > 0
        || act["toolCalls"].as_i64().unwrap_or(0) > 0
        || act["pending"].as_i64().unwrap_or(0) > 0
    {
        return true;
    }
    if matches!(
        act["status"].as_str(),
        Some("running") | Some("waiting_input")
    ) {
        return true;
    }
    let fp = act["fp"].as_str().unwrap_or("");
    !base_fp.is_empty() && !fp.is_empty() && fp != base_fp
}

/// 等委派启动（每 5 秒查一次进度）。会话已结束（completed/failed）也算「跑过了」，交给主循环取结果。
async fn wait_delegation_started(thread: &str, workspace: &str, base_fp: &str) -> bool {
    let timeout = start_timeout_s();
    let start = std::time::Instant::now();
    loop {
        if let Ok(a) = call("chat.activity", json!([{"threadId": thread, "workspacePath": workspace}])).await {
            if delegation_started(&a, base_fp) {
                return true;
            }
            if matches!(a["status"].as_str(), Some("completed") | Some("failed")) {
                return true;
            }
        }
        if start.elapsed().as_secs() as i64 >= timeout {
            return false;
        }
        tokio::time::sleep(Duration::from_secs(5)).await;
    }
}

/// 工具：把开发任务委派给 IDE 内核做（在绑定的工作区里）。
/// 单绑一个工作区时不用指定；绑多个时必须写 workspace。
pub async fn tool_delegate(c: Call) -> Out {    let bot_id = c.bot_id();
    let ws = crate::bots::workspaces_of(bot_id);
    if ws.is_empty() {
        return Out::Text(t!("这个助手没有绑定工作区（在助手详情的「工作区」里绑定后才能委派）"));
    }
    let want = c.arg_str("workspace").trim().to_string();
    let chosen = if ws.len() == 1 && want.is_empty() {
        ws[0]["path"].as_str().unwrap_or_default().to_string()
    } else if want.is_empty() {
        let names: Vec<String> = ws.iter().map(|w| py::str_of(&w["name"]).clone()).collect();
        return Out::Text(t!("这个助手绑了多个工作区，要用 workspace 参数指定一个：{names}", names = names.join("、")));
    } else {
        let wn = norm_path(&want);
        match ws.iter().find(|w| w["path"].as_str().map(|p| norm_path(p) == wn).unwrap_or(false)) {
            Some(w) => w["path"].as_str().unwrap_or_default().to_string(),
            None => {
                let names: Vec<String> = ws.iter().map(|w| py::str_of(&w["name"]).clone()).collect();
                return Out::Text(t!("「{w}」不在绑定的工作区里。可用的：{names}", w = want, names = names.join("、")));
            }
        }
    };
    if chosen.is_empty() {
        return Out::Text(t!("绑定的工作区路径是空的，先在助手详情里修正"));
    }
    // 前置校验：目录必须存在（IDE 侧对失效路径会静默回落全局根，这里必须先拦住）
    if !std::path::Path::new(&chosen).is_dir() {
        return Out::Text(t!("工作区不存在：{p}（目录被删或改名了；在助手详情里解绑或换路径）", p = chosen));
    }
    // 同一工作区并行上限：防同一目录被多条委派线程同时改写（默认 2 条）
    let _slot = match DelegationSlot::acquire(&chosen) {
        Some(s) => s,
        None => {
            return Out::Text(t!(
                "这个工作区已经有 {limit} 个委派在跑，等其中一个完成再派新的（可在 config.yaml 调 limits.parallel_delegations_per_workspace）",
                limit = delegation_limit()
            ));
        }
    };
    if !available() {
        return Out::Text(t!("IDE 桥未连接（IDE 没在运行或版本不带桥）。打开 IDE 后再试"));
    }
    let goal = c.arg_str("task").trim().to_string();
    if goal.is_empty() {
        return Out::Text("没写 task（要做什么）。写清楚任务再委派".to_string());
    }
    // 1. 启动基线：工作区指纹（建线程前取一次，握手时用它判断「IDE 是不是真的在干活」）
    let base_fp = match call("chat.activity", json!([{"workspacePath": chosen}])).await {
        Ok(x) => py::str_of(&x["fp"]),
        Err(_) => String::new(),
    };
    // 2. 建线程 + 发任务；IDE 侧偶尔出现「消息进了线程但 agent 不启动」，这里做启动握手自愈：
    //    超时仍无产出/无待办/工作区没变化 → 中止该线程，换新线程重发（最多 MAX_THREAD_RESTARTS 次）
    const MAX_THREAD_RESTARTS: u32 = 2;
    let mut restarts: u32 = 0;
    let mut thread = String::new();
    loop {
        match create_and_send(&chosen, &goal).await {
            Ok(t) => thread = t,
            Err(e) => return Out::Text(e),
        }
        if wait_delegation_started(&thread, &chosen, &base_fp).await {
            break;
        }
        // info 线程没起来：先 abort 掉，避免它在后台突然醒来、与重试线程抢同一工作区
        let _ = call("chat.abort", json!([{"threadId": thread}])).await;
        if restarts >= MAX_THREAD_RESTARTS {
            return Out::Text(t!(
                "IDE 委派线程连续 {n} 次没启动起来（消息进了线程但没有产出，可能是 IDE 侧模型请求卡住）。已中止这些线程；建议在 IDE 里确认模型可用后重试，或把任务拆小",
                n = restarts + 1
            ));
        }
        restarts += 1;
        let why = t!(
            "第 {k} 次委派线程没启动起来，已中止并换新线程重试",
            k = restarts
        );
        if let Some(task) = &c.task {
            crate::tasklog::Log::new(task, "ide").note(&why, "error");
        } else {
            crate::groups::note(c.chat_id, &why);
        }
    }
    // 3. 轮询等完成：agent:wait 单次 20s；总上限 limits.ide_delegate_timeout_s（默认 30 分钟）；
    //    等待期间定时落一条「IDE 执行中」的过程记录，群聊/任务面板能看出卡在等 IDE 而不是没反应
    let timeout_s = crate::config::get_i64("limits.ide_delegate_timeout_s", 1800).clamp(60, 7200);
    let started_at = std::time::Instant::now();
    let deadline = started_at + Duration::from_secs(timeout_s as u64);
    // info 过程记录：工具自己写 tasklog，UI 与群聊里能看到「已等 N 秒」
    let note_log = c.task.as_ref().map(|t| crate::tasklog::Log::new(t, "ide"));
    let mut last_note = started_at;
    const NOTE_EVERY: Duration = Duration::from_secs(90);
    if let Some(l) = &note_log {
        l.note(
            &t!("已交给 IDE（线程 {thread}），最多等 {n} 秒", thread = thread, n = timeout_s),
            "done",
        );
    } else {
        // info 对话轮次里没有 tasklog 可挂：往会话里留一条可见记录，用户能看到「在等 IDE」而不是没反应
        crate::groups::note(
            c.chat_id,
            &t!("已交给 IDE 执行（线程 {thread}），最长等 {n} 秒", thread = thread, n = timeout_s),
        );
    }
    let mut seen: Vec<String> = vec![];
    // info 连续失败上限门（mistake_limit）：IDE 侧自动停下等决策，委派循环里没人应答就会空转到超时，
    // info 因此由桥自动「继续」并把纠偏提示带进去；次数封顶避免无限重试，超出即结束并给用户可执行建议
    let mut recoveries: u32 = 0;
    const MAX_RECOVERIES: u32 = 3;
    loop {
        if std::time::Instant::now() > deadline {
            return Out::Text(t!(
                "委派超时（超过 {n} 秒没跑完）。IDE 线程 {thread} 还在跑，可以让用户去 IDE 里看进度，或稍后用 ide_result 取结果；也可以调大 limits.ide_delegate_timeout_s",
                n = timeout_s,
                thread = thread
            ));
        }
        // info 审批透出：IDE 审批策略为每次询问时，请求在这里领走，由助手在 SA 对话里向用户确认（ide_approve 应答）
        if let Ok(p) = call("chat.pending", json!([{"threadId": thread}])).await {
            if let Some(items) = p["items"].as_array() {
                for it in items {
                    if it["kind"].as_str() == Some("tool_approval") {
                        let id = py::str_of(&it["request"]["approvalId"]);
                        if !id.is_empty() && !seen.contains(&id) {
                            seen.push(id.clone());
                            let tool = py::str_of(&it["request"]["toolName"]);
                            let cmd = py::str_of(&it["request"]["command"]);
                            return Out::Text(t!(
                                "IDE 在委派线程 {thread} 里要执行 {tool}，等你确认。请求号 {id}（内容：{cmd}）。向用户复述后用 ide_approve 应答，然后用 ide_result 接着取结果。",
                                thread = thread, tool = tool, id = id, cmd = cmd
                            ));
                        }
                    }
                    if it["kind"].as_str() == Some("mistake_limit") {
                        let id = py::str_of(&it["request"]["recoveryId"]);
                        if id.is_empty() || seen.contains(&id) {
                            continue;
                        }
                        seen.push(id.clone());
                        if recoveries >= MAX_RECOVERIES {
                            return Out::Text(t!(
                                "IDE 在委派线程 {thread} 里连续失败太多次，已停下。建议把任务拆小一点重派，或去 IDE 里看这两个文件的现状再决定下一步",
                                thread = thread
                            ));
                        }
                        recoveries += 1;
                        let hint = t!("连续失败多半是路径或命令写错了。请用工作区的绝对路径（正斜杠）重试，写文件前先列一次目录确认当前位置");
                        if let Ok(r) = call(
                            "chat.recover",
                            json!([{"recoveryId": id, "action": "continue", "hint": hint}]),
                        )
                        .await
                        {
                            if !py::truthy(&r["ok"]) {
                                return Out::Text(t!(
                                    "IDE 第 {n} 次连续失败后没能自动恢复（{why}）。可以让用户去 IDE 里继续这个线程",
                                    n = recoveries, why = py::str_of(&r["error"])
                                ));
                            }
                        }
                    }
                }
            }
        }
        let w = match call("chat.wait", json!([{"threadId": thread, "timeoutMs": 20_000}])).await { Ok(x) => x, Err(e) => return Out::Text(e) };
        if !py::truthy(&w["ok"]) {
            return Out::Text(t!("等待委派结果出错（{w}）", w = py::str_of(&w["error"])));
        }
        if !py::truthy(&w["timedOut"]) {
            if let Some(l) = &note_log {
                l.note(&t!("IDE 已完成（线程 {thread}，用了 {n} 秒）", thread = thread, n = started_at.elapsed().as_secs()), "done");
            }
            break;
        }
        // info 心跳：每 90 秒留一条「已等 N 秒」，便于在任务面板/群里看到进度
        if last_note.elapsed() >= NOTE_EVERY {
            last_note = std::time::Instant::now();
            if let Some(l) = &note_log {
                l.note(
                    &t!("IDE 执行中：已等 {n} 秒（线程 {thread}）", n = started_at.elapsed().as_secs(), thread = thread),
                    "done",
                );
            }
        }
    }
    // 4. 取最终消息（最后一条 assistant 回复）
    let msgs = match call("chat.messages", json!([{"threadId": thread, "limit": 30}])).await { Ok(x) => x, Err(e) => return Out::Text(e) };
    let mut answer = String::new();
    if let Some(list) = msgs["messages"].as_array() {
        for m in list.iter().rev() {
            if m["role"].as_str() == Some("assistant") && !py::str_of(&m["content"]).trim().is_empty() {
                answer = py::head(&py::str_of(&m["content"]), 8000);
                break;
            }
        }
    }
    if answer.is_empty() {
        return Out::Text(t!("委派线程 {thread} 结束了，但没拿到回复内容", thread = thread));
    }
    Out::Text(t!("IDE 已完成（线程 {thread}）：\n{answer}", thread = thread, answer = answer))
}

/// 工具：看一条委派线程的最新回复（委派超时后接着取结果用）
pub async fn tool_result(c: Call) -> Out {
    let thread = c.arg_str("thread").trim().to_string();
    if thread.is_empty() {
        return Out::Text("没写 thread（委派时返回的线程号）".to_string());
    }
    if !available() {
        return Out::Text(t!("IDE 桥未连接"));
    }
    let msgs = match call("chat.messages", json!([{"threadId": thread, "limit": 30}])).await { Ok(x) => x, Err(e) => return Out::Text(e) };
    let mut answer = String::new();
    if let Some(list) = msgs["messages"].as_array() {
        for m in list.iter().rev() {
            if m["role"].as_str() == Some("assistant") && !py::str_of(&m["content"]).trim().is_empty() {
                answer = py::head(&py::str_of(&m["content"]), 8000);
                break;
            }
        }
    }
    if answer.is_empty() {
        return Out::Text(t!("线程 {thread} 还没有回复（可能还在跑）", thread = thread));
    }
    Out::Text(answer)
}

/// 工具：应答委派线程里的审批请求（IDE 设置为每次询问时，由助手在 SA 侧确认）
pub async fn tool_approve(c: Call) -> Out {
    let approval = c.arg_str("approval").trim().to_string();
    let pass = py::truthy(&c.args["approved"]) || c.arg_str("decision").trim() == "allow";
    if approval.is_empty() {
        return Out::Text("没写 approval（ide_delegate 返回的审批号）".to_string());
    }
    if !available() {
        return Out::Text(t!("IDE 桥未连接"));
    }
    let r = match call("chat.approve", json!([{"approvalId": approval, "approved": pass}])).await { Ok(x) => x, Err(e) => return Out::Text(e) };
    if py::truthy(&r["ok"]) {
        Out::Text(if pass { t!("已允许 {a}", a = approval) } else { t!("已拒绝 {a}", a = approval) })
    } else {
        Out::Text(t!("应答失败（{w}）", w = py::str_of(&r["error"])))
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delegation_slot_caps_per_workspace() {
        let p = "Z:\\__osa_test_ws__";
        let a = DelegationSlot::acquire_with_limit(p, 2).expect("first slot");
        let b = DelegationSlot::acquire_with_limit(p, 2).expect("second slot");
        assert!(DelegationSlot::acquire_with_limit(p, 2).is_none(), "third slot must be rejected");
        drop(a);
        assert!(DelegationSlot::acquire_with_limit(p, 2).is_some(), "slot freed after drop");
        drop(b);
        assert!(DelegationSlot::acquire_with_limit("Z:\\__osa_test_ws2__", 1).is_some(), "other workspace unaffected");
    }

    #[test]
    fn delegation_started_by_assistant_output() {
        let act = json!({"assistant": 1, "pending": 0, "fp": ""});
        assert!(delegation_started(&act, "10:20:30"));
    }

    #[test]
    fn delegation_started_by_pending() {
        let act = json!({"assistant": 0, "pending": 1, "fp": ""});
        assert!(delegation_started(&act, String::new().as_str()));
    }

    #[test]
    fn delegation_started_by_tool_calls() {
        // 只读型委派长时间没有文本产出、也没有 pending，但已有成功的工具调用 —— 必须算已启动
        let act = json!({"assistant": 0, "toolCalls": 3, "pending": 0, "fp": ""});
        assert!(delegation_started(&act, "10:20:30"));
        let act2 = json!({"assistant": 0, "toolCalls": 1, "pending": 0, "fp": "10:20:30"});
        assert!(delegation_started(&act2, "10:20:30"));
    }

    #[test]
    fn delegation_started_by_running_session() {
        // 轮次一开始 IDE 侧就登记 running 会话（早于任何消息落库），running 必须直接算已启动
        let act = json!({"assistant": 0, "toolCalls": 0, "pending": 0, "status": "running", "fp": ""});
        assert!(delegation_started(&act, "10:20:30"));
        let act2 = json!({"assistant": 0, "toolCalls": 0, "pending": 0, "status": "waiting_input", "fp": ""});
        assert!(delegation_started(&act2, ""));
        // 终态（stopped/failed 等）不算启动信号，交由其他证据或主循环判断
        let act3 = json!({"assistant": 0, "toolCalls": 0, "pending": 0, "status": "stopped", "fp": "10:20:30"});
        assert!(!delegation_started(&act3, "10:20:30"), "已停止不算在跑");
    }

    #[test]
    fn delegation_started_by_workspace_change() {
        let act = json!({"assistant": 0, "pending": 0, "fp": "11:20:30"});
        assert!(delegation_started(&act, "10:20:30"));
    }

    #[test]
    fn no_signal_means_not_started() {
        let act = json!({"assistant": 0, "pending": 0, "fp": "10:20:30"});
        assert!(!delegation_started(&act, "10:20:30"), "完全没变化不能算启动");
        // 基线为空（建线程前取指纹失败）时，指纹差异不能当证据，避免误判成已启动
        let act2 = json!({"assistant": 0, "pending": 0, "fp": "10:20:30"});
        assert!(!delegation_started(&act2, ""), "没有基线时指纹不参与判定");
    }
}