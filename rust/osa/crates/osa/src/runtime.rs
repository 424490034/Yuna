//! 用到时再下载的运行环境：uv（uvx 应用要它，没有 Python 时也靠它装一份）和 uv 管的 Python。
//!
//! 桌面 App 不再带 105 MB 的 Python 运行环境，设了 OSA_RUNTIME_DIR（App 放在它自己的目录下）。
//! PATH 上没有 uv 时，第一次用到就下载固定版本的 uv / uvx 到 $OSA_RUNTIME_DIR/bin：取的是 PyPI 上 uv 的安装包（wheel），
//! 按写死的 sha256 校验。没设 OSA_RUNTIME_DIR（Docker、自己部署）就不下载，和原来一样只找 PATH。
//!
//! 国内网络：OSA_MIRROR=cn 时 uv 从阿里云的 PyPI 镜像下载，并且（没单独设的话）给 uv、npm 都换上国内镜像——
//! uvx 应用装包、uv 下载 Python、npx 应用装包都走国内。桌面 App 第一次打开时测一下网络自动选，菜单栏的“下载源”里能换。
//!
//! `osa-server setup`：桌面 App 第一次打开时调它，把 uv 和 Python 提前装好，每一步一行 JSON 报进度。

use std::path::{Path, PathBuf};

const UV_VERSION: &str = "0.13.6";
const PYTHON_VERSION: &str = "3.13";

/// PyPI 上 uv 安装包的路径（/packages/ 后面那段，镜像和官方一样）、sha256、大小
fn wheel() -> Option<(&'static str, &'static str, u64)> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => Some((
            "f4/14/77230cc4f6a73a31578cb8070a5f67f58a76946ead643ae8a4155620d6da/uv-0.13.6-py3-none-macosx_11_0_arm64.whl",
            "51361029b7cf91185d0092c4b356d110b4ad629e9cb11593f1e006ac72a72ca9",
            14344205,
        )),
        ("macos", "x86_64") => Some((
            "33/55/ff10d3f756c39a239e492e57262bd22fcda412a9f85a268175447cf33b09/uv-0.13.6-py3-none-macosx_10_12_x86_64.whl",
            "95f042b95e67ef8c3d3569bb6e9d895e592002c5e871cf3f1afe407c9d77a294",
            17172613,
        )),
        ("windows", "x86_64") => Some((
            "7c/9d/714523188aea3054644d8e69ae8089aac70325a3cee2d3d05509d4f23398/uv-0.13.6-py3-none-win_amd64.whl",
            "7c9bc35ccb65932d8dc10a0669f9c805eaa3c9827ce18ecbecb1bd67944b2cdf",
            15334118,
        )),
        ("windows", "aarch64") => Some((
            "6a/7d/5ebb4cccbb11ae9e10f6cda704ce382722ab9dc68c9280a5b810378aee3e/uv-0.13.6-py3-none-win_arm64.whl",
            "722c7f96803f115e53918b8ee8858d1680ea6077c614b6db750747d709ab8d9a",
            15533875,
        )),
        _ => None,
    }
}

/// 国内镜像
pub const CN_PYPI_FILES: &str = "https://mirrors.aliyun.com/pypi/packages";
pub const CN_PYPI_INDEX: &str = "https://mirrors.aliyun.com/pypi/simple";
pub const CN_PYTHON: &str = "https://registry.npmmirror.com/-/binary/python-build-standalone";
pub const CN_NPM: &str = "https://registry.npmmirror.com";

pub fn china() -> bool {
    std::env::var("OSA_MIRROR").is_ok_and(|v| v.trim().eq_ignore_ascii_case("cn"))
}

/// 下载的东西放哪；没设就不下载
pub fn dir() -> Option<PathBuf> {
    std::env::var_os("OSA_RUNTIME_DIR").filter(|v| !v.is_empty()).map(PathBuf::from)
}

