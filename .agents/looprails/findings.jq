def once: reduce .[] as $x ([]; if index([$x]) == null then . + [$x] else . end);
def merged: reduce .[] as $f ([];
  (map(.title) | index([$f.title])) as $i
  | if $i == null then . + [$f]
    else .[$i].files = ((.[$i].files // []) + ($f.files // []) | once)
      | .[$i].evidence = ((.[$i].evidence // []) + ($f.evidence // []) | once) end);
def heading: (if (.category // "") != "" then "\(.category): " else "" end) + .title;
.issue as $issue | .title as $title | .pr as $pr | .commit as $commit
| ($pr | split("/") | last | tonumber? // null) as $review
| (if $issue == null then "PR #\($review)" else "#\($issue)" end) as $source
| (.must_fix | merged) as $found
| if ($found | length) == 0 then {needed: false, title: "", body: "", evidence: [], labels: []}
  else {needed: true,
    title: "🚨 Follow-ups for \($source): \($title)",
    body: (["## Summary", "The review of \($source) left these must-fix findings. The change merged in \($pr).",
            "## Must-fix", ($found | map("### \(heading)\n\n\(.body)") | join("\n\n")),
            "## Acceptance criteria", "Each finding is fixed, or closed with a reason."] | join("\n\n")),
    evidence: [$found[] | {heading: heading, category: (.category // ""), evidence: (.evidence // []), commit: $commit}
               + (if $review == null then {} else {review: $review} end)],
    labels: (["review-finding"] + [$found[] | .category // "" | select(. != "") | "review:\(.)"] | once)
  } end
