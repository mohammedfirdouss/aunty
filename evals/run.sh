#!/bin/sh
# Grade Aunty with the real Claude: evals/run.sh [--only visit] [--times 1] [--visit-times 1]
# CODE=/another/folder evals/run.sh    grades that copy of the code instead of this one
# EVAL_ALLOWANCE=2 evals/run.sh        raises the total, in dollars, that all eval runs together may spend
# It works in ~/aunty-eval on the Sprite. In ~/aunty it only adds one line to the spending record.
set -e
here=$(cd "$(dirname "$0")" && pwd)
code=${CODE:-$here/..}
sprite=${SPRITE:-aunty}
fly sprites exec -s "$sprite" -- sh -c 'rm -rf ~/aunty-eval/code ~/aunty-eval/visits; mkdir -p ~/aunty-eval/code/evals; ln -s ~/aunty/node_modules ~/aunty-eval/code/node_modules'
(cd "$code" && COPYFILE_DISABLE=1 tar --no-xattrs -czf - ./*.mjs package.json public) | fly sprites exec -s "$sprite" --stdin -- sh -c 'tar xzf - -C ~/aunty-eval/code'
(cd "$here" && COPYFILE_DISABLE=1 tar --no-xattrs -czf - ./*.mjs) | fly sprites exec -s "$sprite" --stdin -- sh -c 'tar xzf - -C ~/aunty-eval/code/evals'
fly sprites exec -s "$sprite" -- sh -c "cd ~/aunty-eval/code && EVAL_HOME=~/aunty-eval EVAL_BILL_TO=~/aunty/.data/spend.jsonl EVAL_ALLOWANCE=${EVAL_ALLOWANCE:-1.5} node evals/run.mjs $*"
# Every answer in full, for reading by hand.
mkdir -p "$here/../.data"
fly sprites exec -s "$sprite" -- sh -c 'cat ~/aunty-eval/last.json' > "$here/../.data/evals-last.json"
echo "Full answers: .data/evals-last.json"
