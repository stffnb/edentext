#!/bin/bash
# All test legs strictly one after another (the machine crashed under parallel browser load).
# usage: bash plan/legs.sh [extra parity args, e.g. --no-cache]; run from a worktree's root.
# Needs soffice on PATH (LO_PATH), the local corpus beside the repo (../edentext-testdocs or
# EDENTEXT_TESTDOCS) and the Georgia twin fonts (see PLAN.md, "Testumgebung").
export PATH=${LO_PATH:-/opt/libreoffice26.8/program}:$PATH
LOGS=${LOGS:-${EDENTEXT_TESTDOCS:-$(cd .. && pwd)/edentext-testdocs}/.legs}
FONTS=${FONTS:-$LOGS/fonts/fonts.conf}
mkdir -p "$LOGS"
run(){ "$@" > "$LOGS/int-$NAME.log" 2>&1; echo "== $NAME exit $? ✓$(grep -c '✓' $LOGS/int-$NAME.log) ✗$(grep -c '^✗' $LOGS/int-$NAME.log)"; }
NAME=check;  run npm run check;  tail -1 $LOGS/int-check.log
NAME=test;   run npm test;       grep -E "Test Files|Tests |FAIL" $LOGS/int-test.log | head -8
NAME=build;  run npm run build
NAME=smoke;  SMOKE_PORT=4701 run npm run test:smoke
NAME=dom;    DOM_PORT=4702 run npm run test:dom; grep '^✗' $LOGS/int-dom.log | head -5
NAME=domff;  BROWSER=firefox DOM_PORT=4706 run npm run test:dom; grep '^✗' $LOGS/int-domff.log | head -5
NAME=lo;     run npm run test:lo; grep -E "Test Files|Tests |FAIL" $LOGS/int-lo.log | head -5
NAME=monkey; MONKEY_PORT=4703 run npm run test:monkey
NAME=layout; LAYOUT_PORT=4704 run npm run test:layout; grep '^✗' $LOGS/int-layout.log | cut -c1-110
NAME=parity; FONTCONFIG_FILE=$FONTS PARITY_PORT=4705 run npm run test:parity -- "$@"; grep -E "^causes|^by kind|FAILED|\(was [0-9]+, " $LOGS/int-parity.log | cut -c1-140
echo "== all done"
