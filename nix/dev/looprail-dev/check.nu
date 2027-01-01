# Read-only named checks. One registry backs listing and running them.
use shared.nu *
use looprail_state_handlers.nu *
use python-tools.nu [python-tool]

# Whether FILE is one of SOURCES, the nix-build check's sources in the
# packages file, or below a folder of them. Both are relative to the checkout.
export def relevant [sources: list<string>, file: string] {
  $sources | any {|src| $file == $src or ($file | str starts-with $"($src)/") }
}

# Exports the index to DESTINATION and returns HEAD's commit time, 0 without a commit.
export def export-index [top: path, destination: path] {
  let result = ^git -C $top checkout-index --all $"--prefix=($destination)/" | complete
  if $result.exit_code != 0 { error make --unspanned { msg: $result.stderr } }
  let commit = ^git -C $top log -1 --format=%ct | complete
  if $commit.exit_code == 0 { $commit.stdout | str trim } else { "0" }
}

# Captures both streams before reporting, so diagnostics survive a failure.
def --wrapped logged [c: record, command: string, ...args: string] {
  let result = ^$command ...$args | complete
  print --stderr=$c.json --no-newline $result.stdout
  print --stderr --no-newline $result.stderr
  $result.stdout + $result.stderr | save --raw --append $c.log
  if $result.exit_code != 0 {
    error make --unspanned { msg: $"($command) ($args | str join ' '): exit status ($result.exit_code)" }
  }
  $result.stdout
}

# Compiles the pages' TypeScript in C's root, the checkout or its staged
# copy, before a check builds its Go: Git tracks no compiled script.
def go-generate-in [c: record] {
  if $c.prepared { return }
  cd ($c.root | path join looprail)
  logged $c go generate ./... | ignore
}

def --wrapped go-test [c: record, timeout: string, ...args: string] {
  cd ($c.root | path join looprail)
  logged $c go test -count=1 $"-timeout=($timeout)" ...$args | ignore
}

# The go test runs the packages file lists for the check NAME, each as its arguments.
export def go-test-runs [top: path, name: string] {
  let runs = go-packages $top checks $name
  if ($runs | describe) !~ '^(list|table)' {
    error make --unspanned { msg: $"($packages_file): checks.($name) is not a list of runs." }
  }
  mut args = []
  for r in ($runs | enumerate) {
    let key = $"checks.($name).($r.index).packages"
    let packages = if ($r.item | describe) =~ '^record' { $r.item.packages? } else { null }
    if $packages == null {
      error make --unspanned { msg: $"($packages_file) has no key ($key)." }
    }
    if ($packages | describe) !~ '^list<string>' {
      error make --unspanned { msg: $"($packages_file): ($key) is not a list of packages." }
    }
    $args ++= [[
      ...(if $r.item.run? != null { [-run $r.item.run] } else { [] })
      ...(if $r.item.skip? != null { [-skip $r.item.skip] } else { [] })
      ...$packages
    ]]
  }
  $args
}

# The CPUs the check may use: GOMAXPROCS when it is set, else the fewest
# of the CPUs its affinity allows and the quota of its cgroup and of each
# cgroup above it, rounded up. CGROUP is the cgroup's folder, and AFFINITY
# the CPUs `nproc` counts, both read from this process when not given.
export def effective-cpus [--cgroup: path, --affinity: int] {
  let procs = try { $env.GOMAXPROCS? | into int } catch { null }
  if $procs != null and $procs > 0 { return $procs }
  let affinity = $affinity | default (try { ^nproc | str trim | into int } catch { 1 })
  let cgroup = $cgroup | default (own-cgroup)
  let quota = if $cgroup == null { null } else { quota-cpus $cgroup }
  if $quota == null { $affinity } else { [$affinity $quota] | math min }
}

# This process's cgroup v2 folder, or null outside one.
def own-cgroup [] {
  let line = try { open --raw /proc/self/cgroup | lines | where {|l| $l | str starts-with "0::" } | first } catch { null }
  if $line == null { return null }
  let dir = "/sys/fs/cgroup" | path join ($line | str replace "0::/" "")
  if ($dir | path exists) { $dir } else { null }
}

