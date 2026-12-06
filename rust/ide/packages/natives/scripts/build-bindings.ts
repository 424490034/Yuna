/**
 * Local napi build: regenerates the TypeScript bindings (native/index.d.ts)
 * and the runtime enum exports, then installs the host addon. This is the
 * default backend for the `host` target (`bun run build` →
 * scripts/bazel-natives.ts); release addons build through Bazel with explicit
 * //:natives-* targets. Host target only — no cross-compilation.
 *
 * `YUNA_NATIVE_CARGO_PROFILE` selects the cargo profile (default `local`:
 * incremental, unstripped). Image builds set `ci` for a stripped addon.
 */

import * as fsSync from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { $ } from "bun";
import { generateEnumExports } from "./gen-enums";

// pcre2-sys prefers a system libpcre2 when pkg-config finds one. Keep the
// static build so the local addon never retains host Homebrew paths.
process.env.PCRE2_SYS_STATIC ??= "1";

// Windows: cc-rs and rustc auto-locate cl.exe/link.exe through the VS
// registry, but the cmake crate (opusic-sys' bundled Opus) needs cmake —
// and its Ninja generator needs ninja — on PATH. VS Build Tools ships both
// without exposing them, so outside a vcvars prompt the build dies on
// "cmake not found". Resolve the VS install via vswhere and append its
// CMake/Ninja dirs, keeping any user-provided tools ahead.
if (process.platform === "win32" && (!Bun.which("cmake") || !Bun.which("ninja"))) {
	const vcToolsComponent =
		process.arch === "arm64"
			? "Microsoft.VisualStudio.Component.VC.Tools.ARM64"
			: "Microsoft.VisualStudio.Component.VC.Tools.x86.x64";
	const vswhere = path.join(
		process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)",
		"Microsoft Visual Studio",
		"Installer",
		"vswhere.exe",
	);
	const probe = Bun.spawnSync(
		[vswhere, "-latest", "-products", "*", "-requires", vcToolsComponent, "-property", "installationPath"],
		{ stdout: "pipe", stderr: "pipe" },
	);
	const vsRoot = probe.exitCode === 0 ? probe.stdout.toString("utf-8").trim() : "";
	if (vsRoot) {
		const cmakeExt = path.join(vsRoot, "Common7", "IDE", "CommonExtensions", "Microsoft", "CMake");
		const extraDirs = [path.join(cmakeExt, "CMake", "bin"), path.join(cmakeExt, "Ninja")].filter(dir =>
			fsSync.existsSync(dir),
		);
		if (extraDirs.length > 0) {
			process.env.PATH = [process.env.PATH ?? "", ...extraDirs].filter(Boolean).join(path.delimiter);
		}
	}
}

const repoRoot = path.join(import.meta.dir, "../../../../..");
const rustDir = path.join(repoRoot, "rust/ide/crates/natives");
const nativeDir = path.join(
	repoRoot,
	"rust/ide/dist",
	`${process.platform}-${process.arch}`,
	"@yuna-platform/ide-natives/native",
);
const packageJsonPath = path.join(repoRoot, "rust/ide/packages/natives/package.json");
const packageName = "@yuna-platform/ide-natives";
const binaryName = "yuna_natives";

/** 当前平台本机 addon 的标准文件名。 */
function resolveLocalHostAddon(input: { platform: string; arch: string }): { filename: string } {
	return { filename: `${binaryName}.${input.platform}-${input.arch}.node` };
}

/** 链接完成后把版本号写入 addon 的预留 stamp 槽位。 */
async function stampNativeVersion(addonPath: string, version: string): Promise<void> {
	// 与 Rust 侧保持一致的 stamp magic 与槽位长度
	const magic = Buffer.from("YUNA_NATIVES_VERSION_STAMP:", "utf8");
	const slotLength = 64;
	const data = await fs.readFile(addonPath);
	const index = data.indexOf(magic);
	if (index < 0) {
		throw new Error(`version stamp magic not found in ${addonPath}`);
	}
	// 预留区除 magic 外全部清零后写入版本号
	const payload = Buffer.alloc(slotLength - magic.length, 0);
	const versionBytes = Buffer.from(version, "utf8");
	if (versionBytes.length > payload.length) {
		throw new Error(`version ${version} exceeds native stamp slot`);
	}
	versionBytes.copy(payload, 0);
	data.set(payload, index + magic.length);
	await fs.writeFile(addonPath, data);
}

