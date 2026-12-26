# A GitHub issue read as the work for ticket-single.
use cli.nu [no-command]
use shared.nu [sanitize-branch]

# Commands that read a GitHub issue as the work, or find its pull request.
export def --wrapped "main ticket" [...words: string] { no-command ticket $words }

# An issue as task text, from gh's JSON for it: its title, its body and its comments.
export def issue-text [issue: record] {
  let comments = $issue.comments | each {|c| $"**($c.author.login)**: ($c.body)" }
  [
    $"# ($issue.title)"
    ($issue.body | default "")
    ...(if ($comments | is-empty) { [] } else { ["## Comments" ...$comments] })
  ] | where {|p| $p | is-not-empty } | str join "\n\n"
}

# The branch type of each issue type.
const branch_types = { Bug: "bug", Task: "chore", Feature: "feature" }

# The work an issue gives, from gh's JSON for it. REUSE, when given, is the
# branch of an earlier pull request the work continues on, instead of a new one.
export def ticket-of [issue: record, root: string, base: string = "main", prefix: string = "", reuse: string = ""] {
  let issue_type = $issue | get --optional issueType.name | default ""
  let type = if ($prefix | is-not-empty) { $prefix } else { $branch_types | get --optional $issue_type | default "feature" }
  let slug = $issue.title | str lowercase | str replace --all --regex '[^a-z0-9]+' '-' | str substring 0..39 | str trim --char '-'
  let reusing = $reuse | is-not-empty
  let branch = if $reusing { $reuse } else { $"($type)/($issue.number)/($slug)" }
  let worktree = $root | path join (sanitize-branch $branch)
  let task = if $reusing {
    [(issue-text $issue) "## Earlier work" $"The branch ($branch) already holds work on this issue, from an earlier pull request. Its commits are part of the change: build on them and finish what is left."] | str join "\n\n"
  } else { issue-text $issue }
  let remote = $"origin/($base)"
  {
    issue: $issue.number, title: $issue.title, branch: $branch, worktree: $worktree, task: $task
    start: (if $reusing { $"origin/($branch)" } else { $remote })
  }
}

# Read an open GitHub issue as the work for ticket-single.
#
# The branch is <type>/<issue>/<slug>: the type comes from the issue type,
# bug for a Bug, chore for a Task and feature for a Feature or an issue with
# none, whatever its labels, and the slug is its title, lowercase, at most 40
# characters. The worktree is ROOT/<the branch as one folder name>. The task
# is the issue with its comments. Prints {"issue", "title", "branch",
# "worktree", "task", "start"}. The worktree starts at origin/<base>
# unless --reuse names an existing branch. In that case start points to
# that remote branch and the task includes its earlier work.
export def "main ticket read" [
  issue: int # the issue's number
  root: string = ".worktrees" # the folder the worktrees live in
  --base: string = "main" # the branch the change merges into
  --prefix: string = "" # the first part of the branch, instead of the issue's type
  --reuse: string = "" # the branch of an earlier pull request to continue on
] {
  let found = ^gh issue view $issue --json number,title,body,comments,issueType,state | from json
  if $found.state != "OPEN" {
    error make --unspanned { msg: $"Issue #($issue) is ($found.state | str lowercase), not open." }
  }
  ticket-of $found $root $base $prefix $reuse | to json --raw
}

# The pull requests of PRS, from gh's JSON for them, that are for ISSUE: from
# this repo, not a fork, on a <type>/<issue>/<slug> branch, or with a body that
# names the issue after a closing keyword or "Part of", as `pr open` writes it.
export def prs-for [prs: list, issue: int] {
  let n = $issue | into string
  let branch = '^[^/]+/' + $n + '/'
  let named = '(?i)\b(close[sd]?|fix(e[sd])?|resolve[sd]?|part of)\s+#' + $n + '\b'
  $prs | where {|p| not $p.isCrossRepository and ($p.headRefName =~ $branch or ($p.body | default "") =~ $named) }
}

# Find the open pull request for an issue, into any branch.
#
# A pull request is for the issue when it comes from this repo, not a fork,
# and its branch is <type>/<issue>/<slug> or its body names the issue after a
# closing keyword or "Part of". When several are, the one updated last is
# given and the others are named on stderr. Prints {"found", "url", "branch",
# "base"}, with found false and the strings empty when there is none.
export def "main ticket pr" [
  issue: int # the issue's number
] {
  let prs = ^gh pr list --state open --limit 1000 --json number,url,headRefName,baseRefName,body,isCrossRepository,updatedAt | from json
  let found = prs-for $prs $issue | sort-by updatedAt --reverse
  if ($found | length) > 1 {
    print --stderr $"Issue #($issue) has ($found | length) open pull requests: ($found | get url | str join ', '). The one updated last is offered."
  }
  if ($found | is-empty) {
    { found: false, url: "", branch: "", base: "" } | to json --raw
  } else {
    let pr = $found.0
    { found: true, url: $pr.url, branch: $pr.headRefName, base: $pr.baseRefName } | to json --raw
  }
}
