#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

# Prints editor=false when only the website's pages changed (site/ and the scripts that build
# them), else editor=true, for CI's `changes` job. Whatever cannot be compared counts as changed.
set -euo pipefail

base=''
case "${EVENT:-}" in
  pull_request) base=${PR_BASE:-} ;;
  push) base=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1" --jq '.workflow_runs[0].head_sha // empty' || true) ;;
esac

editor=true
if [ -n "$base" ] && files=$(git diff --name-only --no-renames "$base" HEAD) && [ -n "$files" ]; then
  echo "compared with $base:" >&2
  echo "$files" >&2
  grep -qvE '^(site/|scripts/site/|scripts/add-site\.mjs$)' <<< "$files" || editor=false
fi
echo "editor=$editor"