pub fn bin_dir() -> Option<PathBuf> {
    dir().map(|d| d.join("bin"))
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

/// 项目内置的工具目录（IDE 解包的 uv / mise / gh / rg，以及 mise 管理的工具 shims）。
/// 路径：~/.yuan-platform/bin、~/.yuan-platform/bin/mise/shims（和 IDE 的 binaryEnv 一致）。
/// 应用市场里的 npx / uvx 类应用优先用这里的版本，不依赖用户系统 PATH。
pub fn bundled_dirs() -> Vec<PathBuf> {
    let Some(h) = home() else { return vec![] };
    let bin = h.join(".yuan-platform").join("bin");
    vec![bin.clone(), bin.join("mise").join("shims")]
}

/// 内置 mise 的隔离目录环境（让 mise 及其 shims 只认项目自己的工具，不碰用户的系统 mise）；
/// 目录不存在（没解包 mise）就返回空
fn bundled_mise_env() -> Vec<(&'static str, std::ffi::OsString)> {
    let Some(h) = home() else { return vec![] };
    let mise = h.join(".yuan-platform").join("bin").join("mise");
    if !mise.is_dir() {
        return vec![];
    }
    let d = |k: &str| mise.join(k);
    for k in ["config", "cache", "state", "shims"] {
        let _ = std::fs::create_dir_all(d(k));
    }
    vec![
        ("MISE_DATA_DIR", mise.clone().into_os_string()),
        ("MISE_CONFIG_DIR", d("config").into_os_string()),
        ("MISE_CACHE_DIR", d("cache").into_os_string()),
        ("MISE_STATE_DIR", d("state").into_os_string()),
        ("MISE_SHIMS_DIR", d("shims").into_os_string()),
        ("MISE_YES", "1".into()),
        ("MISE_NO_ANALYTICS", "1".into()),
    ]
}

/// 启动时调（main 一开始、还没起别的线程）：把内置工具目录和 $OSA_RUNTIME_DIR/bin 放到 PATH 最前面，
/// 应用、沙箱、setup 都能直接找到 uv / mise / npx；
/// OSA_MIRROR=cn 时给 uv、npm 换上国内镜像（已经单独设了的不动）。子进程都继承这些环境变量。
pub fn init_env() {
    let mut set: Vec<(&str, std::ffi::OsString)> = vec![];
    let mut parts: Vec<PathBuf> = bundled_dirs();
    if let Some(bin) = bin_dir() {
        parts.push(bin);
    }
    if !parts.is_empty() {
        let old = std::env::var_os("PATH").unwrap_or_default();
        for p in std::env::split_paths(&old) {
            if !parts.contains(&p) {
                parts.push(p);
            }
        }
        if let Ok(p) = std::env::join_paths(&parts) {
            set.push(("PATH", p));
        }
    }
    // 内置 mise 的目录指向项目自己的隔离目录（已经显式设了的不覆盖）
    for (k, v) in bundled_mise_env() {
        if std::env::var_os(k).is_none() {
            set.push((k, v));
        }
    }
    if china() {
        for (k, v) in [
            ("UV_DEFAULT_INDEX", CN_PYPI_INDEX),
            ("UV_PYTHON_INSTALL_MIRROR", CN_PYTHON),
            ("npm_config_registry", CN_NPM),
        ] {
            if std::env::var_os(k).is_none() {
                set.push((k, v.into()));
            }
        }
    }
    for (k, v) in set {
        // SAFETY: main 一开始、还没有别的线程时调用
        unsafe { std::env::set_var(k, v) };
    }
}

fn which(cmd: &str) -> Option<PathBuf> {
    // 先找项目内置目录（uv / mise / npx shims），再找系统 PATH
    let mut dirs = bundled_dirs();
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    dirs.into_iter().map(|d| d.join(cmd)).find(|p| {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::metadata(p).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
        }
        #[cfg(not(unix))]
        {
            p.is_file()
        }
    })
}

/// 把命令名解析成 PATH 上真实的可执行文件。
///
/// Windows 上 npx / npm / pnpm 之类都是 `.cmd`（没有 .exe），`Command::new("npx")` 只会补
/// `.exe` 后缀，于是报「找不到 npx」。这里按 PATHEXT 的顺序把 .cmd/.bat/.exe 都试一遍，
/// 拿到绝对路径再启动（.cmd 通过 cmd.exe /c 调起，否则 CreateProcess 也不认）。
pub fn resolve_command(command: &str) -> Option<PathBuf> {
    let c = command.trim();
    if c.is_empty() {
        return None;
    }
    // 已经是路径（含分隔符）就直接用
    if c.contains('/') || c.contains('\\') {
        let p = PathBuf::from(c);
        return p.is_file().then_some(p);
    }
    #[cfg(windows)]
    {
        // npm 在 Windows 上同时装三份：无扩展的 shell 脚本、npx.cmd、npx.ps1。
        // 无扩展名的那份是 sh 脚本，CreateProcess 会报「不是有效的 Win32 应用程序（os error 193）」；
        // 所以必须按 .exe > .cmd > .bat > .ps1 的顺序挑，且不直接返回无扩展名文件。
        for ext in [".exe", ".cmd", ".bat", ".com", ".ps1"] {
            if let Some(p) = which(&format!("{c}{ext}")) {
                return Some(p);
            }
        }
        return None;
    }
    #[cfg(not(windows))]
    {
        which(c)
    }
}

