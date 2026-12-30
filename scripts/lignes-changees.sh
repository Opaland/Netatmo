#!/usr/bin/env bash
# What changed between the last words of an alert issue (scripts/dernier-dit.sh) and tonight's lines, for
# the « Alerte … » steps of collect.yml (#1190). Whole « - … » lines are compared, whatever their order:
# as a piece of text, « A » was found in « A and B », so the end of B was not told, nor its return later.
#   scripts/lignes-changees.sh "<last words>" "<tonight's lines>"
# Prints « nouvelle » (a line not said yet), « retiree » (only a line said before is gone), or nothing.
# A count lower in an otherwise equal line (« 2 radiateurs … », then « 1 radiateur … ») is « retiree ».
#   scripts/lignes-changees.sh --gardees "<last words>" "<tonight's lines>"
# Prints the lines said before that tonight's do not speak of, whatever their count.
set -euo pipefail
export LC_ALL=C # one order for `sort` and `comm`
# « - 2 modules x » becomes « - 1 module x » and « - 2 module x »: a lower count is a part of a higher one
lines() {
  printf '%s\n' "$1" | grep '^- ' | awk '{
    for (i = 2; i <= NF; i++) if ($i ~ /^[1-9][0-9]?$/) {
      n = $i
      for (j = i + 1; j <= NF; j++) sub(/s$/, "", $j)
      for (k = 1; k <= n; k++) { $i = k; print }
      next
    }
    print
  }' | sort -u || true
}
if [ "${1:-}" = --gardees ]; then
  tonight=$(lines "$3")
  { printf '%s\n' "$2" | grep '^- ' || true; } | while IFS= read -r line; do
    [ -n "$(comm -12 <(lines "$line") <(printf '%s\n' "$tonight"))" ] || printf '%s\n' "$line"
  done
  exit 0
fi
if [ -n "$(comm -13 <(lines "$1") <(lines "$2"))" ]; then
  echo nouvelle
elif [ -n "$(comm -23 <(lines "$1") <(lines "$2"))" ]; then
  echo retiree
fi
