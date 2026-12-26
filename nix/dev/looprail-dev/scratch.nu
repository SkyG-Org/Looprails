# The checkout's scratch folder.
use shared.nu [root scratch-dir]

# Print the checkout's scratch folder, the folder looprail-dev keeps its temp files
# in, making it when it is not there. It is /tmp/lrt-<uid>/<hash> when /tmp is on
# disk, and lrt/<hash> under $XDG_CACHE_HOME or ~/.cache when /tmp is a tmpfs,
# which fills up, or /tmp/lrt-<uid> is a symlink or another user's. Export it as
# TMPDIR and GOTMPDIR for the commands you run outside looprail-dev.
export def "main scratch" [] {
  let dir = scratch-dir (root)
  mkdir $dir
  $dir
}