/// 启动一个命令：Windows 的 .cmd/.bat 必须经 cmd.exe /c 调起
pub fn shell_command(command: &str) -> tokio::process::Command {
    let path = resolve_command(command);
    #[cfg(windows)]
    {
        let raw = path.as_ref().map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|| command.to_string());
        let lower = raw.to_lowercase();
        if lower.ends_with(".cmd") || lower.ends_with(".bat") {
            let mut cmd = tokio::process::Command::new("cmd");
            cmd.arg("/c").arg(&raw);
            return cmd;
        }
        if lower.ends_with(".ps1") {
            let mut cmd = tokio::process::Command::new("powershell");
            cmd.arg("-NoProfile").arg("-ExecutionPolicy").arg("Bypass").arg("-File").arg(&raw);
            return cmd;
        }
        return tokio::process::Command::new(raw);
    }
    #[cfg(not(windows))]
    {
        tokio::process::Command::new(path.map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|| command.to_string()))
    }
}


static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// 找 uv，没有就下载（几秒到几十秒）。找不到也下载不了返回 None
pub async fn uv() -> Option<String> {
    uv_with(|_, _| {}).await.ok()
}

/// uvx 的绝对路径（uvx 应用要它）。优先项目内置的 uvx；没有就找 uv 旁边的 uvx；
/// uv 也没有才下载（PyPI 的 wheel 里 uv 和 uvx 一起）。都没有返回 None，
/// 调用方可以退回 `uv tool run`（内置的 uv 包里只放了 uv.exe，没有 uvx）。
pub async fn uvx() -> Option<String> {
    if let Some(p) = resolve_command("uvx") {
        return Some(p.to_string_lossy().into_owned());
    }
    let uv = uv_with(|_, _| {}).await.ok()?;
    let name = if cfg!(windows) { "uvx.exe" } else { "uvx" };
    let cand = PathBuf::from(&uv).with_file_name(name);
    cand.is_file().then(|| cand.to_string_lossy().into_owned())
}

/// 同上，下载时报进度（已下载、总共的字节数）；失败时返回原因
pub async fn uv_with(progress: impl Fn(u64, u64)) -> Result<String, String> {
    if let Some(p) = resolve_command("uv") {
        return Ok(p.to_string_lossy().into_owned());
    }
    let bin = bin_dir().ok_or("PATH 上没有 uv")?;
    let _g = LOCK.lock().await;
    let exe = bin.join(if cfg!(windows) { "uv.exe" } else { "uv" });
    if !exe.is_file() {
        download(&bin, &progress).await.map_err(|e| {
            tracing::warn!("下载 uv 失败：{e}");
            format!("下载 uv 失败：{e}")
        })?;
        tracing::info!("下载好了 uv {UV_VERSION}：{}", bin.display());
    }
    Ok(exe.to_string_lossy().into_owned())
}

async fn download(bin: &Path, progress: &impl Fn(u64, u64)) -> anyhow::Result<()> {
    use futures::StreamExt;
    use sha2::Digest;
    let (path, sha, size) = wheel().ok_or_else(|| anyhow::anyhow!("这个系统没有可下载的 uv"))?;
    let base = if china() { CN_PYPI_FILES } else { "https://files.pythonhosted.org/packages" };
    let url = format!("{base}/{path}");
    // 阿里云的镜像不认没有 User-Agent 的请求（403）
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(15))
        .user_agent(concat!("osa-server/", env!("CARGO_PKG_VERSION")))
        .build()?;
    let resp = client.get(&url).send().await?.error_for_status()?;
    let total = resp.content_length().unwrap_or(size);
    let mut bytes: Vec<u8> = Vec::with_capacity(total as usize);
    let mut stream = resp.bytes_stream();
    progress(0, total);
    while let Some(chunk) = tokio::time::timeout(std::time::Duration::from_secs(60), stream.next())
        .await
        .map_err(|_| anyhow::anyhow!("下载卡住了"))?
    {
        bytes.extend_from_slice(&chunk?);
        progress(bytes.len() as u64, total);
    }
    let got: String = sha2::Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    anyhow::ensure!(got == sha, "校验不对（{got}）");
    let bin = bin.to_path_buf();
    tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
        std::fs::create_dir_all(&bin)?;
        let mut z = zip::ZipArchive::new(std::io::Cursor::new(bytes))?;
        // 安装包里是 uv-<版本>.data/scripts/uv、uvx（Windows 上是 uv.exe、uvx.exe）；
        // 先放 uvx，最后放 uv（有 uv 就算装好了），都是先写临时文件再改名
        let ext = if cfg!(windows) { ".exe" } else { "" };
        for name in ["uvx", "uv"] {
            let mut f = z.by_name(&format!("uv-{UV_VERSION}.data/scripts/{name}{ext}"))?;
            let file = format!("{name}{ext}");
            let tmp = bin.join(format!(".{file}.{}", std::process::id()));
            let mut out = std::fs::File::create(&tmp)?;
            std::io::copy(&mut f, &mut out)?;
            drop(out);
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755))?;
            }
            std::fs::rename(&tmp, bin.join(file))?;
        }
        Ok(())
    })
    .await??;
    Ok(())
}

