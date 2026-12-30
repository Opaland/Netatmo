#!/usr/bin/env bash
# What changed between the last words of an alert issue (scripts/dernier-dit.sh) and tonight's lines, for
# the « Alerte … » steps of collect.yml (#1190). Whole « - … » lines are compared, whatever their order:
# as a piece of text, « A » was found in « A and B », so the end of B was not told, nor its return later.
#   scripts/lignes-changees.sh "<last words>" "<tonight's lines>"
# Prints « nouvelle » (a line not said yet), « retiree » (only a line said before is gone), or nothing.
set -euo pipefail
lines() { printf '%s\n' "$1" | grep '^- ' | sort -u || true; }
said=$(lines "$1")
now=$(lines "$2")
if [ -n "$(comm -13 <(printf '%s\n' "$said") <(printf '%s\n' "$now"))" ]; then
  echo nouvelle
elif [ -n "$(comm -23 <(printf '%s\n' "$said") <(printf '%s\n' "$now"))" ]; then
  echo retiree
fi
