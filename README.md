# Local Party Arcade

A living-room party console that turns your laptop and phones into a multiplayer arcade.

The main screen (your laptop, TV, or monitor) runs the games in Chrome. Players use their phone browsers as wireless controllers with no app install. Up to 8 players join in seconds by scanning a QR code.

## Available Games

- **Sumo Dash — 1 to 8 players:** Slide, collide, and time dashes to knock rival pucks off a shrinking ring. Solo players can add bots, or fill open slots with bots.
- **Bomb Pass — 1 to 8 players:** Chase rivals and pass a live bomb before its fuse ends in a fast hot-potato showdown. Solo players can add bots, or fill open slots with bots.
- **Color Clash — 1 to 8 players:** Paint the floor, steal rival territory, and race for the golden tile when a round ends in a tie. Solo players can add bots, or fill open slots with bots.
- **Last Light — 1 to 8 players:** Lock in as late as you dare before a lamp blows out at a secret moment. Solo players can add bots, or fill open slots with bots.
- **Citadel Defense — 1 to 8 players:** Work together through eight waves to defend the Core with lasers, dashes, walls, revives, and a squad EMP. Play solo, add bots, or play with a human squad.
- **Fuse Box — 1 to 8 players:** Drop bombs, kick them down lanes, dash, and ride out blasts in a shield on a brick grid that closes in. Solo players can add bots, or fill open slots with bots.

**[Read the full Games Guide (docs/games.md)](docs/games.md)**

## Prerequisites

- **Node 22** (`.nvmrc`) and Corepack `pnpm`
- **Chrome** on the host laptop or TV

> [!IMPORTANT]
> **Same Wi-Fi Network Required:** All players' phones and the host laptop **MUST** be connected to the exact same Wi-Fi network (for example, home Wi-Fi, dorm Wi-Fi, or a host phone personal hotspot). Game packets communicate locally over LAN (`WebRTC` + `WebSockets`) for sub-millisecond latency.

## Quick Start (3 Steps)

> [!WARNING]
> **Attention: Run all commands in this setup from the repo root.**

First, install workspace dependencies:

```sh
corepack pnpm install
```

### Step 1: Get a Free DuckDNS Domain

This takes about one minute and needs no credit card.