/// Python 装好了没有（`uv python find`）
async fn python_installed(uv: &str) -> Option<String> {
    let o = tokio::process::Command::new(uv)
        // 只认 uv 自己下载的：桌面 App 设了 UV_PYTHON_PREFERENCE=only-managed（和 --managed-python 不能一起用）
        .args(["python", "find", PYTHON_VERSION])
        .stderr(std::process::Stdio::null())
        .output()
        .await
        .ok()?;
    let p = String::from_utf8_lossy(&o.stdout).trim().to_string();
    (o.status.success() && !p.is_empty()).then_some(p)
}

/// `osa-server setup`：装好 uv 和 Python，每一步一行 JSON 打到标准输出：
///   {"step":"uv","status":"running","done":字节,"total":字节}  {"step":"uv","status":"done"}
///   {"step":"python","status":"running"}  {"step":"python","status":"done","path":"…"}
///   出错：{"step":…,"status":"error","message":"…"}，退出码 1
pub async fn setup_main() -> anyhow::Result<()> {
    use std::io::Write;
    let say = |v: serde_json::Value| {
        let mut o = std::io::stdout().lock();
        let _ = writeln!(o, "{v}");
        let _ = o.flush();
    };
    let last = std::sync::atomic::AtomicU64::new(u64::MAX);
    let uv = uv_with(|done, total| {
        // 每 1% 报一次就够了
        let pct = if total > 0 { done * 100 / total } else { 0 };
        if last.swap(pct, std::sync::atomic::Ordering::Relaxed) != pct {
            say(serde_json::json!({"step": "uv", "status": "running", "done": done, "total": total}));
        }
    })
    .await;
    let uv = match uv {
        Ok(u) => u,
        Err(e) => {
            say(serde_json::json!({"step": "uv", "status": "error", "message": e}));
            std::process::exit(1);
        }
    };
    say(serde_json::json!({"step": "uv", "status": "done"}));
    if let Some(p) = python_installed(&uv).await {
        say(serde_json::json!({"step": "python", "status": "done", "path": p}));
        return Ok(());
    }
    say(serde_json::json!({"step": "python", "status": "running"}));
    let o = tokio::process::Command::new(&uv)
        // --no-bin：不往 ~/.local/bin 放 python3.13（那里已经有别的 python3.13 时 uv 会报错，也不该动用户自己的目录）
        .args(["python", "install", "--no-bin", PYTHON_VERSION])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped())
        .output()
        .await?;
    match python_installed(&uv).await {
        Some(p) if o.status.success() => say(serde_json::json!({"step": "python", "status": "done", "path": p})),
        _ => {
            let err = String::from_utf8_lossy(&o.stderr);
            let msg: String = err.lines().filter(|l| !l.trim().is_empty()).last().unwrap_or("uv python install 失败").into();
            say(serde_json::json!({"step": "python", "status": "error", "message": msg}));
            std::process::exit(1);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    /// 真的去下载：cargo test --lib runtime -- --ignored（OSA_MIRROR=cn 走国内镜像）
    #[tokio::test]
    #[ignore]
    async fn downloads_uv() {
        let d = std::env::temp_dir().join(format!("osa-rt-{}", std::process::id()));
        unsafe {
            std::env::set_var("OSA_RUNTIME_DIR", &d);
            std::env::set_var("PATH", "/usr/bin:/bin");
        }
        let seen = std::sync::atomic::AtomicU64::new(0);
        let uv = super::uv_with(|done, _| seen.store(done, std::sync::atomic::Ordering::Relaxed)).await.expect("uv");
        assert!(seen.load(std::sync::atomic::Ordering::Relaxed) > 1_000_000);
        let o = std::process::Command::new(&uv).arg("--version").output().unwrap();
        assert!(String::from_utf8_lossy(&o.stdout).contains(super::UV_VERSION));
        assert!(d.join("bin/uvx").is_file());
        let _ = std::fs::remove_dir_all(&d);
    }
}
