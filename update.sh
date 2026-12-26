#!/usr/bin/env bash
# Installs the newest signed release on this machine. A timer runs it, or you do. See SETUP.md, "Releases".
# Only tags signed with a key from release.signers count, so pushing to the repository changes no board.
set -euo pipefail
app=${WORKBOARD:-/opt/workboard} etc=${WORKBOARD_ETC:-/etc/workboard}
cd "$app"
[ ! -f "$etc/env" ] || { set -a; . "$etc/env"; set +a; }
if [ -f "$etc/deploy_key" ]; then
  export GIT_SSH_COMMAND="ssh -i $etc/deploy_key -o IdentitiesOnly=yes -o UserKnownHostsFile=$etc/known_hosts -o StrictHostKeyChecking=yes"
  git --git-dir=repo.git fetch -q --prune --prune-tags --force origin '+refs/heads/main:refs/heads/main' '+refs/tags/*:refs/tags/*'
fi
now=$(basename "$(readlink current 2>/dev/null || echo v0)")
new=
for tag in $(git --git-dir=repo.git tag -l 'v[0-9]*' --sort=-v:refname); do
  [[ $tag =~ ^v[0-9]+$ ]] && [ "${tag#v}" -gt "${now#v}" ] || continue
  [ "$tag" != "$(cat failed 2>/dev/null)" ] || continue
  # The signed text names its tag, so an old release cannot come back under a new number.
  [ "$(git --git-dir=repo.git cat-file tag "$tag" 2>/dev/null | sed -n 's/^tag //p' | head -1)" = "$tag" ] || continue
  git --git-dir=repo.git -c gpg.format=ssh -c gpg.ssh.allowedSignersFile="$etc/release.signers" verify-tag "$tag" 2>/dev/null || continue
  new=$tag; break
done
[ "${1:-}" != --check ] || { echo "$new"; exit; }
[ -n "$new" ] || { [ -t 1 ] && echo "$now is the newest release"; exit 0; }

rm -rf releases/next; install -d -m 755 releases/next deps
git --git-dir=repo.git archive "$new" | tar -xC releases/next; echo "$new" > releases/next/VERSION
# Libraries live once per package-lock.json, so an ordinary update copies nothing.
deps=deps/$(sha256sum releases/next/package-lock.json | cut -c1-12)
if [ ! -d "$deps" ]; then
  rm -rf deps/next; install -d -m 755 deps/next; cp releases/next/package{,-lock}.json deps/next/
  (cd deps/next && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null); chmod -R u=rwX,go=rX deps/next; mv deps/next "$deps"
fi
ln -s "../../$deps/node_modules" releases/next/node_modules; chmod -R u=rwX,go=rX releases/next
rm -rf "releases/$new"; mv releases/next "releases/$new"
# A version that does not even load never touches the running board.
(cd "releases/$new" && runuser -u workboard -- "$(command -v node)" --input-type=module -e "await import('$app/releases/$new/server.js')") || { echo "$new" > failed; echo "$new does not load. Still running $now."; exit 1; }
[ "$now" = v0 ] || systemctl start workboard-backup.service
use() { ln -sfn "releases/$1" next; mv -T next current; systemctl restart workboard; }
# It answers a stranger with 400. That is enough to know it runs.
up() { for _ in $(seq 40); do sleep 1; [ "$(curl -s ${BOARD_SOCKET:+--unix-socket "$BOARD_SOCKET"} -o /dev/null -w '%{http_code}' http://127.0.0.1:4827/)" = 400 ] && return; done; return 1; }
use "$new"
if up; then echo "Now running $new"; ls -d releases/v* | sort -V | head -n -3 | xargs -r rm -rf
else echo "$new" > failed; use "$now"; echo "$new did not start. Back on $now."; exit 1; fi
