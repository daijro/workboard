#!/usr/bin/env bash
set -eu
[[ -t 0 ]] || exit 1
read -rsp 'New owner password (14+ characters): ' first
echo
read -rsp 'Repeat password: ' second
echo
[[ "$first" == "$second" ]] || { echo 'Passwords differ'; exit 1; }
printf '%s' "$first" | node local.mjs password
