#!/bin/sh
set -eu
umask 077
cd /app
export TZ=Asia/Shanghai
delay=300
child=
trap 'if [ -n "$child" ]; then kill "$child" 2>/dev/null || :; fi; exit 0' TERM INT
while :; do
  phase=sync
  [ -f /app/db/macmini-history.completed ] || phase=history
  if [ -f /app/log/macmini-current.log ]; then
    mv /app/log/macmini-current.log /app/log/macmini-previous.log
  fi
  echo "$(date -u +%FT%TZ) phase=$phase starting"
  node /app/deploy/macmini/run.cjs "$phase" >/app/log/macmini-current.log 2>&1 &
  child=$!
  code=0
  wait "$child" || code=$?
  child=
  if [ "$code" -eq 78 ]; then
    echo "$(date -u +%FT%TZ) phase=$phase blocked=global_privacy_consent_required; no further requests until restarted"
    while :; do
      sleep 3600 &
      child=$!
      wait "$child" || :
      child=
    done
  fi
  if [ "$code" -eq 0 ]; then
    echo "$(date -u +%FT%TZ) phase=$phase completed"
    delay=300
    if [ "$phase" = history ]; then
      date -u +%FT%TZ > /app/db/macmini-history.completed
      continue
    fi
  else
    if [ "$code" -eq 75 ]; then
      delay=1800
    else
      delay=$((delay * 2))
      [ "$delay" -le 3600 ] || delay=3600
    fi
    echo "$(date -u +%FT%TZ) phase=$phase failed code=$code"
  fi
  echo "$(date -u +%FT%TZ) waiting_seconds=$delay"
  sleep "$delay" &
  child=$!
  wait "$child" || :
  child=
done
