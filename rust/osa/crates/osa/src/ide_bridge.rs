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
use std::sync::LazyLock;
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
    let s = p.trim().replace('/', "\\");
    let s = s.trim_end_matches(['\\', '/']).to_string();
    if s.len() >= 2 && s.as_bytes()[1] == b':' {
        let mut c: Vec<char> = s.chars().collect();
        c[0] = c[0].to_ascii_uppercase();
        return c.into_iter().collect();
    }
    s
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

/// 工具：把开发任务委派给 IDE 内核做（在绑定的工作区里）。
/// 单绑一个工作区时不用指定；绑多个时必须写 workspace。
pub async fn tool_delegate(c: Call) -> Out {
    let bot_id = c.bot_id();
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
    if !available() {
        return Out::Text(t!("IDE 桥未连接（IDE 没在运行或版本不带桥）。打开 IDE 后再试"));
    }
    let goal = c.arg_str("task").trim().to_string();
    if goal.is_empty() {
        return Out::Text("没写 task（要做什么）。写清楚任务再委派".to_string());
    }
    // 1. 建线程
    let made = match call("chat.createThread", json!([{"workspacePath": chosen}])).await {
        Ok(x) => x,
        Err(e) => return Out::Text(e),
    };
    if !py::truthy(&made["ok"]) {
        let why = py::str_of(&made["error"]);
        return Out::Text(t!("IDE 里建不了委派线程（{why}）", why = why));
    }
    let thread = py::str_of(&made["id"]);
    // 2. 发任务
    let sent = match call("chat.send", json!([{"threadId": thread, "text": goal}])).await {
        Ok(x) => x,
        Err(e) => return Out::Text(e),
    };
    if !py::truthy(&sent["ok"]) {
        let why = py::str_of(&sent["error"]);
        return Out::Text(t!("任务发不进 IDE（{why}）", why = why));
    }
    // 3. 轮询等完成：agent:wait 单次 20s，总上限 30 分钟；等待中发现审批请求就领走给助手确认
    let deadline = std::time::Instant::now() + Duration::from_secs(30 * 60);
    let mut seen: Vec<String> = vec![];
    loop {
        if std::time::Instant::now() > deadline {
            return Out::Text(t!("委派超时（30 分钟没跑完）。IDE 线程 {thread} 还在跑，可以让用户去 IDE 里看进度，或稍后用 ide_result 取结果", thread = thread));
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
                }
            }
        }
        let w = match call("chat.wait", json!([{"threadId": thread, "timeoutMs": 20_000}])).await { Ok(x) => x, Err(e) => return Out::Text(e) };
        if !py::truthy(&w["ok"]) {
            return Out::Text(t!("等待委派结果出错（{w}）", w = py::str_of(&w["error"])));
        }
        if !py::truthy(&w["timedOut"]) {
            break;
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