const localAddon = resolveLocalHostAddon({ platform: process.platform, arch: process.arch });

// Pin Rust target-cpu so x64 addons get a reproducible x86-64-v2 ISA floor
// (hot paths dispatch on runtime CPU features for AVX2 and up) instead of
// inheriting the host CPU when RUSTFLAGS is unset; generic tuning keeps the
// dispatched AVX2 loads whole (see _X64_RUSTC_FLAGS in
// crates/natives/BUILD.bazel). Non-x64 builds keep
// the target's default CPU features: `-C target-cpu=native` would bake the build
// host's CPU features into the addon and trips ring 0.17's aarch64-apple
// const assertion (CAPS_STATIC == MIN_STATIC_FEATURES). Shipping Windows addons
// also link the MSVC CRT statically so clean systems need no VC++ Redistributable.
if (!Bun.env.RUSTFLAGS) {
	const rustFlags: string[] = [];
	if (process.platform === "win32") {
		rustFlags.push("-C", "target-feature=+crt-static");
	}
	if (process.arch === "x64") {
		rustFlags.push("-C", "target-cpu=x86-64-v2", "-Z", "tune-cpu=generic");
	}
	if (rustFlags.length > 0) {
		Bun.env.RUSTFLAGS = rustFlags.join(" ");
	}
}

async function cleanupStaleTemps(dir: string): Promise<void> {
	try {
		const entries = await fs.readdir(dir);
		for (const entry of entries) {
			if (entry.includes(".tmp.") || entry.includes(".old.") || entry.includes(".new.")) {
				await fs.unlink(path.join(dir, entry)).catch(() => {});
			}
		}
	} catch {
		// Directory might not exist yet
	}
}

async function installBinary(src: string, dest: string): Promise<void> {
	const tempPath = `${dest}.tmp.${process.pid}`;

	await fs.copyFile(src, tempPath);

	try {
		// Atomic rename - works even if dest is loaded on Linux/macOS (old inode stays valid)
		await fs.rename(tempPath, dest);
	} catch {
		// On Windows, loaded DLLs cannot be overwritten via rename
		// Try delete-then-rename as fallback
		try {
			await fs.unlink(dest);
		} catch (unlinkErr) {
			if ((unlinkErr as NodeJS.ErrnoException).code !== "ENOENT") {
				await fs.unlink(tempPath).catch(() => {});
				const isWindows = process.platform === "win32";
				throw new Error(
					`Cannot replace ${path.basename(dest)}${isWindows ? " (file may be in use - close any running processes)" : ""}: ${(unlinkErr as Error).message}`,
				);
			}
		}
		try {
			await fs.rename(tempPath, dest);
		} catch (finalErr) {
			await fs.unlink(tempPath).catch(() => {});
			throw new Error(`Failed to install ${path.basename(dest)}: ${(finalErr as Error).message}`);
		}
	}
}

async function resolveBuiltAddonPath(outputDir: string, canonicalFilename: string): Promise<string> {
	// napi-rs 3.x emits `${binaryName}.${platformArchABI}.node` where
	// platformArchABI is e.g. `darwin-x64`, `linux-x64-gnu`, `win32-x64-msvc`,
	// `darwin-arm64`. Build into an isolated output dir so only this invocation's
	// outputs are considered fresh candidates.
	const entries = await fs.readdir(outputDir);

	if (entries.includes(canonicalFilename)) {
		return path.join(outputDir, canonicalFilename);
	}

	const generatedCandidates = entries.filter(
		entry => entry.startsWith(`${binaryName}.${process.platform}-${process.arch}`) && entry.endsWith(".node"),
	);

	if (generatedCandidates.length === 1) {
		return path.join(outputDir, generatedCandidates[0]);
	}

	if (generatedCandidates.length === 0) {
		throw new Error(
			`napi build succeeded but did not emit a native addon for ${process.platform}-${process.arch}. Expected ${canonicalFilename} or an environment-tagged variant in ${outputDir}. Directory contents: ${entries.join(", ") || "(empty)"}.`,
		);
	}

	const formattedCandidates = generatedCandidates.map(candidate => `  - ${candidate}`).join("\n");
	throw new Error(
		`napi build emitted multiple unrecognized native addons for ${process.platform}-${process.arch}:\n${formattedCandidates}`,
	);
}

