# Hosting

Buildit runs on one small Hetzner Cloud server: Caddy (https) in front of the Node app. Guides and ratings are in
Supabase; accounts, uploaded manuals and voice recordings are in `server/data/` on the server.

## Once

1. **Server.** Hetzner Cloud: Ubuntu 24.04, a location in Germany, 4 GB of memory, your SSH key, backups on.
2. **Domain.** Point an A record (and an AAAA record for IPv6) at the server's address.
3. **Email.** Add the domain in Resend and set the DNS records it asks for. Sign-in emails come from `signin@<domain>`.
4. **Legal pages.** Fill in every `[placeholder]` in `web/src/legal.js`.
5. Prepare the server, then send the app with its settings, accounts, manuals and recordings:

```bash
ssh root@<server> 'bash -s' -- <domain> < deploy/setup.sh
deploy/push.sh <server> <domain> --first
```

`--first` makes the server's `.env` from the local one, and stops if the server already has accounts.

## Every new version

```bash
deploy/push.sh <server> <domain>
```

It builds the last commit, sends it, restarts the app and waits until it answers. The server's data and settings stay.
To go back, check out the older commit and run it again.

## Good to know

- The app starts with the server and restarts after a crash. Messages: `journalctl -u buildit`, kept for 14 days.
- Local development uses the same Supabase project: a guide deleted there is deleted on the website too.
- Accounts are separate after the first copy: an account made on the server does not exist locally.
- Search engines are asked to leave the site out (`X-Robots-Tag` in `/etc/caddy/Caddyfile`).
