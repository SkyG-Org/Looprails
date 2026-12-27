# OpenCode's CLI and its built-in ACP server (`opencode acp`). OpenCode keeps
# its config, credentials and sessions under HOME and the XDG directories, so
# point them at <main-checkout>/.agent-subs/opencode unless
# USE_GLOBAL_SUBSCRIPTIONS is enabled. Keep OpenCode from self-updating the
# read-only Nix store binary.
{ pkgs }:
let
  helper = import ./agent-home-wrapper.nix { inherit pkgs; };
in
pkgs.writeShellScriptBin "opencode" ''
  ${helper.preamble}
  if [ "$_agent_subs_global" -eq 0 ]; then
    _agent_subs_home="''${AGENT_SUBS_DIR:-$_agent_subs_root/.agent-subs}/opencode"
    mkdir -p "$_agent_subs_home/.config" "$_agent_subs_home/.local/share" "$_agent_subs_home/.local/state"
    export GIT_CONFIG_GLOBAL="''${GIT_CONFIG_GLOBAL:-$HOME/.gitconfig}"
    export HOME="$_agent_subs_home"
    export XDG_CONFIG_HOME="$_agent_subs_home/.config"
    export XDG_DATA_HOME="$_agent_subs_home/.local/share"
    export XDG_STATE_HOME="$_agent_subs_home/.local/state"
    unset _agent_subs_home
  fi
  unset _agent_subs_common_dir _agent_subs_root _agent_subs_use_global _agent_subs_line _agent_subs_val _agent_subs_global
  export OPENCODE_DISABLE_AUTOUPDATE=1
  exec ${pkgs.opencode}/bin/opencode "$@"
''
