#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

# Prints editor=false when only the website's pages (site/ and the scripts that build them),
# the documentation or our own version number changed, else editor=true, for CI's `changes`
# job. Whatever cannot be compared counts as changed.
set -euo pipefail

base=''
case "${EVENT:-}" in
  pull_request) base=${PR_BASE:-} ;;
  push) base=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1" --jq '.workflow_runs[0].head_sha // empty' || true) ;;
esac

# The file at a commit without our own version number.
unversioned() {
  case "$2" in
    package.json) git show "$1:$2" | jq -S 'del(.version)' ;;
    package-lock.json) git show "$1:$2" | jq -S 'del(.version, .packages[""].version)' ;;
    *) git show "$1:$2" | sed -E '/^(version|appVersion):/d' ;;
  esac
}

needs_editor() {
  local file before after
  while read -r file; do
    case "$file" in
      site/* | scripts/site/* | scripts/add-site.mjs) ;;
      README.md | CHANGELOG.md | docs/*.md) ;;
      package.json | package-lock.json | charts/edentext/Chart.yaml)
        before=$(unversioned "$base" "$file") && after=$(unversioned HEAD "$file") && [ "$before" = "$after" ] || return 0 ;;
      *) return 0 ;;
    esac
  done <<< "$files"
  return 1
}

editor=true
if [ -n "$base" ] && files=$(git diff --name-only --no-renames "$base" HEAD) && [ -n "$files" ]; then
  echo "compared with $base:" >&2
  echo "$files" >&2
  needs_editor || editor=false
fi
echo "editor=$editor"
