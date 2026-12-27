#!/usr/bin/env bash
# Prepares a fresh Ubuntu 24.04 server for Buildit. Run once, as root; running it again is safe.
#   ssh root@<server> 'bash -s' -- <domain> < deploy/setup.sh
set -euo pipefail
DOMAIN=${1:?Give the domain, e.g. buildit.example}
[[ $DOMAIN =~ ^[a-z0-9.-]+$ ]] || { echo "Not a domain: $DOMAIN"; exit 1; }
[[ $EUID -eq 0 ]] || { echo 'Run this as root.'; exit 1; }
[[ -s /root/.ssh/authorized_keys ]] || { echo 'Add your SSH key to root first, or you would be locked out.'; exit 1; }
export DEBIAN_FRONTEND=noninteractive

# Node 24 and Caddy from their own package sources
apt-get update -q
apt-get install -yq ca-certificates curl gnupg rsync ufw logrotate unattended-upgrades sudo
install -d -m 755 /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
echo 'deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main' > /etc/apt/sources.list.d/nodesource.list
curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/caddy.gpg
echo 'deb [signed-by=/etc/apt/keyrings/caddy.gpg] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main' > /etc/apt/sources.list.d/caddy.list
apt-get update -q
apt-get install -yq nodejs caddy

# the app's own user; whoever may log in as root may also send new versions as this user
id buildit &>/dev/null || useradd --create-home --home-dir /srv/buildit --shell /bin/bash buildit
chmod 750 /srv/buildit
install -d -o buildit -g buildit -m 700 /srv/buildit/.ssh
install -o buildit -g buildit -m 600 /root/.ssh/authorized_keys /srv/buildit/.ssh/authorized_keys
install -d -o buildit -g buildit /srv/buildit/app /srv/buildit/app/server /srv/buildit/app/server/data
echo 'buildit ALL=(root) NOPASSWD: /usr/bin/systemctl restart buildit' > /etc/sudoers.d/buildit
chmod 440 /etc/sudoers.d/buildit

# starts with the server and again after a crash; may write only to its data folder
cat > /etc/systemd/system/buildit.service <<'UNIT'
[Unit]
Description=Buildit
After=network-online.target
Wants=network-online.target

[Service]
User=buildit
WorkingDirectory=/srv/buildit/app
Environment=NODE_ENV=production
ExecStart=/usr/bin/node server/index.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/srv/buildit/app/server/data

[Install]
WantedBy=multi-user.target
UNIT

# https with a certificate Caddy gets and renews itself. No access log: visitors' addresses are not kept.
cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
	encode zstd gzip
	# a course project: search engines are asked to leave it out
	header X-Robots-Tag "noindex, nofollow"
	reverse_proxy 127.0.0.1:8787 {
		# scan progress reaches the browser at once; not -1, which would keep a scan running after the browser has gone
		flush_interval 200ms
	}
}
CADDY

# logs are kept for 14 days, as the privacy notice says
cat > /etc/logrotate.d/buildit <<'ROTATE'
/srv/buildit/app/server/data/server.log {
	su buildit buildit
	daily
	rotate 13
	maxage 14
	missingok
	notifempty
}
ROTATE
install -d /etc/systemd/journald.conf.d
printf '[Journal]\nMaxRetentionSec=14day\nMaxFileSec=1day\n' > /etc/systemd/journald.conf.d/buildit.conf

# only SSH (keys, no passwords) and the website are reachable from outside
printf 'PasswordAuthentication no\n' > /etc/ssh/sshd_config.d/00-buildit.conf
ufw allow 22/tcp; ufw allow 80/tcp; ufw allow 443; ufw --force enable

systemctl daemon-reload
systemctl enable buildit
systemctl restart systemd-journald caddy
systemctl try-reload-or-restart ssh
echo "Ready. Next, on your own computer: deploy/push.sh <server> $DOMAIN --first"
