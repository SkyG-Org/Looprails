# The Blood rewrite's looprail for one system, built from blood/ with the
# toolchain of blood.nix, offline. The Go package, looprail.nix, stays the
# shipped one: this builds the Blood binary beside it.
#
# Nothing is fetched while it builds. The packages from outside the workspace
# are vendored under blood/vendor/ as workspace members, and the standard
# library is the sealed std-store of blood.nix, which BLOOD_STD_STORE names.
# blood's caches and its store go in the build's temp folder.
#
# On Linux it is one static executable, linked against musl, so it runs on any
# Linux as the CGO_ENABLED=0 Go build does. blood links musl when given a
# --target ending in -musl and BLOOD_MUSL_SYSROOT. nixpkgs' wrapped clang adds
# glibc's headers and its fortify calls to the C sources (vendor/pty's pty.c,
# internal/browser's reap.c), which musl lacks, so blood is given the
# unwrapped clang, through a script that names musl's headers, compiler-rt in
# place of libgcc, and lld. On macOS it links libSystem dynamically, as Go's
# build does, since Apple ships no static C library.
#
# version_gen.blood is written with VERSION first, as Go's -X main.version is.
{ pkgs, blood, src, version }:
let
  inherit (pkgs) lib;
  host = pkgs.stdenv.hostPlatform;
  maxSize = 31000000;
  llvm = pkgs.llvmPackages;
  # A musl sysroot as blood looks for one: lib/ holds ld-musl-<arch>.so.1,
  # crt1.o, crti.o, crtn.o, libc.a and libm.a, and include/ the headers.
  sysroot = pkgs.runCommand "musl-sysroot" { } ''
    mkdir -p $out
    ln -s ${pkgs.musl}/lib $out/lib
    ln -s ${pkgs.musl.dev}/include $out/include
  '';
  # Clang's own headers and compiler-rt's builtins, which -resource-dir names,
  # since the unwrapped clang has neither beside it.
  resourceDir = pkgs.runCommand "clang-resource-dir" { } ''
    mkdir -p $out/lib
    ln -s ${llvm.clang-unwrapped.lib}/lib/clang/${lib.versions.major llvm.release_version}/include $out/include
    ln -s ${llvm.compiler-rt}/lib/linux $out/lib/linux
  '';
  muslClang = pkgs.writeShellScript "clang" ''
    exec ${llvm.clang-unwrapped}/bin/clang -resource-dir=${resourceDir} --sysroot=${sysroot} \
      -isystem ${sysroot}/include --rtlib=compiler-rt --unwindlib=none -fuse-ld=lld "$@"
  '';
  target = if host.isLinux then "--target ${host.parsed.cpu.name}-unknown-linux-musl" else "";
in
pkgs.stdenv.mkDerivation {
  pname = "looprail-blood";
  inherit version src;
  nativeBuildInputs = [ blood ] ++ lib.optionals host.isLinux [ llvm.lld ];
  dontConfigure = true;
  # blood strips its release build, and a static executable has nothing for
  # patchelf to change.
  dontStrip = true;
  dontPatchELF = true;
  env = {
    BLOOD_OFFLINE = "1";
    BLOOD_TOOLCHAIN_AUTO = "0";
  } // lib.optionalAttrs host.isLinux {
    BLOOD_CC = "${muslClang}";
    BLOOD_MUSL_SYSROOT = "${sysroot}";
  };
  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR/home XDG_CACHE_HOME=$TMPDIR/cache XDG_STATE_HOME=$TMPDIR/state
    export BLOOD_OBJ_CACHE=$TMPDIR/objects BLOOD_PKG_CACHE=$TMPDIR/packages BLOOD_DB=$TMPDIR/store
    mkdir -p $HOME
    cat > cmd/looprail/version_gen.blood <<'EOF'
    namespace looprail

    /// The version this build reports, written by nix/packages/looprail-blood.nix.
    pub const VERSION: str = "${version}"
    EOF
    blood build looprail.main ${target} -o looprail
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    install -Dm755 looprail $out/bin/looprail
    runHook postInstall
  '';
  # It runs, says the version it was stamped with, and on Linux is static.
  # The size budget is the Go binary's, which every install downloads.
  doInstallCheck = true;
  installCheckPhase = ''
    runHook preInstallCheck
    said=$($out/bin/looprail version)
    if [ "$said" != "${version} (spec $(sed -n 's/^pub const SPEC_VERSION: str = "\(.*\)"$/\1/p' cmd/looprail/main.blood))" ]; then
      echo "looprail version says '$said', not the stamped ${version}" >&2
      exit 1
    fi
  '' + lib.optionalString host.isLinux ''
    if ${pkgs.file}/bin/file $out/bin/looprail | grep -q 'dynamically linked'; then
      echo "looprail is not static" >&2
      exit 1
    fi
    size=$(stat -c %s "$out/bin/looprail")
    echo "looprail (blood) is $size bytes, of a budget of ${toString maxSize}"
    if [ "$size" -gt ${toString maxSize} ]; then
      echo "looprail (blood) is over its size budget of ${toString maxSize} bytes" >&2
      exit 1
    fi
  '' + ''
    runHook postInstallCheck
  '';
  meta = {
    description = "The Blood rewrite of looprail, pre-alpha: it has only version so far";
    platforms = blood.meta.platforms;
    mainProgram = "looprail";
  };
}
