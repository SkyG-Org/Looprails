# What a release publishes: a static looprail for each target of
# release-targets.json, stamped with the stable version and compressed with
# gzip -9 -n as looprail-<os>-<arch>.gz, and the SHA256SUMS of those .gz files.
# -n leaves the name and the time out of each .gz, so the build is reproducible.
# The release looprail attaches this output to the GitHub release, where the
# site's page and install.sh download it from.
{ package, version }:
let
  targets = builtins.fromJSON (builtins.readFile ./release-targets.json);
  buildTarget = { os, arch }: ''
    GOOS=${os} GOARCH=${arch} go build -ldflags="-s -w -X main.version=${version}" \
      -o "dist/looprail-${os}-${arch}" ./cmd/looprail
    gzip -9 -n "dist/looprail-${os}-${arch}"
  '';
in
package.overrideAttrs (_: {
  pname = "looprail-release";
  inherit version;
  # The same modules as the binary's, so the vendorHash is one.
  inherit (package) goModules;
  buildPhase = ''
    runHook preBuild
    mkdir -p dist
    ${builtins.concatStringsSep "\n" (map buildTarget targets)}
    (cd dist && sha256sum looprail-*.gz > SHA256SUMS)
    runHook postBuild
  '';
  installPhase = ''
    mv dist "$out"
  '';
  # The Go linker already stripped each executable for its target.
  dontFixup = true;
})
