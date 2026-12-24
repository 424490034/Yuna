//! 群聊：2–6 个 Bot 在同一个对话里。这里决定每条消息轮到谁说。
//!
//! - 消息里 @ 了谁就轮到谁，按 @ 出现的顺序；@everyone（或 @所有人）是所有成员按顺序。
//! - 没 @ 任何人：由协调者（chats.lead）接，它可以自己答，也可以用 handoff 分给别人。
//! - 轮到的 Bot 用 handoff 把工作交给别人时，对方在它说完后马上接着说。
//! - dispatch 时填了 handoff_to 的，后台任务做完自动交接；在这之前，同一轮里点名给对方的发言先跳过，免得它空等着表态。
//! - 一轮（用户的一条消息，或一次任务交接）最多 MAX_TURNS 次发言，防止 Bot 之间来回停不下来。
//! - 确认卡片和“请你帮忙”都发到 Bot 的私聊（见 approvals），群里不出现。
//! - 群里的 Bot 私信了群外的 Bot（见 dm.rs），回信回到群里时，它按 "dm" 排进来接着说。

use crate::dm::Turn;
use crate::task::Task;
use crate::{bots, memory, providers, py, router, server};
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{Arc, LazyLock};

pub const MAX_TURNS: usize = 8;
pub const EVERYONE: [&str; 3] = ["everyone", "所有人", "全体成员"];

pub struct Group {
    pub chat_id: i64,
    pub lock: tokio::sync::Mutex<()>,
    pub handoffs: Mutex<Vec<i64>>,
    pub expected: Mutex<HashMap<i64, i64>>,
}

static GROUPS: LazyLock<Mutex<HashMap<i64, Arc<Group>>>> = LazyLock::new(Default::default);

pub fn get(chat_id: i64) -> Arc<Group> {
    GROUPS
        .lock()
        .entry(chat_id)
        .or_insert_with(|| {
            Arc::new(Group {
                chat_id,
                lock: tokio::sync::Mutex::new(()),
                handoffs: Mutex::new(vec![]),
                expected: Mutex::new(HashMap::new()),
            })
        })
        .clone()
}

pub fn forget(chat_id: i64) {
    GROUPS.lock().remove(&chat_id);
}

fn name_of(bot_id: i64) -> String {
    bots::get(bot_id).map(|b| py::str_of(&b["name"])).unwrap_or_else(|| t!("已删除的 Bot"))
}

