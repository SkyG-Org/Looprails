use cli.nu [no-command]
use shared.nu [sanitize-branch]

# Prepare a task without a source issue.
export def --wrapped "main task" [...words: string] { no-command task $words }

def task-branch [task: string] {
  if ($task | str trim | is-empty) { error make --unspanned { msg: "A task needs text." } }
  $"task/($task | hash sha256 | str substring 0..<12)"
}

# Look up an open pull request for this exact task.
export def "main task pr" [task: string] {
  let branch = task-branch $task
  let prs = ^gh pr list --state open --head $branch --json url,baseRefName,isCrossRepository | from json | where isCrossRepository == false
  let pr = $prs | get -o 0
  { found: ($pr != null), branch: $branch, url: ($pr.url? | default ""), base: ($pr.baseRefName? | default "") } | to json --raw
}

# Build the worktree and nested looprail inputs from the original task.
export def "main task read" [
  task: string
  root: string = ".worktrees"
  --base: string = "main"
  --reuse: string = ""
] {
  let branch = task-branch $task
  let title = $task | str trim | lines | first | str substring --grapheme-clusters 0..<72
  let worktree = $root | path join (sanitize-branch $branch)
  let remote = $"origin/($base)"
  let continuing = $reuse == $branch
  let brief = if $continuing { $"($task)\n\nBuild on the earlier commits on ($branch) as part of this change." } else { $task }
  let item = { task: $brief, worktree: $worktree, merge_main: $title, base: $remote, remote: $remote, checkpoint: true }
  {
    title: $title, branch: $branch, worktree: $worktree, task: $brief
    start: (if $continuing { $"origin/($branch)" } else { $remote })
    items: [$item]
    catch_up: (if $continuing { [($item | reject base | insert resolve true)] } else { [] })
  } | to json --raw
}