1. Open [https://www.duckdns.org](https://www.duckdns.org) and sign in.
2. Create a free subdomain (for example, `yourname-party` for `yourname-party.duckdns.org`).
3. Copy your **token** from the top of the DuckDNS page.

### Step 2: Run the Automated SSL Setup Script

Run the setup script for your OS. Enter your DuckDNS subdomain and token when prompted.

**macOS / Linux**

```sh
./scripts/setup-ssl.sh
```

**Windows (PowerShell)**

```powershell
.\scripts\setup-ssl.ps1
```

The script handles everything automatically:

- Installs Certbot and the `certbot-dns-duckdns` plugin.
- Requests a real Let's Encrypt HTTPS certificate for `<your-subdomain>.duckdns.org`.
- Links `certs/dev.pem` and `certs/dev-key.pem` (kept untracked by Git).
- Saves `DUCKDNS_DOMAIN` and `DUCKDNS_TOKEN` to `.env.local` (kept untracked by Git).
- Points your DuckDNS domain to your current Wi-Fi LAN IP.

### Step 3: Start Playing

Start the server from the repo root:

```sh
pnpm play
```

The server loads `.env.local` automatically and listens on `0.0.0.0:8443`. Your terminal prints a banner with ready-to-copy screen URLs and a copy guide, so you do not need to type URLs or guess IP addresses.

1. Copy one of the printed links into a normal Chrome window depending on your game setup:
   - **Standard Living Room / TV:** Copy **Link #1 (Main Display - Holistic View)** (`https://<your-subdomain>.duckdns.org:8443/screen/?...`).
   - **Multi-Monitor / Split-Screen Team Games:** Copy **Team 1** and **Team 2** from section #2 onto your dedicated external monitors.
2. Scan the on-screen QR code with your phone camera to join and play. Because the server uses a real Let's Encrypt certificate, every phone gets a green HTTPS padlock with zero downloads and zero certificate warnings.
3. Pick a game and press Start. With the bot count at 0, Start stays disabled until at least 2 players join.

**Notes:**

- Do not open `/screen/` in Incognito. That window has no saved host token, so the page shows `HOST ACCESS MISSING — OPEN IN THE ORIGINAL BROWSER WINDOW` and the QR stays empty.
- When the server is running, `GET https://<your-subdomain>.duckdns.org:8443/api/host` returns `lanIp`, `publicHost`, and `port`.

## Switching Wi-Fi / Moving to a Friend's Dorm

When you move to a new Wi-Fi network, your laptop gets a new LAN IP. Update DuckDNS with the one-liner for your OS (it reads `.env.local`, so it works in any fresh terminal):

**macOS / Linux**

```sh
(set -a; . ./.env.local; set +a; IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || ip route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}'); printf 'url = "https://www.duckdns.org/update?domains=%s&token=%s&ip=%s"\n' "${DUCKDNS_DOMAIN%.duckdns.org}" "$DUCKDNS_TOKEN" "$IP" | curl -sS -K -; echo " ($IP)")
```

**Windows (PowerShell)**

```powershell
$e = @{}; Get-Content .env.local | Where-Object { $_ -match '^\s*([^#=\s]+)\s*=\s*(.*)\s*$' } | ForEach-Object { $e[$Matches[1]] = $Matches[2].Trim('"', "'") }; $ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch 'Loopback|vEthernet' -and $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -ne '127.0.0.1' } | Select-Object -First 1).IPAddress; $dom = $e['DUCKDNS_DOMAIN'] -replace '\.duckdns\.org$', ''; $res = Invoke-RestMethod "https://www.duckdns.org/update?domains=$dom&token=$($e['DUCKDNS_TOKEN'])&ip=$ip"; Write-Host "$res ($ip)"
```

Confirm the command prints `OK (<your-ip>)`, then start the server:

```sh
pnpm play
```

## Troubleshooting

> [!IMPORTANT]
> **Same Wi-Fi Network Required:** If a phone cannot open the QR link or join the lobby, check Wi-Fi first. All players' phones and the host laptop **MUST** be connected to the exact same Wi-Fi network (home Wi-Fi, dorm Wi-Fi, or a host phone personal hotspot). Phones on cellular data or a different SSID cannot reach local LAN game packets (`WebRTC` + `WebSockets`) used for sub-millisecond latency.

### College Dorm / Campus Wi-Fi Tip

Many dorm and campus networks turn on **client isolation** (phones cannot reach your laptop) or **DNS rebinding protection** (the router blocks `.duckdns.org` from resolving to a private LAN IP).

If phones cannot load the page on campus Wi-Fi:

1. Connect your laptop and friends' phones to a personal travel router or a host phone personal hotspot.
2. Run the Wi-Fi sync one-liner above.
3. Restart `pnpm play`.

### Renewing Your Certificate

Let's Encrypt certificates last 90 days. To renew, re-run `./scripts/setup-ssl.sh` (macOS / Linux) or `.\scripts\setup-ssl.ps1` (Windows PowerShell).

## Stopping the Server

Press `Ctrl+C` in the terminal running `pnpm play`.

Your certificate links and `.env.local` stay saved across restarts. Run the Wi-Fi sync one-liner only when your LAN IP changes on a new network.

## Developer Guide

- **Folder Architecture:** Repository layout, module boundaries, and runtime responsibilities are in [docs/architecture.md](docs/architecture.md).
- **Telemetry HUD:** On-screen FPS and phone transport diagnostics are in [docs/telemetry.md](docs/telemetry.md).
- **Architecture Decisions:** Platform choices, network protocols, and trade-offs are in [docs/architecture-decision.md](docs/architecture-decision.md). Server runtime details live in [server/README.md](server/README.md).
- **Game Terminology:** General game-design, UX, simulation, and networking glossary is in [docs/game-terminology.md](docs/game-terminology.md).
- **CI & Security Verification:**
  - **GitHub Actions CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)): Runs on pushes to `main` and every pull request. Installs with the frozen lockfile, typechecks and tests every workspace package, and builds the `controller` and `screen` apps with Vite. It does not start the HTTPS relay, so it does not need `certs/*.pem`.
  - **CodeQL** ([`.github/workflows/codeql.yml`](.github/workflows/codeql.yml), [`.github/codeql/codeql-config.yml`](.github/codeql/codeql-config.yml)): Runs automated `security-extended` scans across `server`, `screen`, `controller`, `shared`, and `games` on pushes to `main`, pull requests to `main`, and every Monday.
  - **Dependabot** ([`.github/dependabot.yml`](.github/dependabot.yml)): Checks weekly for npm workspace dependency and GitHub Actions workflow updates.

## Future Plan & Roadmap

- [Modular Party Game Engine Architecture & 2D/3D Extensibility RFC](https://github.com/Hudson-Pufferfish/local-party-console/issues/83)
- Expand party games catalog (new 2D & 3D titles)
