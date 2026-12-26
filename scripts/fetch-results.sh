#!/bin/bash
# Gets published results from this repository's branches, one folder for each event:
#   scripts/fetch-results.sh site.json     with {"results": {"chair": ["chair-final"], "backs": ["backs-pilot-2"]}}
# Finished results come from results/<name>, unfinished ones from the live branches.
# Several experiments about one event are put together. The leagues are not played in the cloud: their results are files of
# this repository, in leagues/<event>. The last line it prints is the value for RUNS.
set -euo pipefail
jq -r '.results | to_entries[] | .key as $set | .value[] | "\($set) \(.)"' "$1" | while read -r set name; do
  mkdir -p "runs/$set"
  refs="refs/heads/results/$name"
  git ls-remote --exit-code --heads origin "$refs" > /dev/null || refs=$(git ls-remote --heads origin "refs/heads/live/$name/*" | cut -f2)
  for ref in $refs; do
    git fetch -q --depth 1 origin "$ref"
    git archive FETCH_HEAD | tar x -C "runs/$set"
  done
  if [ -d "leagues/$set" ]; then
    mkdir -p "runs/$set/league"
    cp "leagues/$set/"*.json "runs/$set/league/"
  fi
  echo "$set: $(ls "runs/$set" | tr '\n' ' ')" >&2
done
jq -r '[.results | keys_unsorted[] | "runs/" + .] | join(",")' "$1"
