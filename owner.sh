#!/usr/bin/env bash
set -eu
[[ -t 0 ]] || exit 1
current='' name=''
enrolled=$(node local.mjs enrolled)
if [[ "$enrolled" == yes ]]; then
  read -rsp 'Password already set. Enter current password to change it, or Ctrl+C to cancel: ' current
  echo
else
  read -rp 'Your name, as others will see it: ' name
fi
read -rsp 'New owner password (14+ characters): ' first
echo
read -rsp 'Repeat password: ' second
echo
[[ "$first" == "$second" ]] || { echo 'Passwords differ'; exit 1; }
printf '%s\n%s\n%s' "$current" "$first" "$name" | node local.mjs password
