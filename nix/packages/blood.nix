# The Blood toolchain (github.com/anomalyco/blood) the Blood rewrite under
# blood/ builds with, from its release archive: `blood`, `blood-dev`, the
# precompiled standard library `std-store/` and `share/`, kept together under
# lib/blood.
#
# The release's Linux binaries load through /lib64/ld-linux-x86-64.so.2, which
# NixOS lacks, so autoPatchelfHook points them at nixpkgs' glibc. A std-store
# is sealed to the exact bytes of the compiler that built it, and the patched
# binary is no longer the one the release's std-store was sealed to: on Linux
# the build seals a new one from the Blood sources of the same tag, with the
# patched compiler, in about ten seconds. macOS runs the release as it is.
#
# To bump it, change version, the three archive hashes (the hex SHA-256 of
# each, as the release's SHA256SUMS.txt lists them) and srcHash, and set the
# toolchain pin in blood/workspace.blood to the same version: blood refuses a
# pin older than itself, and the wrapper keeps it from downloading a newer one.
{ pkgs }:
let
  version = "0.0.20";
  srcHash = "sha256-RkPexNHGgn8bID0+2mP7otw2nbxBY3uH7w0r8uy3XQQ=";
  archives = {
    x86_64-linux = { host = "linux-x86_64"; sha256 = "84c56ebaf9043debfb346ecb1e1463bfe58f95ad533884f2b26b890d7d7d91c7"; };
    aarch64-linux = { host = "linux-arm64"; sha256 = "0a743a752bc9577bb88f3b4a73ca159025f5397d893754c868adaec1799b280c"; };
    aarch64-darwin = { host = "macos-arm64"; sha256 = "37dc883a2d77a5331526331da3afc10ed796ebaae739c5d676e05614f3cd4d92"; };
  };
  system = pkgs.stdenv.hostPlatform.system;
  archive = archives.${system} or (throw "blood ${version} has no release archive for ${system}");
  isLinux = pkgs.stdenv.hostPlatform.isLinux;
  # blood links what it compiles with Clang 16 or newer. On macOS it uses the
  # Xcode Command Line Tools' clang, as its README requires.
  clang = pkgs.clang;
  bloodSrc = pkgs.fetchFromGitHub {
    owner = "anomalyco";
    repo = "blood";
    tag = "v${version}";
    hash = srcHash;
  };
in
pkgs.stdenv.mkDerivation {
  pname = "blood";
  inherit version;
  src = pkgs.fetchurl {
    url = "https://github.com/anomalyco/blood/releases/download/v${version}/blood-${version}-${archive.host}.tar.gz";
    inherit (archive) sha256;
  };
  # The archive has no top folder.
  sourceRoot = ".";
  nativeBuildInputs = [ pkgs.makeWrapper ] ++ pkgs.lib.optionals isLinux [ pkgs.autoPatchelfHook clang ];
  dontConfigure = true;
  dontBuild = true;
  # std-store holds the objects blood links into every program: strip none.
  dontStrip = true;
  installPhase = ''
    runHook preInstall
    mkdir -p $out/lib/blood $out/bin
    cp -r blood blood-dev share LICENSE README.md THIRD-PARTY-NOTICES.md UNICODE-LICENSE.txt $out/lib/blood/
    ${if isLinux then "" else "cp -r std-store $out/lib/blood/"}
    runHook postInstall
  '';
  # Patch first, then seal the std-store with the patched compiler.
  dontAutoPatchelf = true;
  postFixup = pkgs.lib.optionalString isLinux ''
    autoPatchelf $out
    work=$(mktemp -d)
    cp -r ${bloodSrc} $work/src
    chmod -R u+w $work/src
    (cd $work/src && HOME=$work BLOOD_STD_STORE=0 BLOOD_OFFLINE=1 BLOOD_TOOLCHAIN_AUTO=0 BLOOD_CC=${clang}/bin/clang \
      $out/lib/blood/blood build --std-store $out/lib/blood/std-store)
    rm -rf $work
  '' + ''
    # BLOOD_TOOLCHAIN_AUTO=0 keeps blood from downloading the toolchain a
    # project pins when it is not this one: it fails, naming the version,
    # instead. Each is a default the environment can override.
    makeWrapper $out/lib/blood/blood $out/bin/blood \
      --set-default BLOOD_STD_STORE $out/lib/blood/std-store \
      --set-default BLOOD_TOOLCHAIN_AUTO 0 \
      ${pkgs.lib.optionalString isLinux "--set-default BLOOD_CC ${clang}/bin/clang --prefix PATH : ${clang}/bin"}
  '';
  passthru = { inherit bloodSrc; };
  meta = {
    description = "The Blood language toolchain, pre-alpha";
    homepage = "https://github.com/anomalyco/blood";
    license = pkgs.lib.licenses.mit;
    platforms = builtins.attrNames archives;
    sourceProvenance = [ pkgs.lib.sourceTypes.binaryNativeCode ];
    mainProgram = "blood";
  };
}