async function installGeneratedBindings(outputDir: string): Promise<void> {
	const sourcePath = path.join(outputDir, "index.d.ts");
	const destPath = path.join(nativeDir, "index.d.ts");
	try {
		await fs.copyFile(sourcePath, destPath);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		throw new Error(`Failed to install generated index.d.ts: ${message}`);
	}
}

const canonicalAddonFilename = localAddon.filename;
const canonicalAddonPath = path.join(nativeDir, canonicalAddonFilename);

// Profiles live in the root Cargo.toml; `local` trades size for iteration
// speed, `ci` strips and drops incremental state.
const cargoProfile = Bun.env.YUNA_NATIVE_CARGO_PROFILE?.trim() || "local";

console.log(`Building ${packageName} bindings for ${process.platform}-${process.arch} (${cargoProfile})…`);

await fs.mkdir(nativeDir, { recursive: true });
await cleanupStaleTemps(nativeDir);
await fs.mkdir(path.join(nativeDir, ".build"), { recursive: true });
const buildOutputDir = await fs.mkdtemp(
	path.join(nativeDir, ".build", `${process.platform}-${process.arch}-${cargoProfile}-`),
);

// 固定 napi CLI 版本，通过 bun x 按需拉取，避免把 @napi-rs/cli 加入仓库依赖。
const napiCliSpec = "@napi-rs/cli@3.11.1";

const napiArgs = [
	"build",
	"--manifest-path",
	path.join(rustDir, "Cargo.toml"),
	"--package-json-path",
	packageJsonPath,
	"--platform",
	"--no-js",
	"--dts",
	"index.d.ts",
	"-o",
	buildOutputDir,
	"--profile",
	cargoProfile,
];

// napi-rs / cargo route much failure detail to stdout (e.g. `cargo metadata`
// errors), so a stderr-only error collapses real failures to a bare message.
const BUILD_LOG_TAIL_LINES = 40;

/** Tail-cap captured build output into a labeled section for the failure report. */
function tailSection(label: string, text: string): string {
	const trimmed = text.trimEnd();
	if (!trimmed) return "";
	const lines = trimmed.split("\n");
	const capped = lines.length > BUILD_LOG_TAIL_LINES;
	const shown = capped ? lines.slice(-BUILD_LOG_TAIL_LINES) : lines;
	return `\n--- ${label}${capped ? ` (last ${BUILD_LOG_TAIL_LINES} lines)` : ""} ---\n${shown.join("\n")}`;
}

try {
	// The package declares Bun as its build runtime. Invoke napi's JavaScript
	// entry through this Bun process instead of its `#!/usr/bin/env node` shim so
	// an old host Node installation cannot make an otherwise supported Bun build fail.
	const buildResult = await $`${process.execPath} x ${napiCliSpec} ${napiArgs}`.nothrow();
	if (buildResult.exitCode !== 0) {
		const stdout = buildResult.stdout?.toString("utf-8") ?? "";
		const stderr = buildResult.stderr?.toString("utf-8") ?? "";
		const detail = `${tailSection("stdout", stdout)}${tailSection("stderr", stderr)}`;
		throw new Error(`napi build failed (exit ${buildResult.exitCode})${detail}`);
	}

	const builtAddonPath = await resolveBuiltAddonPath(buildOutputDir, canonicalAddonFilename);
	// Stamp the release version post-link, before the addon becomes visible
	// under its canonical name, so a version bump never recompiles the crate.
	const { version } = (await Bun.file(packageJsonPath).json()) as { version: string };
	await stampNativeVersion(builtAddonPath, version);
	if (builtAddonPath !== canonicalAddonPath) {
		console.log(`Normalizing native addon filename: ${path.basename(builtAddonPath)} → ${canonicalAddonFilename}`);
		await installBinary(builtAddonPath, canonicalAddonPath);
	}

	await installGeneratedBindings(buildOutputDir);

	await generateEnumExports();

	console.log("Bindings build complete.");
} finally {
	await fs.rm(buildOutputDir, { recursive: true, force: true });
}