# The fewest CPUs the cpu.max of DIR and of each folder above it, up to the
# cgroup root, allow, rounded up, or null when none sets a quota.
export def quota-cpus [dir: path] {
  mut quotas = []
  mut at = $dir
  loop {
    let file = $at | path join cpu.max
    if ($file | path exists) {
      let f = open --raw $file | str trim | split row " "
      if ($f | length) == 2 and $f.0 != "max" {
        let quota = $f.0 | into int
        let period = $f.1 | into int
        if $period > 0 { $quotas ++= [((($quota + $period - 1) // $period) | into int)] }
      }
    }
    let up = $at | path dirname
    if $up == $at or not ($up | path join cgroup.controllers | path exists) { break }
    $at = $up
  }
  if ($quotas | is-empty) { null } else { [1 ($quotas | math min)] | math max }
}

# How many test binaries the web check runs at once: half the effective
# CPUs, at least one and at most three. On a 2-CPU, 8 GiB runner, more than
# one browser and Node binary at once thrashes its memory and times out,
# and with one browser for all, two at once on two CPUs used 10% more CPU
# for 2% less wall time: docs/contributing/web-baseline/one-browser.md.
export def web-threads [] {
  [1 ([((effective-cpus) // 2) 3] | math min)] | math max
}

def go-tests [c: record, name: string] {
  go-generate-in $c
  let runs = go-test-runs $c.root $name
  if $name == "web" {
    web-tests $c $runs
  } else {
    for args in $runs { go-test $c 5m ...$args }
  }
}

# The web check's runs, one after another, in one browser that browserd
# serves from before the first to after the last, whether they pass or
# fail. With no chromium on the PATH, no browser is shared, and the
# binaries' browser tests skip, or fail when CI is set, as each test says.
#
# Each run shuffles its tests, runs at most web-threads test binaries at
# once, and gets twice the usual timeout: its browser and Node tests take
# minutes on a loaded runner. A run that fails does not stop the next, and
# the check fails with every run's error. It prints each step's span, and
# the CPU the check's processes used.
def web-tests [c: record, runs: list] {
  let dir = $c.log | path dirname
  let server = $dir | path join browserd
  let threads = web-threads
  let cpu = children-cpu
  let begun = date now
  let each_run = {
    let errors = $runs | each {|args|
      try { timed $c $"go test ($args | str join ' ')" { go-test $c 10m -shuffle=on $"-p=($threads)" ...$args }; null } catch {|e| $e.msg }
    } | compact
    if ($errors | is-not-empty) { error make --unspanned { msg: ($errors | str join "\n") } }
  }
  let error = try {
    if (which chromium | is-empty) {
      # As before, each browser test then skips, or fails when CI is set.
      print --stderr "web: no chromium on the PATH, so no browser is shared"
      do $each_run
    } else {
      timed $c "go build browserd" { do { cd ($c.root | path join looprail); logged $c go build -o $server ./internal/front/render/browsertest/browserd | ignore } }
      with-shared-browser $dir [$server] $each_run | ignore
    }
    null
  } catch {|e| $e.msg }
  let used = (children-cpu) - $cpu
  print --stderr $"web: ((date now) - $begun | format duration sec) wall, ($used | math round --precision 2) CPU-s of its processes, test binaries at once: ($threads)"
  if $error != null { error make --unspanned { msg: $error } }
}

# Runs BODY and prints how long it took as STEP, passed or failed.
def timed [c: record, step: string, body: closure] {
  let begun = date now
  let error = try { do $body; null } catch {|e| $e }
  let line = $"span: ((date now) - $begun | format duration sec) ($step)(if $error != null { ', failed' } else { '' })"
  print --stderr $line
  $"($line)\n" | save --raw --append $c.log
  if $error != null { error make --unspanned { msg: $error.msg } }
}

# The CPU seconds, user and system, of this shell and the children it has
# reaped, with theirs: /proc/<pid>/stat's utime, stime, cutime and cstime.
def children-cpu [] {
  let stat = open --raw $"/proc/($nu.pid)/stat"
  let after = ($stat | str index-of --end ")") + 2
  let fields = $stat | str substring $after.. | split row " "
  ($fields | slice 11..14 | each { into int } | math sum) / 100
}

# Runs BODY with LOOPRAIL_BROWSER naming the browser that SERVER, a
# command and its arguments that take browserd's flags, serves. It starts
# the server with its files in a new folder in DIR, waits at most WAIT for
# its endpoint, and once BODY ends, passed or failed, stops it with
# SIGTERM, waits at most WAIT for it to end, and kills it if it has not.
# Then it prints what the browser did and used, and returns browserd's
# report, or null without one. It fails with BODY's error, or the server's
# when it did not start, ended before it was stopped, or failed as it
# stopped. A killed server's job can still write its files after it is
# gone, so each call has a folder of its own.
export def with-shared-browser [dir: path, server: list<string>, body: closure, --wait: duration = 1min] {
  let files = ^mktemp -d -p $dir browser.XXXXXX | str trim
  let endpoint = $files | path join endpoint.json
  let report = $files | path join report.json
  let log = $files | path join browserd.log
  let status = $files | path join status
  let job = job spawn {
    let r = ^$server.0 ...($server | skip 1) -endpoint $endpoint -report $report | complete
    $r.stdout + $r.stderr | save --raw --force $log
    $r.exit_code | into string | save --raw --force $status
  }
  let deadline = (date now) + $wait
  mut failed: any = null
  while not ($endpoint | path exists) {
    if ($status | path exists) or not (job-running $job) { $failed = "it ended before it served"; break }
    if (date now) > $deadline { $failed = $"it served no browser within ($wait)"; break }
    sleep 10ms
  }
  if $failed != null {
    stop-server $job null $wait
    error make --unspanned { msg: $"browserd: ($failed):\n(server-log $log)" }
  }
  let info = open $endpoint
  let error = try { with-env { LOOPRAIL_BROWSER: $info.socket } { do $body }; null } catch {|e| $e.msg }
  let ended = if ($status | path exists) { "it ended before it was stopped" } else { null }
  let stopped = stop-server $job $info.pid $wait
  let code = if ($status | path exists) { open --raw $status | str trim } else { "killed" }
  let stats = if ($report | path exists) { open $report } else { null }
  if $stats != null { print --stderr (browser-line $stats) }
  let trouble = if $ended != null { $ended } else if not $stopped { $"it did not end within ($wait) of SIGTERM, so it was killed" } else if $code != "0" { $"it exited ($code) as it stopped" } else { null }
  let problems = [$error (if $trouble != null { $"browserd: ($trouble):\n(server-log $log)" })] | compact
  if ($problems | is-not-empty) { error make --unspanned { msg: ($problems | str join "\n") } }
  $stats
}

def job-running [job: int] { job list | where id == $job | is-not-empty }

# Stops the server of JOB: SIGTERM to PID, when known, then at most WAIT for
# its job to end, and a kill of the job after. Returns whether it ended of
# itself.
def stop-server [job: int, pid: any, wait: duration] {
  if $pid != null { try { ^kill -TERM $pid o+e>| ignore } }
  let deadline = (date now) + $wait
  while (job-running $job) and (date now) < $deadline { sleep 10ms }
  if (job-running $job) {
    try { job kill $job }
    let killed = (date now) + 10sec
    while (job-running $job) and (date now) < $killed { sleep 10ms }
    return false
  }
  $pid != null
}

def server-log [log: path] { if ($log | path exists) { open --raw $log } else { "(no output)" } }

# One line of what browserd's REPORT says the browser did and used.
export def browser-line [report: record] {
  let r = $report
  $"browser: ($r.launches) launch, ($r.contexts) contexts, ($r.tabs) tabs, ($r.navigations) navigations, ($r.calls) round trips; launch ($r.launch_s | math round --precision 2) s, ($r.wall_s | math round --precision 2) s wall, at least ($r.cpu_s | math round --precision 2) CPU-s, peak ($r.peak_processes) processes and (($r.peak_rss_kib / 1024) | math round) MiB RSS"
}

# Join every worker before reporting failures or removing its working files.
def parallel-runs [items: list, run: closure, --threads: int = 3] {
  let errors = $items | par-each --threads $threads {|item|
    try { do $run $item; null } catch {|e| $e.msg }
  } | compact
  if ($errors | is-not-empty) { error make --unspanned { msg: ($errors | str join "\n") } }
}

# Fails while a file is unmerged or any file holds a conflict marker line.
def conflicts [c: record] {
  if not $c.staged {
    let unmerged = git-files $c.root diff --name-only --diff-filter=U
    if ($unmerged | is-not-empty) {
      error make --unspanned { msg: $"These files are still unmerged; resolve them and git add them:\n($unmerged | str join "\n")" }
    }
  }
  let scope = if $c.staged { [--no-index] } else { [--untracked] }
  let found = ^git -C $c.root grep ...$scope -nE '^(<{7}|>{7})( |$)' | complete
  if $found.exit_code == 1 { return }
  $found.stdout + $found.stderr | save --raw --append $c.log
  if $found.exit_code == 0 {
    error make --unspanned { msg: $"These lines are conflict markers:\n($found.stdout)" }
  }
  error make --unspanned { msg: $"git grep: exit status ($found.exit_code)" }
}

# Fails when a tracked or staged file, or outside --staged an untracked one
# Git does not ignore, is a compiled executable or object file, by its bytes
# alone, whatever its name. Other binary files, such as images and gzip
# archives, pass.
def binaries [c: record] {
  let files = if $c.staged {
    git-files $c.top ls-files --cached
  } else {
    git-files $c.root ls-files --cached --others --exclude-standard
  }
  let found = executables $c.root $files
  if ($found | is-not-empty) {
    error make --unspanned { msg: (executables-message $found) }
  }
}

# The four rules of the docs check, which no Markdown file is let off: a
# file over docs_max_lines lines, a table cell over docs_max_cell
# characters, a sentence over docs_max_words words and a line that is not a
# table row over docs_max_line characters.
const docs_max_lines = 300
const docs_max_cell = 300
const docs_max_words = 50
const docs_max_line = 600

# The Markdown files of TOP, tracked or not, sorted.
def markdown-files [top: path, staged: bool] {
  let files = if $staged {
    glob ($top | path join "**/*.md") | path relative-to $top
  } else {
    git-files $top ls-files --cached --others --exclude-standard "*.md" | where {|p| $top | path join $p | path exists }
  }
  $files | uniq | sort
}

# The word count of each sentence of TEXT over docs_max_words: a sentence
# ends at ., ! or ? followed by white space.
def long-sentences [text: string] {
  $text | split row --regex '[.!?]\s+'
    | each {|s| $s | split row --regex '\s+' | where {|w| $w != "" } | length }
    | where {|n| $n > $docs_max_words }
}

# What breaks the prose rules in the Markdown TEXT, outside fenced code
# blocks, each as {line, rule, size}: a cell, a sentence or a line.
def text-rule-problems [text: string] {
  mut fence = ""
  mut found = []
  for l in ($text | lines | enumerate) {
    let trimmed = $l.item | str trim
    let marker = $trimmed | parse --regex '^(?<f>`{3,}|~{3,})' | get f.0? | default ""
    if $fence != "" {
      if $marker != "" and ($marker | str substring 0..0) == ($fence | str substring 0..0) and ($marker | str length) >= ($fence | str length) and ($trimmed | str trim --char ($marker | str substring 0..0)) == "" {
        $fence = ""
      }
      continue
    }
    if $marker != "" { $fence = $marker; continue }
    # A sentence of more than docs_max_words words is longer than this.
    if ($l.item | str length --chars) <= (2 * $docs_max_words) { continue }
    let line = $l.index + 1
    if ($trimmed | str starts-with "|") {
      let cells = $trimmed | str replace --all '\|' (char -u "1") | str trim --left --char "|"
        | str replace --regex '\|$' "" | split row "|"
        | each {|cell| $cell | str replace --all (char -u "1") '\|' | str trim }
      for cell in $cells {
        let size = $cell | str length --chars
        if $size > $docs_max_cell { $found ++= [{ line: $line, rule: cell, size: $size }] }
        for n in (long-sentences $cell) { $found ++= [{ line: $line, rule: sentence, size: $n }] }
      }
    } else {
      for n in (long-sentences $l.item) { $found ++= [{ line: $line, rule: sentence, size: $n }] }
      let size = $l.item | str length --chars
      if $size > $docs_max_line { $found ++= [{ line: $line, rule: line, size: $size }] }
    }
  }
  $found
}

# What breaks the four rules in the Markdown files of TOP, tracked or not,
# with no file let off, each as {file, line, rule, size}. A file over
# docs_max_lines lines is named at its first line past them, with its line
# count as its size.
export def doc-rule-problems [top: path, staged: bool] {
  markdown-files $top $staged | each {|p|
    let text = open --raw ($top | path join $p)
    let count = $text | lines | length
    let long = if $count > $docs_max_lines { [{ line: ($docs_max_lines + 1), rule: lines, size: $count }] } else { [] }
    $long | append (text-rule-problems $text) | each {|r| { file: $p, ...$r } }
  } | flatten
}

# How the docs check names a problem of doc-rule-problems: its file, its
# line, its rule and its size against the rule's limit.
def doc-rule-text [r: record] {
  let rule = match $r.rule {
    lines => $"file of ($r.size) lines, over ($docs_max_lines)"
    cell => $"cell of ($r.size) characters, over ($docs_max_cell)"
    sentence => $"sentence of ($r.size) words, over ($docs_max_words)"
    line => $"line of ($r.size) characters, over ($docs_max_line)"
  }
  $"($r.file):($r.line): ($rule)"
}

# Fails on any Markdown file that breaks one of the four rules, naming each
# file, line, rule and size.
def docs [c: record] {
  let rules = doc-rule-problems $c.root $c.staged
  if ($rules | is-empty) { return }
  let found = $rules | each {|r| doc-rule-text $r } | str join "\n"
  $"($found)\n" | save --raw --append $c.log
  error make --unspanned { msg: $"These Markdown files break the docs rules; split the file by subject, or the cell, sentence or line:\n($found)" }
}

# Scan committed, staged and unstaged changes separately so a later edit
# cannot hide a secret in an earlier commit or in the index.
def security [c: record] {
  cd $c.root
  if $c.staged {
    logged $c gitleaks git --pre-commit --staged --redact --no-banner $c.top | ignore
  } else {
    let range = if $c.all_refs or $c.changes == null { [] } else { [$"--log-opts=(merge-base $c.top)..HEAD"] }
    logged $c gitleaks git ...$range --redact --no-banner . | ignore
    logged $c gitleaks git --pre-commit --staged --redact --no-banner . | ignore
    logged $c gitleaks git --pre-commit --redact --no-banner . | ignore
    for file in (git-files $c.top ls-files --others --exclude-standard) {
      logged $c gitleaks dir --redact --no-banner ($c.top | path join $file) | ignore
    }
  }
  if $c.independent { return }
  if $c.changes == null or ($c.changes | any {|f| $f in [looprail/go.mod looprail/go.sum] }) {
    go-generate-in $c
    cd ($c.root | path join looprail)
    logged $c govulncheck ./... | ignore
  }
}

# Runs every *_test.nu of looprail-dev, each to its end, and fails naming the
# files whose tests failed.
def tooling [c: record] {
  cd $c.root
  if $c.prepared { $env.LOOPRAIL_DEV_PREPARED_ROOT = $c.root }
  let failed = glob nix/dev/looprail-dev/*_test.nu | sort | where {|f|
    try { logged $c nu --no-config-file $f | ignore; false } catch { true }
  }
  if ($failed | is-not-empty) {
    error make --unspanned { msg: $"tests failed in ($failed | path basename | str join ', ')" }
  }
}

# The folders whose looprail files the looprails check loads, below the root.
export const looprail_dirs = [".agents/looprails" "docs/examples"]

# Every *.toml in looprail_dirs and below, relative to TOP, sorted.
export def looprail-files [top: path] {
  $looprail_dirs | each {|d| glob ($top | path join $d "**" "*.toml") } | flatten | each {|f| $f | path relative-to $top } | sort
}

# Runs BIN, a looprail binary, as `looprail validate` on every looprail file
# in C's root, from the root, where they run and the looprails they nest
# resolve. Fails naming each file that does not load.
export def validate-looprails [c: record, bin: path] {
  cd $c.root
  let failed = looprail-files $c.root | where {|f|
    try { logged $c $bin validate $f | ignore; false } catch { true }
  }
  if ($failed | is-not-empty) {
    error make --unspanned { msg: $"These looprail files do not load; run looprail validate on each:\n($failed | str join "\n")" }
  }
}

# Builds looprail from the checkout's code, so a change to the format counts,
# and validates every looprail file with it.
def looprails [c: record] {
  let bin = $c.log | path dirname | path join looprail
  go-generate-in $c
  logged $c go build -C ($c.root | path join looprail) -o $bin (go-packages $c.root binary) | ignore
  validate-looprails $c $bin
}

# The folder whose looprails the naming check holds to looprail_titles.
export const naming_dir = ".agents/looprails"

# The title each looprail of naming_dir declares as its [metadata] name, by
# file. A readable title, such as Single Ticket for ticket-single.toml, cannot
# be derived from the file name by a rule, so each file has its entry here.
export const looprail_titles = [
  [file title];
  ["auto-fix.toml" "Auto Fix"]
  ["checks.toml" "Deterministic Checks"]
  ["ci-fix.toml" "CI Fix"]
  ["code-loop.toml" "Code Loop"]
  ["docs-sync.toml" "Docs Sync"]
  ["file-issue.toml" "File Issue"]
  ["implement.toml" "Implement"]
  ["merge-followups.toml" "Merge Follow-ups"]
  ["merge-main.toml" "Merge Main"]
  ["needs-scoping.toml" "Needs Scoping"]
  ["plan-waves.toml" "Plan Waves"]
  ["planned-next-simple.toml" "Planned Next (Simple)"]
  ["release.toml" "Release"]
  ["review.toml" "Review"]
  ["task-single.toml" "Single Task"]
  ["ticket-batch.toml" "Ticket Batch"]
  ["ticket-single.toml" "Single Ticket"]
  ["ticket-single-waves.toml" "Single Ticket in Waves"]
  ["ticket-waves.toml" "Ticket Waves"]
]

# What the naming check finds wrong with the looprails of naming_dir in ROOT,
# against TITLES, a table of file and title: a looprail with no entry, an
# entry that names no file, and a [metadata] name that differs from its
# entry's title. Each names the file.
export def naming-problems [root: path, titles: table = $looprail_titles] {
  let dir = $root | path join $naming_dir
  let files = glob ($dir | path join "*.toml") | path basename | sort
  let listed = $titles | get --optional file | default []
  let missing = $files | where {|f| $f not-in $listed } | each {|f|
    $"($naming_dir)/($f): no entry in looprail_titles in nix/dev/looprail-dev/check.nu; add its file and title there"
  }
  let gone = $titles | where {|t| $t.file not-in $files } | each {|t|
    $"($naming_dir)/($t.file): looprail_titles gives it the title \"($t.title)\", but there is no such file; remove its entry"
  }
  let differ = $titles | where {|t| $t.file in $files } | each {|t|
    let path = $dir | path join $t.file
    let declared = try { open --raw $path | from toml | get metadata?.name? } catch { return $"($naming_dir)/($t.file): does not parse as TOML" }
    if $declared == $t.title { return null }
    let shown = if $declared == null { "no [metadata] name" } else { $"\"($declared)\"" }
    $"($naming_dir)/($t.file): declares ($shown), expected \"($t.title)\""
  } | compact
  $missing | append $gone | append $differ
}

# Fails when a looprail of naming_dir declares a title other than its entry in
# looprail_titles, or a file and the list do not match, naming each file.
def naming [c: record] {
  let problems = naming-problems $c.root
  if ($problems | is-empty) { return }
  let text = $problems | str join "\n"
  $"($text)\n" | save --raw --append $c.log
  error make --unspanned { msg: $"These looprails' titles do not match their entries in looprail_titles:\n($text)" }
}

# The files only a change to the file format changes, as LRP-0000 defines it:
# the schema, the since tables and the load rules, each compared by what
# wording alone cannot change. The load rules are compared by their ids: the
# id of each rules.New call in rule_files, read from the Go source at the
# merge-base and in the checkout, as one set, so a rule may move from one file
# to the other. An id given as a constant, such as schema.RuleTable, is read
# from its declaration in rule_const_file. TestTheLRPCheckReadsEveryLoadRule,
# in looprail/internal/spec/, fails on a rules.New call outside rule_files.
const schema_file = "looprail/looprail.schema.json"
const since_file = "looprail/internal/spec/since.go"
const rule_files = ["looprail/internal/spec/rules.go" "looprail/internal/spec/tmpl/rules.go"]
const rule_const_file = "looprail/internal/spec/schema/load.go"
const lrp_dir = "looprail/lrp/proposals/"
const version_file = "looprail/internal/spec/version.go"

# The schema without its wording: every description, comment and title that
# is text, which leaves a field of those names, whose value is a schema. It
# also drops a text "$id", the schema's address, for which no file loads
# differently, and "additionalProperties": true, which JSON Schema assumes
# when it is missing, so it accepts no other file.
def schema-shape [] {
  let v = $in
  let kind = $v | describe | str replace --regex '<.*' ''
  if $kind == "record" {
    $v | transpose key value
      | where {|e| not ($e.key in ["description" "$comment" "title" "$id"] and ($e.value | describe) == "string") }
      | where {|e| not ($e.key == "additionalProperties" and $e.value == true) }
      | reduce --fold {} {|e, acc| $acc | merge { $e.key: ($e.value | schema-shape) } }
  } else if $kind in [list table] {
    $v | each {|x| $x | schema-shape }
  } else { $v }
}

# What of FILE's TEXT the lrp check compares, or null for a missing file:
# the schema's shape and since.go's tables without comments.
def format-part [file: string, text] {
  if $text == null { return null }
  if $file == $schema_file { return ($text | from json | schema-shape | to json --raw) }
  $text | since-tables
}

# Only these two schema properties catch up with the loader in
# internal/spec/tmpdirs.go, which already reads their empty strings as unset.
# Replace a property with its merge-base shape only if the sole change is
# wrapping its existing constraint with the empty-string alternative.
def format-changed [file: string, before, after] {
  if $file != $schema_file or $before == null or $after == null {
    return ((format-part $file $before) != (format-part $file $after))
  }
  let old = $before | from json | schema-shape
  mut new = $after | from json | schema-shape
  for field in [{ name: max_size, keyword: pattern } { name: on_full, keyword: enum }] {
    let path = ['$defs' tmpdir properties $field.name] | into cell-path
    let original = $old | get --optional $path
    if not ($original | describe | str starts-with "record") { continue }
    let constraint = $original | get --optional $field.keyword
    if ($original | get --optional type) != "string" or $constraint == null or "anyOf" in ($original | columns) { continue }
    let wrapped = $original | reject $field.keyword | insert anyOf [{ const: "" } { $field.keyword: $constraint }]
    if ($new | get --optional $path) == $wrapped {
      $new = $new | update $path $original
    }
  }
  ($old | to json --raw) != ($new | to json --raw)
}

# The top-level var declarations of since.go's TEXT, SinceTable and
# placeTables, without comment lines: the tables that say when each field
# entered the format. Its functions, such as the walk down a key's fields,
# are how looprail reads the tables, and change no file's meaning. A
# declaration ends where its brackets close.
export def since-tables [] {
  mut out = []
  mut depth = 0
  mut inside = false
  for l in ($in | lines) {
    if not $inside and ($l | str starts-with "var ") { $inside = true }
    if not $inside or ($l | str trim | str starts-with "//") { continue }
    $out ++= [$l]
    let chars = $l | split chars
    $depth += ($chars | where {|c| $c in ["(" "{" "["] } | length) - ($chars | where {|c| $c in [")" "}" "]"] } | length)
    if $depth <= 0 {
      $inside = false
      $depth = 0
    }
  }
  $out | str join "\n"
}

def format-file [file: string] {
  $file in [$schema_file $since_file]
}

# Whether FILE is one the rule ids are read from.
def rule-source [file: string] {
  $file in [...$rule_files $rule_const_file]
}

# The ids of the rules.New calls of a Go file's TEXT, in order. An id that is
# a constant, such as schema.RuleTable, is the value CONSTS, the text of
# rule_const_file, declares for it, or the constant's name when it declares
# none.
export def rule-ids [text: string, consts: string] {
  $text | parse --regex 'rules\.New\(\s*rules\.\w+\s*,\s*(?:"(?<id>[^"]+)"|(?<ref>[\w.]+))' | each {|m|
    if ($m.id | is-not-empty) { return $m.id }
    let name = $m.ref | split row "." | last
    $consts | parse --regex ('\b' + $name + '\s*=\s*"(?<v>[^"]+)"') | get v.0? | default $m.ref
  }
}

# Every rule id of rule_files, each as {id, file}, with TEXT reading a file,
# which gives null for a missing one.
def rule-set [text: closure] {
  let consts = do $text $rule_const_file | default ""
  $rule_files | each {|f| rule-ids (do $text $f | default "") $consts | each {|id| { id: $id, file: $f } } } | flatten
}

# How the rule ids of rule_files changed since BASE, each as a line naming the
# id and its file: none when only a rule's wording changed or a rule moved
# from one file to the other. An id declared twice counts as added.
def rule-changes [top: path, root: path, base: string] {
  let before = rule-set {|f| at-base $top $base $f }
  let after = rule-set {|f| in-root $root $f }
  if ($before.id? | default [] | sort) == ($after.id? | default [] | sort) { return [] }
  let ids = $before | append $after | get id | uniq | sort
  $ids | each {|id|
    let was = $before | where id == $id
    let now = $after | where id == $id
    if ($was | length) == ($now | length) { return null }
    if ($now | is-empty) {
      $"($was.file | uniq | str join ', '): rule ($id) removed"
    } else if ($was | is-empty) and ($now | length) == 1 {
      $"($now.file.0): rule ($id) added"
    } else {
      $"($now.file | uniq | str join ', '): rule ($id) declared ($now | length) times, was ($was | length)"
    }
  } | compact
}

def at-base [top: path, base: string, file: string] {
  let shown = ^git -C $top show $"($base):($file)" | complete
  if $shown.exit_code == 0 { $shown.stdout } else { null }
}

def in-root [root: path, file: string] {
  let path = $root | path join $file
  if ($path | path exists) { open --raw $path } else { null }
}

def spec-version [text] {
  if $text == null { return null }
  $text | parse --regex 'const Version = "(?<v>[^"]+)"' | get v.0?
}

# The since of an LRP's TEXT, "" when it has none, or null for a missing file.
def lrp-since [text] {
  if $text == null { return null }
  $text | parse --regex '(?m)^since:[ \t]*(?<v>\S*)' | get v.0? | default ""
}

# The merge-base the lrp check compares TOP with, and the files changed since
# it: in the index with STAGED, else in the checkout with its untracked files.
# Null on main, which the check passes.
def lrp-changes [top: path, staged: bool] {
  if (^git -C $top rev-parse --abbrev-ref HEAD | str trim) == "main" { return null }
  let base = merge-base $top | default (^git -C $top rev-parse --verify HEAD | str trim)
  let changes = if $staged {
    git-files $top diff --cached --no-renames --name-only $base
  } else {
    changed-files $top $base
  }
  { base: $base, changes: $changes }
}

# What the lrp check finds wrong with ROOT, the checkout at TOP or a staged
# export of its index, against the merge-base with origin/main: none on main
# or with no format change. A format change needs a new LRP whose since is
# the bumped spec.Version, and a bumped spec.Version needs a new LRP. An LRP
# the merge-base holds with no since, a draft this change implements, counts
# as new.
export def lrp-problems [top: path, root: path, staged: bool] {
  let since = lrp-changes $top $staged
  if $since == null { return [] }
  let base = $since.base
  let changes = $since.changes
  let files = $changes | where {|f| format-file $f } | where {|f|
    format-changed $f (at-base $top $base $f) (in-root $root $f)
  }
  let rules = if ($changes | any {|f| rule-source $f }) { rule-changes $top $root $base } else { [] }
  let format = $files | append $rules
  let old = spec-version (at-base $top $base $version_file)
  let new = spec-version (in-root $root $version_file)
  let bumped = $old != $new
  if ($format | is-empty) and not $bumped { return [] }
  let lrps = $changes
    | where {|f| ($f | str starts-with $lrp_dir) and ($f | str ends-with ".md") and ($f | path basename) != "README.md" }
    | each {|f| { file: $f, before: (lrp-since (at-base $top $base $f)), since: (lrp-since (in-root $root $f)) } }
    | where {|l| $l.since != null and $l.before in [null ""] and ($l.before == null or $l.since != "") }
    | select file since
  mut missing = []
  if ($format | is-not-empty) and not $bumped { $missing ++= [$"spec.Version in ($version_file) is still ($old); bump it."] }
  if ($lrps | is-empty) {
    $missing ++= [$"No new LRP was added under ($lrp_dir), and no draft one implemented."]
  } else if $bumped and not ($lrps | any {|l| $l.since == $new }) {
    $missing ++= [$"No new LRP has since: ($new), the new spec.Version: ($lrps | each {|l| $'($l.file) has since: ($l.since)' } | str join ', ')."]
  }
  if ($missing | is-empty) { return [] }
  let changed = if ($format | is-not-empty) {
    $"These files changed the looprail file format:\n($format | each {|f| $'  ($f)' } | str join "\n")"
  } else {
    $"spec.Version in ($version_file) changed from ($old) to ($new)."
  }
  [$changed ...$missing]
}

const migrate_testdata = "looprail/internal/spec/migrate/testdata/"

# The MAJOR.MINOR.PATCH of TEXT as three numbers, or null when it is not one.
def version-parts [text] {
  if $text == null or $text !~ '^\d+\.\d+\.\d+$' { return null }
  $text | split row "." | each {|n| $n | into int }
}

# Whether the version parts A are at or below B.
def at-or-below [a: list<int>, b: list<int>] {
  for i in 0..2 {
    if ($a | get $i) != ($b | get $i) { return (($a | get $i) < ($b | get $i)) }
  }
  true
}

# What the lrp check finds wrong with the test data of the released
# migrators in ROOT, the checkout at TOP or a staged export of its index,
# against the merge-base with origin/main: none on main. A file under
# testdata/<version>/ that the merge-base holds may not change or go when
# <version> is at or below the merge-base's spec.Version. A new file, and a
# file of a later version, is free.
export def released-problems [top: path, root: path, staged: bool] {
  let since = lrp-changes $top $staged
  if $since == null { return [] }
  let released = version-parts (spec-version (at-base $top $since.base $version_file))
  if $released == null { return [] }
  let frozen = $since.changes
    | where {|f| $f | str starts-with $migrate_testdata }
    | where {|f|
      let version = version-parts ($f | str substring ($migrate_testdata | str length).. | split row "/" | first)
      $version != null and (at-or-below $version $released)
    }
    | where {|f|
      let before = at-base $top $since.base $f
      $before != null and $before != (in-root $root $f)
    }
  if ($frozen | is-empty) { return [] }
  [
    $"These files of a released migrator's test data changed or went:\n($frozen | each {|f| $'  ($f)' } | str join "\n")"
    $"A migrator whose version is at or below spec.Version ($released | str join '.') on main is released, and frozen: its test data holds the move from an older version, so a later change to the loader cannot break it. Restore these files, and add a new pair for a new case."
  ]
}

# Fails on a format change, or a spec.Version bump, that no new LRP
# specifies, and on a change to a released migrator's test data. Then runs
# the Go tests the packages file lists for it.
def lrp [c: record] {
  let problems = lrp-problems $c.top $c.root $c.staged
  let released = released-problems $c.top $c.root $c.staged
  mut found = []
  if ($problems | is-not-empty) {
    $found ++= [...$problems "A change to the file format needs a new LRP that specifies it, with since set to the bumped spec.Version: see the rule in \"Behaviour you must not break\" in AGENTS.md."]
  }
  $found ++= $released
  if ($found | is-not-empty) {
    let text = $found | str join "\n"
    $"($text)\n" | save --raw --append $c.log
    error make --unspanned { msg: $text }
  }
  go-tests $c lrp
}

# Every Python file under python/, generated module included, and under
# nix/dev/. The ones outside python/ take its rules through --config.
def python-files [root: path] {
  [python nix/dev]
  | each {|d| glob ($root | path join $d "**" "*.py") }
  | flatten
  | where {|p| ($p | path type) == file }
  | sort
}

# Runs BODY with a temp directory whose caches stay out of the checkout, and
# removes the directory after, whether BODY fails or not. A failure of BODY is
# raised again.
export def with-python-work [name: string, body: closure] {
  let work = ^mktemp -d -t $"looprail-python-($name).XXXXXX" | str trim
  try {
    mkdir ($work | path join pycache) ($work | path join ruff) ($work | path join ty) ($work | path join xdg)
    do $body $work
  } finally {
    rm --recursive --force $work
  }
}

def python-env [work: path] {
  {
    PYTHONDONTWRITEBYTECODE: "1"
    PYTHONPYCACHEPREFIX: ($work | path join pycache)
    RUFF_CACHE_DIR: ($work | path join ruff)
    TY_CACHE_DIR: ($work | path join ty)
    XDG_CACHE_HOME: ($work | path join xdg)
    PIP_NO_CACHE_DIR: "1"
    PIP_DISABLE_PIP_VERSION_CHECK: "1"
    PYTHONNOUSERSITE: "1"
  }
}

# The one archive checker. Nix runs the same file on the built dist.
const python_archive_script = path self | path dirname | path join .. python-archive.py

# Problems in an extracted wheel or sdist at ROOT for VERSION. KIND is wheel
# or sdist. Paths are relative to that root: an sdist's inner directory, not
# the looprail-VERSION prefix. Empty means the archive matches the rules.
export def python-archive-problems [kind: string, root: path, version: string] {
  let py = python-tool python3
  let run = ^$py $python_archive_script files $kind $root $version | complete
  if $run.exit_code > 1 {
    error make --unspanned { msg: $"python-archive: ($run.stderr)" }
  }
  $run.stdout | lines | where {|l| ($l | str trim) != "" }
}

# Ruff runs inside python/ with --config pyproject.toml, so every file
# follows the package's rules. Ruff resolves the config's relative paths,
# such as src = ["src"], against its working directory, so python/ keeps
# looprail first-party for isort.
def python-lint [c: record] {
  cd ($c.root | path join python)
  let files = python-files $c.root
  let bin = python-tool ruff
  with-python-work lint {|work|
    with-env (python-env $work) {
      logged $c $bin check --no-cache --config pyproject.toml ...$files | ignore
    }
  }
}

def python-format [c: record] {
  cd ($c.root | path join python)
  let files = python-files $c.root
  let bin = python-tool ruff
  with-python-work format {|work|
    with-env (python-env $work) {
      logged $c $bin format --check --no-cache --config pyproject.toml ...$files | ignore
    }
  }
}

# ty checks the package with its own settings inside python/, and the files
# outside it with the same Python version and warnings as errors.
def python-types [c: record] {
  let bin = python-tool ty
  let package = $c.root | path join python | path expand
  let others = python-files $c.root | where {|p| not ($p | path expand | str starts-with $"($package)/") }
  with-python-work types {|work|
    cd $package
    with-env (python-env $work) {
      logged $c $bin check | ignore
    }
    if ($others | is-not-empty) {
      cd $c.root
      with-env (python-env $work) {
        logged $c $bin check --python-version 3.11 --error-on-warning ...$others | ignore
      }
    }
  }
}

def python-unit [c: record] {
  let py311 = python-tool python3.11
  let py = python-tool python3
  let src = $c.root | path join python src | path expand
  let tests = $c.root | path join python tests | path expand
  parallel-runs [$py311 $py] {|bin|
    with-python-work unit {|work|
      cd $work
      with-env (python-env $work | merge { PYTHONPATH: $src }) {
        logged $c $bin -P -m unittest discover -s $tests -t $tests | ignore
      }
    }
  }
}

# Builds the wheels and sdist from a stamped copy, then checks them, with the
# same python-archive.py build the Nix package runs. The fixture is a release
# of its own day, so a dev stamp left in the copy fails the check. The CLI of
# each target of release-targets.json is built from the checkout, stamped
# with that day's CLI version and compressed as looprail-release compresses
# it, so the platform wheels are checked too, and the
# host's is installed and runs a looprail through cli_path().
def python-dist [c: record] {
  let py = python-tool python3
  let version = "2026.12.17"
  let cli_version = $"($version)+c0ffee0"
  let targets = open ($c.root | path join nix/packages/release-targets.json)
  with-python-work dist {|work|
    let src = $work | path join src
    let cli = $work | path join cli
    mkdir $src $cli
    ^cp -a $"($c.root | path join python)/." $src
    ^cp -a ($c.root | path join LICENSE) ($src | path join LICENSE)
    go-generate-in $c
    cd ($c.root | path join looprail)
    for t in $targets {
      let out = $cli | path join $"looprail-($t.os)-($t.arch)"
      with-env { GOOS: $t.os, GOARCH: $t.arch, CGO_ENABLED: "0" } {
        logged $c go build -trimpath $"-ldflags=-s -w -X main.version=($cli_version)" -o $out ./cmd/looprail | ignore
      }
      logged $c gzip -9 -n $out | ignore
    }
    let flags = $targets | each {|t| [--target $"($t.os)/($t.arch)"] } | flatten
    with-env (python-env $work | merge { HOME: $work }) {
      logged $c $py -P $python_archive_script build $src $version $version --cli $cli --cli-version $cli_version ...$flags | ignore
    }
  }
}

# The hook tiers, in the order the hooks run: the commit tier is fast and
# static and runs at pre-commit on what is staged, the push tier runs at
# pre-push with the affected tests.
export const tiers = [commit push]

# Every check, by name: its hook tier and the closure that runs it. A check
# with no tier, or one not in tiers, fails tier-checks, so no hook runs.
export def registry [] {
  {
    conflicts: { tier: commit, run: {|c| conflicts $c } }
    binaries: { tier: commit, run: {|c| binaries $c } }
    docs: { tier: commit, run: {|c| docs $c } }
    lrp: { generates: true, tier: commit, run: {|c| lrp $c } }
    naming: { tier: commit, run: {|c| naming $c } }
    go-format: {
      tier: commit
      run: {|c|
        cd ($c.root | path join looprail)
        let files = logged $c gofmt -l .
        if ($files | is-not-empty) { error make --unspanned { msg: $"Run looprail-dev lint go:\n($files)" } }
      }
    }
    nix-format: {
      tier: commit
      run: {|c|
        cd $c.root
        let files = nix-files $c.root
        if ($files | is-not-empty) { logged $c nixpkgs-fmt --check ...$files | ignore }
      }
    }
    toml-format: { tier: commit, run: {|c| cd $c.root; logged $c tombi format --offline --check | ignore } }
    toml-lint: { tier: commit, run: {|c| cd $c.root; logged $c tombi lint --offline --error-on-warnings | ignore } }
    vet: { generates: true, tier: commit, run: {|c| go-generate-in $c; cd ($c.root | path join looprail); logged $c go vet ./... | ignore } }
    staticcheck: { generates: true, tier: commit, run: {|c| go-generate-in $c; cd ($c.root | path join looprail); logged $c staticcheck ./... | ignore } }
    tidy: { tier: commit, run: {|c| cd ($c.root | path join looprail); logged $c go mod tidy -diff | ignore } }
    parity: { generates: true, tier: commit, run: {|c| go-tests $c parity } }
    structure: { generates: true, tier: commit, run: {|c| go-tests $c structure } }
    python-lint: { tier: commit, run: {|c| python-lint $c } }
    python-format: { tier: commit, run: {|c| python-format $c } }
    python-types: { tier: commit, run: {|c| python-types $c } }
    python-unit: { tier: commit, run: {|c| python-unit $c } }
    generated: { generates: true, tier: push, run: {|c| go-tests $c generated } }
    format: { generates: true, tier: push, run: {|c| go-tests $c format } }
    std: { generates: true, tier: push, run: {|c| go-tests $c std } }
    mcp: { generates: true, tier: push, run: {|c| go-tests $c mcp } }
    acp: { generates: true, tier: push, run: {|c| go-tests $c acp } }
    shell: { generates: true, tier: push, run: {|c| go-tests $c shell } }
    web: { generates: true, tier: push, run: {|c| go-tests $c web } }
    structure-vocabulary: { generates: true, tier: push, run: {|c| go-tests $c structure-vocabulary } }
    tooling: { generates: true, tier: push, run: {|c| tooling $c } }
    looprails: { generates: true, tier: push, run: {|c| looprails $c } }
    security: { tier: push, run: {|c| security $c } }
    python-dist: { generates: true, tier: push, run: {|c| python-dist $c } }
    nix-build: {
      tier: push
      run: {|c|
        let sources = go-packages $c.root nix_build_sources
        if $c.changes != null and not ($c.changes | any {|p| relevant $sources $p }) {
          print --stderr=$c.json "No change reaches what the packages are built from; skipping package builds."
          return
        }
        if not $c.staged {
          let omitted = git-files $c.root ls-files --others --exclude-standard | where {|p| relevant $sources $p }
          if ($omitted | is-not-empty) {
            error make --unspanned { msg: $"Git flakes omit untracked build inputs; review and stage them yourself before this check:\n($omitted | str join "\n")" }
          }
        }
        cd $c.root
        let flake = if $c.staged { $"path:($c.root)?lastModified=($c.timestamp)" } else { "." }
        let packages = go-packages $c.root nix_build | each {|p| $"($flake)#($p)" }
        logged $c nix build --no-link --no-update-lock-file ...$packages | ignore
      }
    }
  }
}

# What is wrong with the tiers of CHECKS: each check that has no tier, or one
# that is not in tiers.
export def tier-problems [checks: record] {
  $checks | transpose name check | each {|e|
    let tier = if ($e.check | describe) =~ '^record' { $e.check.tier? } else { null }
    if $tier == null {
      $"($e.name) has no hook tier; give it one of: ($tiers | str join ', ')."
    } else if $tier not-in $tiers {
      $"($e.name) has the hook tier ($tier), which is not one of: ($tiers | str join ', ')."
    }
  } | compact
}

# The names of the checks in TIER, in registry order. Fails when any check's
# tier is missing or unknown, so a hook never leaves a check out unseen.
export def tier-checks [tier: string, --registry: record] {
  let checks = $registry | default (registry)
  let problems = tier-problems $checks
  if ($problems | is-not-empty) { error make --unspanned { msg: ($problems | str join "\n") } }
  $checks | transpose name check | where {|e| $e.check.tier == $tier } | get name
}

# A null change set means full coverage, including when no base is available.
def changes [top: path, staged: bool] {
  if $env.CI? != null { return null }
  if $staged { return (git-files $top diff --cached --no-renames --name-only) }
  let base = merge-base $top
  if $base != null { changed-files $top $base }
}

export def selected-checks [top: path, names: list<string>, --staged] {
  let files = changes $top $staged
  if $files == null { return $names }
  try {
    let config = if $staged {
      ^git -C $top show $":($packages_file)" | from toml
    } else { go-packages $top }
    checks-for-files $names $config $files
  } catch {|e|
    print --stderr $"Cannot select checks from ($packages_file), running the full selection: ($e.msg)"
    $names
  }
}

export def checks-for-files [names: list<string>, config: record, files: list<string>] {
  # Main's scripts also run in worktrees from before check_paths existed.
  if $config.check_paths? == null { return $names }
  let skipped = $config.check_paths | transpose checks pattern | where {|rule| not ($files | any {|file| $file =~ $rule.pattern }) }
    | each {|rule| $rule.checks | split row " " } | flatten
  # The local exception for Go and documentation edits leaves all other
  # package inputs governed by the same list as the named nix-build check.
  let build = $files | any {|file|
    $file !~ '^looprail/.*\.go$|^(docs|site/mds)/.*\.md$' and (relevant $config.nix_build_sources $file)
  }
  $names | where {|name| $name not-in $skipped and ($name != "nix-build" or $build) }
}

# This must work even when the package file itself is broken.
def generation-checks [] {
  registry | transpose name check | where {|c| $c.check.generates? == true } | get name
}

# Share generated inputs within a sequential batch too. On failure let the
# individual checks retry and record diagnostics in the usual way.
export def prepare-checks [top: path, names: list<string>] {
  let builds = generation-checks
  if not ($names | any {|name| $name in $builds }) { return false }
  try { go-generate $top | ignore; true } catch { false }
}

# Where the check NAME exports TOP's index with --staged: the same folder on
# every run, in the user's cache, since go vet and staticcheck cache their
# results by path and a fresh folder would redo them at each commit. Two
# staged runs of one check in one checkout at once share it.
export def staged-dir [top: path, name: string] {
  let cache = $env.XDG_CACHE_HOME? | default ($env.HOME | path join .cache)
  $cache | path join looprail-staged ($top | hash md5 | str substring 0..7) $name
}

# Runs the check NAME against TOP and returns its error, or null when it passed.
def run-one [top: path, name: string, check: closure, staged: bool, json: bool, context: record] {
  let temp = ^mktemp -d -t looprail-check.XXXXXX | str trim
  let log = $temp | path join diagnostics
  "" | save --raw $log
  let snapshot = staged-dir $top $name
  let error = try {
    let target = if $staged { $snapshot } else { $top }
    let timestamp = if $staged {
      rm --recursive --force $snapshot
      mkdir $snapshot
      export-index $top $snapshot
    } else { "0" }
    do $check ($context | merge { root: $target, top: $top, log: $log, staged: $staged, json: $json, timestamp: $timestamp })
    null
  } catch {|e| { msg: $e.msg, log: (open --raw $log) } }
  if $staged { rm --recursive --force $snapshot }
  rm --recursive --force $temp
  $error
}

# Runs the named checks in order. A check that fails runs once more on its
# own, and passes if that run passes. It writes .tmp/checks/<name>.failure
# for each that fails both runs, .tmp/checks/<name>.flaky with the first
# failure for each that passed only on the rerun, and removes the file it did
# not write. Returns one result per check in execution order.
export def check-runs [top: path, names: list<string>, --staged, --json, --registry: record, --all, --prepared, --all-refs, --independent] {
  let context = {
    changes: (if not $all { changes $top $staged })
    prepared: ($prepared and not $staged)
    all_refs: $all_refs
    independent: $independent
  }
  let checks = $registry | default (registry)
  let dir = failure-dir $top
  mkdir $dir
  $names | each {|name|
    let failure = $dir | path join $"($name).failure"
    let flaky = $dir | path join $"($name).flaky"
    print --stderr=$json $"==> ($name)"
    let first = run-one $top $name ($checks | get $name | get run) $staged $json $context
    if $first == null {
      rm --force $failure $flaky
      return { name: $name, status: passed, report: "" }
    }
    let report = {|e| $e.log + $"($name): ($e.msg)\n" }
    print --stderr --no-newline $"($name): ($first.msg)\n"
    print --stderr $"==> ($name) failed; running it once more"
    let second = run-one $top $name ($checks | get $name | get run) $staged $json $context
    if $second == null {
      rm --force $failure
      let text = do $report $first
      $text | save --raw --force $flaky
      print --stderr $"($name): flaky, it failed and then passed; the first failure is in ($flaky)"
      { name: $name, status: flaky, report: $text }
    } else {
      rm --force $flaky
      print --stderr --no-newline $"($name): ($second.msg)\n"
      let text = do $report $second
      $text | save --raw --force $failure
      { name: $name, status: failed, report: $text }
    }
  }
}

# The names of the checks check-runs finds failed.
export def run-checks [top: path, names: list<string>, --staged, --registry: record, --prepared, --all-refs] {
  let checks = $registry | default (registry)
  let results = check-runs $top $names --staged=$staged --registry $checks --prepared=$prepared --all-refs=$all_refs
  $results | where status == failed | get name
}

export def results-json [name: string, results: list<record>] {
  let output = if $name == "all" { { checks: $results } } else { $results | first }
  $output | to json --raw
}

# List registered checks as JSON.
export def "main check list" [
  --affected # select local checks and report their names for test affected
  --independent # keep checks that can run after Go generation fails
  --all # include every check
] {
  let names = registry | columns
  let candidates = if $affected and not $all { selected-checks (root) $names } else { $names }
  let selected = if $independent {
    let builds = generation-checks
    $candidates | where {|name| $name not-in $builds }
  } else { $candidates }
  let output = { checks: ($selected | each {|name| { name: $name } }) }
  if $affected { $output | insert checked ($selected | str join ",") } else { $output } | to json --raw
}

# What `check` takes as its name: all, or a check's name. Its completions list
# them.
export def check-words [] { ["all" ...(registry | columns)] }

# Run a named check or the checks affected by local changes.
# Use check all or check --all for the full set that CI runs.
#
# A failed check runs once more; failing again, it writes
# .tmp/checks/<name>.failure with its output, for a person, and exits 1.
# Passing only on the rerun, it writes .tmp/checks/<name>.flaky with the
# first failure instead, and passes.
export def "main check" [
  name?: string@check-words
  --all # ignore path filters, including those in security and nix-build
  --prepared # go generate already ran in this checkout
  --independent # generation failed, run only the independent part of security
  --staged # check an isolated export of the Git index
  --json # write the check results as JSON on stdout
  --state # append the failed results to a looprail's failures state and exit 0
] {
  let full = $all or $name == "all"
  let name = $name | default "all"
  let names = if $name == "all" { registry | columns } else { [$name] }
  let unknown = $names | where {|n| $n not-in (registry | columns) }
  if ($unknown | is-not-empty) {
    print --stderr $"Unknown check: ($unknown | str join ', '). Use looprail-dev check list."
    exit 1
  }
  let top = root
  let selected = if $name == "all" and not $full { selected-checks $top $names --staged=$staged } else { $names }
  let ready = $prepared or ($name == "all" and not $staged and (prepare-checks $top $selected))
  let results = check-runs $top $selected --staged=$staged --json=$json --all=$full --prepared=$ready --independent=$independent
  if $json {
    print (results-json $name $results)
  }
  let failed = $results | where status == failed
  if $state {
    for result in $failed { lr-append-state failures ($result | to json --raw) }
  }
  if ($failed | is-not-empty) {
    print --stderr $"Failed: ($failed | get name | str join ', ')"
    if not $state { exit 1 }
  }
}
