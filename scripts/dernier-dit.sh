#!/usr/bin/env bash
# What an open alert issue says last: the last comment of the workflows, else the text of the issue.
# The « Alerte … » steps of collect.yml compare it with tonight's text, to say nothing twice (#1190).
#   scripts/dernier-dit.sh <issue number>      (GH_TOKEN, GITHUB_REPOSITORY)
# --paginate: the API gives 30 comments a page, the oldest first. --jq is applied to each page apart,
# hence one id per line and `tail`, never `last` in the filter. pipefail: a page that cannot be read
# stops the step, as a failed `gh` does.
set -euo pipefail
issues="repos/$GITHUB_REPOSITORY/issues"
id=$(gh api --paginate "$issues/$1/comments?per_page=100" --jq '.[] | select(.user.login == "github-actions[bot]") | .id' | tail -n 1)
if [ -n "$id" ]; then
  gh api "$issues/comments/$id" --jq .body
else
  gh api "$issues/$1" --jq .body
fi