impl Group {
    /// 依次让 Bot 发言（调用方拿着 lock）。first 是 [(bot_id, 原因)]：mention / lead / handoff / dm
    pub async fn run(&self, first: Vec<(i64, &'static str)>, turn: Turn) {
        let mut queue = first;
        let mut turns = 0;
        while !queue.is_empty() {
            let (bot_id, why) = queue.remove(0);
            let Some(chat) = bots::chat(self.chat_id) else { continue };
            if !bots::ids_of(&chat).contains(&bot_id) {
                continue;
            }
            if why == "mention" && self.expected.lock().get(&bot_id).copied().unwrap_or(0) > 0 {
                continue;
            }
            if turns >= MAX_TURNS {
                note(self.chat_id, &t!("Bot 们这一轮已经说了 {n} 次，先停一下，等你发话。", n = MAX_TURNS));
                break;
            }
            turns += 1;
            self.handoffs.lock().clear();
            // 巡检沿用同一条来由（woke=patrol），不能被当成用户新消息触发自动派单
            // 巡检/定时议程沿用同一条来由（woke=patrol/agenda），不能被当成用户新消息触发自动派单
            let tn = if why == "dm" || why == "patrol" || why == "agenda" { turn.clone() } else { Turn::with_depth(turn.depth()) };
            // 团队模式：被叫醒的成员先消费收件箱（未读留言作为可见记录进群），执行期间登记 busy
            let team_on = bots::chat(self.chat_id).map(|c| crate::team::enabled(&c)).unwrap_or(false);
            if team_on {
                crate::team::deliver_inbox_to_group(self.chat_id, bot_id);
            }
            let _busy = crate::groups::busy_guard(self.chat_id, bot_id);
            if let Err(e) = router::runtime(bot_id).respond(self.chat_id, tn).await {
                tracing::error!("群聊 {} 里 Bot {bot_id} 出错：{e:#}", self.chat_id);
                server::broadcast(json!({"type": "error", "chat_id": self.chat_id,
                    "message": t!("{name} 出错了：{e}", name = name_of(bot_id), e = providers::brief(&e))}));
            }
            let hs = self.handoffs.lock().clone();
            let mut next: Vec<(i64, &'static str)> = hs.iter().map(|b| (*b, "handoff")).collect();
            next.extend(queue.into_iter().filter(|q| !hs.contains(&q.0)));
            queue = next;
        }
        self.handoffs.lock().clear();
    }
}

/// 消息里 @ 到的成员，按出现顺序。长名字优先匹配
pub fn mentions(text: &str, member_ids: &[i64]) -> Vec<i64> {
    let low = text.to_lowercase();
    if EVERYONE.iter().any(|w| low.contains(&format!("@{w}"))) {
        return member_ids.to_vec();
    }
    let mut names: Vec<(String, i64)> = member_ids
        .iter()
        .filter_map(|i| bots::get(*i))
        .map(|b| (py::str_of(&b["name"]).to_lowercase(), b["id"].as_i64().unwrap_or(0)))
        .collect();
    names.sort_by_key(|x| std::cmp::Reverse(x.0.chars().count()));
    let lowc: Vec<char> = low.chars().collect();
    let mut taken: Vec<(usize, usize)> = vec![];
    let mut found: Vec<(usize, i64)> = vec![];
    for (name, bid) in names {
        let pat: Vec<char> = format!("@{name}").chars().collect();
        if pat.len() > lowc.len() {
            continue;
        }
        let mut a = 0;
        while a + pat.len() <= lowc.len() {
            if lowc[a..a + pat.len()] == pat[..] {
                let z = a + pat.len();
                if taken.iter().any(|(x, y)| *x < z && a < *y) {
                    a = z;
                    continue;
                }
                let last_ascii = name.chars().last().is_some_and(|c| c.is_ascii());
                if z < lowc.len() && lowc[z].is_ascii() && lowc[z].is_alphanumeric() && last_ascii {
                    a = z;
                    continue;
                }
                taken.push((a, z));
                found.push((a, bid));
                break;
            }
            a += 1;
        }
    }
    found.sort();
    found.into_iter().map(|(_, b)| b).collect()
}

fn message(chat_id: i64, role: &str, content: &str, bot_id: Option<i64>, meta: Value) -> i64 {
    let mid = memory::add(role, content, chat_id, bot_id, &meta);
    server::broadcast(json!({"type": "message", "chat_id": chat_id, "bot_id": bot_id, "message": {
        "id": mid, "ts": py::now(), "role": role, "content": content, "meta": meta, "bot_id": bot_id}}));
    mid
}

/// 带明确 bot 归属的可见系统记录（团队留言：用户能看到谁给谁留了言，bot_id 归目标成员）
pub fn note_pair(chat_id: i64, bot_id: i64, from_id: i64, text: &str, mut meta: Value) {
    if let Some(m) = meta.as_object_mut() {
        m.insert("kind".into(), json!("team_message"));
        m.insert("from".into(), json!(from_id));
        m.insert("to".into(), json!(bot_id));
    }
    message(chat_id, "task", &format!("[{text}]"), Some(bot_id), meta);
}

/// 正在执行轮次的成员（团队通信：list_agents 的 busy、wait_agent 的成员等待、interrupt_agent 的中止）
static BUSY: LazyLock<Mutex<HashMap<i64, std::collections::HashSet<i64>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// 标记某成员在本群某段执行中（RAII 守卫，Drop 自动移除）；返回守卫
pub fn busy_guard(chat_id: i64, bot_id: i64) -> BusyGuard {
    BUSY.lock().entry(chat_id).or_default().insert(bot_id);
    BusyGuard { chat_id, bot_id }
}

/// busy 守卫（Drop 时回收）
pub struct BusyGuard {
    chat_id: i64,
    bot_id: i64,
}

impl Drop for BusyGuard {
    fn drop(&mut self) {
        let mut map = BUSY.lock();
        if let Some(set) = map.get_mut(&self.chat_id) {
            set.remove(&self.bot_id);
        }
    }
}

/// 某群当前在忙的成员集合（拷贝，避免外部持有锁）
pub fn busy_bots(chat_id: i64) -> std::collections::HashSet<i64> {
    BUSY.lock().get(&chat_id).cloned().unwrap_or_default()
}

/// 全部群的忙轮次快照（(chat_id, bot_id) 集合拷贝）：跨群忙状态查询用
pub fn busy_all() -> Vec<(i64, i64)> {
    BUSY.lock()
        .iter()
        .flat_map(|(cid, set)| set.iter().map(move |b| (*cid, *b)))
        .collect()
}

/// 中止某成员在当前群的轮次（中断信号：由 router 检查后停止该成员本轮的工具循环）
/// 返回是否发出过中断（不在忙时返回 false）
pub fn interrupt_member(chat_id: i64, bot_id: i64) -> bool {
    if !busy_bots(chat_id).contains(&bot_id) {
        return false;
    }
    crate::router::interrupt_task(chat_id, bot_id)
}
pub fn note(chat_id: i64, text: &str) {
    message(chat_id, "task", &format!("[{text}]"), None, json!({"kind": "note"}));
}

/// 最近 10 分钟内与本条完全相同的用户消息：Some((那条的 id, 距今分钟数))。太短的文本不参与（防误伤调试消息）
fn recent_duplicate(chat_id: i64, text: &str) -> Option<(i64, i64)> {
    if text.trim().chars().count() < 20 {
        return None;
    }
    let now = py::now();
    // page 按时间正序返回，rev 后从最新往回找，命中即最近的那条重复
    memory::page(chat_id, None, 20)
        .into_iter()
        .rev()
        .find_map(|m| {
            if m["role"].as_str() != Some("user") || m["content"].as_str() != Some(text) {
                return None;
            }
            let ts = m["ts"].as_f64().unwrap_or(0.0);
            (now - ts < 600.0).then(|| (m["id"].as_i64().unwrap_or(0), (((now - ts) / 60.0).ceil() as i64).max(1)))
        })
}

pub async fn on_user(chat: &Value, text: &str, via: &str, attachments: &[Value]) {
    let cid = chat["id"].as_i64().unwrap_or(0);
    let mut meta = json!({});
    if !via.is_empty() {
        meta["via"] = json!(via);
    }
    if !attachments.is_empty() {
        meta["attachments"] = json!(attachments);
    }
    // info 重复消息：与最近 10 分钟内某条用户消息完全相同（且足够长，避免误伤「test」这类调试消息）
    // info → 照常落库但不再触发调度，并注明与哪条重复（实测同一需求被连发多次，调度员要自己识别去重）
    if let Some((dup_id, mins)) = recent_duplicate(cid, text) {
        meta["kind"] = json!("duplicate");
        meta["dup_of"] = json!(dup_id);
        message(cid, "user", text, None, meta);
        note(cid, &t!("与 #{id} 内容相同（{n} 分钟前发的），本轮不重复触发调度；要重新处理请换个说法或 @ 具体成员", id = dup_id, n = mins));
        return;
    }
    message(cid, "user", text, None, meta);
    let g = get(cid);
    // info 上一轮还在跑（常见于在等 ide_delegate 这类长工具）：先给一条可见的排队反馈，
    // info 否则用户会觉得「发了消息没人理」，而消息其实在排队等锁
    if g.lock.try_lock().is_err() {
        note(cid, &t!("收到，上一条还在处理中，我排队等它说完再接着回"));
    }
    let _l = g.lock.lock().await;
    let chat = bots::chat(cid).unwrap_or(chat.clone());
    let ids = bots::ids_of(&chat);
    if ids.is_empty() {
        note(cid, &t!("群里没有 Bot 了，先在右栏添加成员"));
        return;
    }
    let hit = mentions(text, &ids);
    let lead = chat["root_bot"].as_i64().filter(|b| *b != 0).unwrap_or_else(|| {
        let l = chat["lead"].as_i64().unwrap_or(0);
        if ids.contains(&l) { l } else { ids[0] }
    });
    let first: Vec<(i64, &'static str)> =
        if hit.is_empty() { vec![(lead, "lead")] } else { hit.into_iter().map(|b| (b, "mention")).collect() };
    g.run(first, Turn::default()).await;
}

pub fn handoff(chat_id: i64, from_id: i64, to_id: i64, request: &str) {
    message(
        chat_id,
        "task",
        &t!("→ {name}：{text}", name = name_of(to_id), text = request),
        Some(from_id),
        json!({"kind": "handoff", "to": to_id, "note": request}),
    );
    let g = get(chat_id);
    let mut h = g.handoffs.lock();
    if !h.contains(&to_id) {
        h.push(to_id);
    }
}

pub fn expect(chat_id: i64, to_id: i64) {
    *get(chat_id).expected.lock().entry(to_id).or_insert(0) += 1;
}

pub fn unexpect(chat_id: i64, to_id: i64) {
    let g = get(chat_id);
    let mut e = g.expected.lock();
    if let Some(n) = e.get_mut(&to_id).filter(|n| **n > 0) {
        *n -= 1;
    }
}

pub async fn after_task(task: Arc<Task>) {
    let (h, status) = {
        let s = task.st.lock();
        (s.handoff.clone(), s.status.clone())
    };
    let Some(h) = h else { return };
    if status != "done" {
        unexpect(task.chat_id, h.to); // 不会交接了：还没轮到的点名照常说
        note(task.chat_id, &t!("任务 #{id} 没做完，没有交给 {name}", id = task.id, name = name_of(h.to)));
        return;
    }
    let g = get(task.chat_id);
    let _l = g.lock.lock().await;
    // 拿到锁再撤：派任务的那一轮可能还没说完，点名给对方的发言要继续跳过，不然对方会说两次
    unexpect(task.chat_id, h.to);
    let request = if h.note.is_empty() { t!("资料在上面，请接着做") } else { h.note.clone() };
    message(
        task.chat_id,
        "task",
        &t!("→ {name}：{text}（任务 #{id} 的结果）", name = name_of(h.to), text = request, id = task.id),
        Some(task.bot_id),
        json!({"kind": "handoff", "to": h.to, "note": t!("任务 #{id} 的结果在上面。{text}", id = task.id, text = request), "task_id": task.id}),
    );
    g.run(vec![(h.to, "handoff")], Turn::with_depth(task.depth)).await;
}

pub async fn wake(chat_id: i64, bot_id: i64, turn: Turn) {
    let g = get(chat_id);
    let _l = g.lock.lock().await;
    g.run(vec![(bot_id, "dm")], turn).await;
}
