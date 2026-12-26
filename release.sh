#!/usr/bin/env bash
# Tests main, signs it as the next release and publishes it. Every board installs it within five minutes.
set -euo pipefail
key=${WORKBOARD_RELEASE_KEY:-$HOME/.config/workboard/release_key}
[ "$(git branch --show-current)" = main ] && [ -z "$(git status --porcelain)" ] || { echo 'Commit your changes on main first.'; exit 1; }
git fetch -q --tags origin
git merge-base --is-ancestor origin/main HEAD || { echo 'GitHub has newer commits. Run git pull, look at them, then release again.'; exit 1; }
last=$(git tag -l 'v[0-9]*' --sort=-v:refname | head -1); tag=v$(( ${last#v} + 1 ))
changes=$(git log --format='%h %an: %s' ${last:+"$last..HEAD"} | head -40)
[ -n "$changes" ] || { echo "Nothing new since $last."; exit; }
printf '%s contains:\n%s\n\n' "$tag" "$changes"
# Your signature vouches for everything in here, so commits by others need a look first.
others=$(git log --no-merges --format='%h %an: %s' ${last:+"$last..HEAD"} | grep -v "^[0-9a-f]* $(git config user.name): " || true)
if [ -n "$others" ] && [ "${1:-}" != --reviewed ]; then
  printf 'Not by you:\n%s\n\nRead them with git show, then run: npm run release -- --reviewed\n' "$others"; exit 1
fi
log=$(mktemp); trap 'rm -f "$log"' EXIT
npm test > "$log" 2>&1 || { grep -E '^✖|Error' "$log" | head; echo 'Tests failed. Nothing was published.'; exit 1; }
git -c gpg.format=ssh -c user.signingkey="$key" tag -s "$tag" -m "$changes"
git push -q --atomic origin main "$tag"
echo "Published $tag. Boards install it within five minutes."
