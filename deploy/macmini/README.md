# Mac mini: China to global activity synchronization

This runner uses the existing Personal API source client and global account
uploader. It migrates historical activities first, then synchronizes new
activities after a five-minute wait between rounds. Wellness is disabled:
this project's Wellness downloads still require China password authentication.

Mount this directory read-only at `/app/deploy/macmini` in the upstream Docker
image. Mount a private credentials directory read-only at `/private-login`,
and private persistent directories at `/app/db` and `/app/log`.
Credentials are separate files: `cn` (China username, for the database namespace),
`cn-api-key`, `world`, and `worldp`. Credential and state directories should have
mode 700; credential files should have mode 600. No secrets are stored here.

Run `/bin/sh /app/deploy/macmini/worker.sh` as the container command with
`--restart unless-stopped`. Console output contains phase status only; detailed
upstream output stays in `log/macmini-current.log` and `macmini-previous.log`.
Aggregate counts are available in `db/macmini-status.json`.

Failed or interrupted history attempts restart from the beginning and skip
duplicates. Only a completed history with zero reported failures creates
`db/macmini-history.completed`. Preserve this marker and the SQLite database
for subsequent restarts. Remove the marker only when intentionally rerunning
history for the same account; use separate state for a different account pair.
Regular failures back off up to one hour; detected HTTP 429 waits 30 minutes.
Upstream API limits still apply (history currently stops after 500 pages of 50).
This runner treats missing summaries or reported per-item failures as failures,
even when upstream returns exit code zero. It never falls back to China password
login or invokes the upstream Bark notification entry points.

If the global account rejects uploads for missing privacy consent, the runner
stops making requests and waits for a manual restart. Complete the consent
yourself on Garmin's website before restarting; the runner never accepts terms
or modifies account location or consent settings.

Check with `node --test deploy/macmini/run.test.cjs` and
`sh -n deploy/macmini/worker.sh`. Stop or resume with `docker stop` / `docker start`.
Docker must be running and the Mac must be awake for synchronization to run.

To start Docker at macOS login without changing Docker's preferences, copy
`local.garmin-sync.docker-autostart.plist` to `~/Library/LaunchAgents/`, then
load it with `launchctl bootstrap gui/$(id -u) <absolute-path-to-plist>`.
This opens the installed Docker app at login; it does not prevent Mac sleep.
