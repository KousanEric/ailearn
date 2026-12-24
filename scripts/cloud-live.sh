#!/bin/bash
# Used by .github/workflows/train.yml: shows how far this AI is, every five minutes, in a branch of its own.
# With the word "once" it shows it right now and ends.
# The branch is always overwritten and is deleted when the results are stored.
set -u
show() {
  copy=$(mktemp -d)
  cp -r runs/cloud/. "$copy"
  find "$copy" \( -name state.bin -o -name '*.tmp' \) -delete
  (
    cd "$copy" || exit
    git init -q
    git add -A
    git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit -qm 'Live'
    git push -qf "https://x-access-token:$TOKEN@github.com/$GITHUB_REPOSITORY" "HEAD:refs/heads/live/$NAME/$ROOM-s$SEED"
  ) || echo 'not shown this time'
  rm -rf "$copy"
}

if [ "${1:-}" = once ]; then
  show
  exit
fi
pause=60
while sleep $pause; do
  pause=300
  show
done
