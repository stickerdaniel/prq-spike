#!/bin/sh
set -eu
mkdir -p "$HOME/.config/herdr"
cat > "$HOME/.config/herdr/config.toml" <<'TOML'
onboarding = false

[update]
version_check = false
manifest_check = false

[session]
resume_agents_on_restore = false
TOML
/opt/prq/prq relay --socket /run/prq/broker.sock --port 8317 &
exec /opt/herdr/herdr server
