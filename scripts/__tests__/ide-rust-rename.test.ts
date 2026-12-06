import { applyRename, sanitizeMetadata } from '../ide-rust/rename-map';

describe('ide rust rename map', () => {
  it('renames package and binary identifiers', () => {
    expect(
      applyRename('@oh-my-pi/pi-natives @oh-my-pi/pi-natives-win32-x64 pi_natives pi-natives'),
    ).toBe('@yuna-platform/ide-natives @yuna-platform/ide-natives-win32-x64 yuna_natives ide-natives');
  });

  it('renames generic scoped packages before the blanket project strip', () => {
    expect(applyRename('@oh-my-pi/pi-utils @oh-my-pi/hashline')).toBe(
      '@yuna-platform/yuna-utils @yuna-platform/hashline',
    );
  });

  it('renames stamp and version exports before generic env vars', () => {
    expect(applyRename('PI_NATIVES_VERSION_STAMP __piNativesBuildVersion PI_NATIVES_DIR')).toBe(
      'YUNA_NATIVES_VERSION_STAMP __yunaNativesBuildVersion YUNA_IDE_NATIVES_DIR',
    );
  });

  it('renames dunder omp, OMP env, dot omp and PI identifiers', () => {
    expect(
      applyRename(
        '__ompSetGrammarDir __ompInstallTokioRuntime OMP_NATIVE_CARGO_PROFILE ~/.omp %LOCALAPPDATA%\\omp PI_COMPILED PI_CODING_AGENT_DIR',
      ),
    ).toBe(
      '__yunaSetGrammarDir __yunaInstallTokioRuntime YUNA_NATIVE_CARGO_PROFILE ~/.yuna %LOCALAPPDATA%\\yuna YUNA_COMPILED YUNA_CODING_AGENT_DIR',
    );
  });

  it('renames whole-word omp/OMP without touching prefixed identifiers', () => {
    expect(applyRename('omp OMP omp-natives omp_worker')).toBe(
      'yuna YUNA yuna-ide-natives yuna_worker',
    );
  });

  it('leaves COMP_/SECCOMP_ identifiers unchanged', () => {
    expect(applyRename('COMP_WORDS COMP_CWORD COMP_WORDBREAKS SECCOMP_FILTER')).toBe(
      'COMP_WORDS COMP_CWORD COMP_WORDBREAKS SECCOMP_FILTER',
    );
  });

  it('leaves standard OpenMP environment names unchanged', () => {
    expect(
      applyRename(
        'OMP_NUM_THREADS OMP_THREAD_LIMIT OMP_DISPLAY_ENV OMP_DYNAMIC OMP_NESTED OMP_MAX_ACTIVE_LEVELS OMP_PROC_BIND OMP_PLACES OMP_STACKSIZE OMP_WAIT_POLICY OMP_SCHEDULE OMP_TEAMS_THREAD_LIMIT OMP_DEFAULT_DEVICE OMP_TARGET_OFFLOAD OMP_TOOL_LIBRARIES OMP_DEBUG',
      ),
    ).toBe(
      'OMP_NUM_THREADS OMP_THREAD_LIMIT OMP_DISPLAY_ENV OMP_DYNAMIC OMP_NESTED OMP_MAX_ACTIVE_LEVELS OMP_PROC_BIND OMP_PLACES OMP_STACKSIZE OMP_WAIT_POLICY OMP_SCHEDULE OMP_TEAMS_THREAD_LIMIT OMP_DEFAULT_DEVICE OMP_TARGET_OFFLOAD OMP_TOOL_LIBRARIES OMP_DEBUG',
    );
  });

  it('renames project-specific OMP_ environment names', () => {
    expect(applyRename('OMP_NATIVE_CARGO_PROFILE OMP_SYNTAX_SET OMP_APPLEFM_BRIDGE')).toBe(
      'YUNA_NATIVE_CARGO_PROFILE YUNA_SYNTAX_SET YUNA_APPLEFM_BRIDGE',
    );
  });

  it('keeps scoped packages valid after sanitizing metadata', () => {
    expect(sanitizeMetadata(applyRename('@oh-my-pi/pi-natives'))).toBe('@yuna-platform/ide-natives');
    expect(sanitizeMetadata(applyRename('@oh-my-pi/pi-utils'))).toBe('@yuna-platform/yuna-utils');
  });

  it('strips project metadata', () => {
    expect(sanitizeMetadata('homepage https://omp.sh/ author Stencil Labs, Inc.')).not.toMatch(
      /omp\.sh|Stencil Labs/i,
    );
  });

  it('removes upstream provenance identifiers and urls', () => {
    expect(
      sanitizeMetadata(
        'https://github.com/stencil-hq/wasm-grammars stencil.so stencil-hq stencil_hpatch::diff `stencil/crates/highlight/src/syntaxes`',
      ),
    ).not.toMatch(/stencil|github\.com\/stencil/i);
  });
});
