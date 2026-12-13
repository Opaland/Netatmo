#!/usr/bin/env bash
# #837: the checkouts keep no credential (persist-credentials: false), so a dependency installed
# earlier in the job cannot push. A step that pushes gets the token in its own environment,
# GIT_PUSH_TOKEN: ${{ github.token }}, and runs its git command through `avec_jeton`, which hands
# the token to that one command (an HTTP header for github.com, from the environment, never in
# the command line nor in .git/config). Without GIT_PUSH_TOKEN the command runs as is (local use).
#
#   . scripts/git-jeton.sh
#   avec_jeton git push origin HEAD:main

avec_jeton() {
  if [ -z "${GIT_PUSH_TOKEN:-}" ]; then
    "$@"
    return
  fi
  local auth
  auth=$(printf 'x-access-token:%s' "$GIT_PUSH_TOKEN" | base64 | tr -d '\n')
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::add-mask::$auth"; fi
  GIT_CONFIG_COUNT=1 \
    GIT_CONFIG_KEY_0="http.https://github.com/.extraheader" \
    GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $auth" \
    "$@"
}
