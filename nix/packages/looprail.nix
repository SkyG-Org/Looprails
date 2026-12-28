# looprail for one system: it runs on laptops too, so flake.nix calls this for
# each system it builds for.
{ nixpkgs, src, version, vendorHash }:
system:
let
  p = nixpkgs.legacyPackages.${system};
  maxSize = 32000000;
in
p.buildGoModule.override { go = import ./go.nix { pkgs = p; }; } {
  pname = "looprail";
  inherit version vendorHash src;
  # Stripped, as the release is: stack traces keep their function names.
  ldflags = [ "-s" "-w" "-X main.version=${version}" ];
  subPackages = [ "cmd/looprail" ];
  # Static, so one binary runs on any Linux.
  env.CGO_ENABLED = "0";
  doCheck = false;
  # The pages' TypeScript compiles before the Go that embeds it: Git does
  # not track the compiled scripts, so the source has none. The release
  # inherits the step. The site generator, sitegen, is not in the binary and
  # compiles site/ts/, which this source leaves out, so its packages are
  # left out too: looprail-site.nix builds it.
  postConfigure = ''
    go generate $(go list ./... | grep -v '/sitegen\(/\|$\)')
  '';
  # tsc for go generate, and the completion scripts, as looprail completion
  # prints them. The nushell script goes in share/nushell/vendor/autoload,
  # which nushell sources at startup.
  nativeBuildInputs = [ p.typescript p.installShellFiles ];
  postInstall = ''
    installShellCompletion --cmd looprail \
      --bash <($out/bin/looprail completion bash) \
      --zsh <($out/bin/looprail completion zsh) \
      --fish <($out/bin/looprail completion fish) \
      --nushell <($out/bin/looprail completion nushell)
  '' + p.lib.optionalString p.stdenv.hostPlatform.isLinux ''
    # The size budget of the Linux binary, which every install and upgrade
    # downloads: a change that grows it past the budget fails the build,
    # and CI's nix build with it. Raise it only for a feature worth it.
    size=$(stat -c %s "$out/bin/looprail")
    echo "looprail is $size bytes, of a budget of ${toString maxSize}"
    if [ "$size" -gt ${toString maxSize} ]; then
      echo "looprail is over its size budget of ${toString maxSize} bytes" >&2
      exit 1
    fi
  '';
  meta.mainProgram = "looprail";
}
