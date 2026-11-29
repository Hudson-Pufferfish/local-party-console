# Security Architecture & Risk Analysis: The Evolution of Local HTTPS

> Companion deep dive for [ADR-003](./architecture-decision.md#adr-003-local-https-provisioning-public-split-brain-dns-duckdns-vs-custom-root-ca-mkcert).

Modern mobile browsers (iOS Safari and Android Chrome) lock powerful web APIs behind **Secure Contexts (`https://`)**. To run encrypted WebSockets (`wss://`), Screen Wake Lock, and WebRTC from a guest phone on living-room Wi-Fi, the host laptop must serve a valid TLS certificate.

This document explains Public Key Infrastructure (PKI) from first principles, shows why our initial `mkcert` prototype created a severe Man-in-the-Middle (MITM) hazard, and explains how **Public Split-Brain DNS (DuckDNS + Let's Encrypt)** removes that risk while keeping all gameplay traffic local.

---

## 1. PKI Basics: The "Passport & Official Government Stamp" Analogy

You do not need a networking background to reason about HTTPS security. The whole web trust model maps to three pieces of a passport system:

| PKI Concept | Passport Analogy | What It Does in HTTPS |
| :--- | :--- | :--- |
| **Root Certificate Authority (Root CA)** | **The Government Agency** | A trusted issuer (such as Let's Encrypt or DigiCert) built into iOS, Android, macOS, and Windows at the factory. Browsers trust any valid document stamped by an agency on this pre-installed list. |
| **TLS Certificate (Leaf Certificate)** | **The Passport** | A small signed file the server sends to your phone during the HTTPS handshake. It states a specific identity (for example, `yourname-party.duckdns.org`), includes the server's public key, and carries an expiration date. |
| **CA Private Key** | **The Master Stamp** | A closely guarded cryptographic key that never leaves the CA's hardware security modules. Anyone who holds this stamp can mint passports that every browser trusting that CA will accept as genuine. |

When your phone opens `https://example.com`, the browser checks three facts before showing a secure padlock:

1. **Identity match:** Does the passport name (`example.com`) match the URL bar?
2. **Validity window:** Is the passport still within its issue and expiration dates?
3. **Trusted stamp:** Was the passport signed by a Root CA already inside the phone's OS trust store?

If all three checks pass, the browser encrypts the connection and trusts the server. If any check fails, the browser blocks the page with a full-screen security warning.

---

## 2. The Initial Prototype: Custom Local Root CA (`mkcert`)

Our earliest prototype solved local HTTPS with [`mkcert`](https://github.com/FiloSottile/mkcert). It let a developer run HTTPS over a raw private LAN IP such as `https://192.168.1.150:8443` without owning a domain name.

### How `mkcert` Worked

1. On the host laptop, `mkcert` created a brand-new, private Root CA:
   - `rootCA.pem` — the public certificate for the host's custom "government agency".
   - `rootCA-key.pem` — the private master stamp stored as a file on the host laptop's disk.
2. `mkcert` used `rootCA-key.pem` to sign a local server certificate for the laptop's LAN IP (`192.168.1.150`).
3. The local Fastify server presented that certificate to connecting phones.

### Why Guest Phones Had to Change OS Security Settings

Apple and Google do not ship your laptop's custom Root CA inside iOS or Android. When a friend scanned the QR code, Safari and Chrome rejected the server certificate because they did not recognize the issuer.

To make the green padlock appear, every friend in the room had to perform a manual OS-level override:

1. Download the host's `rootCA.pem` file onto their personal phone.
2. Open OS Settings and install the downloaded Configuration Profile (iOS) or User CA Certificate (Android).
3. Navigate into **Certificate Trust Settings** and explicitly flip **"Enable Full Trust for Root Certificates"** to **ON**.

That toggle tells the phone's operating system: *"Treat this laptop's custom CA as equal to DigiCert, Apple, and Let's Encrypt for every website on the internet."*

---

## 3. What a Man-in-the-Middle (MITM) Attack Is

In a **Man-in-the-Middle (MITM)** attack, an attacker sits on the network path between a victim's phone and the real internet (for example, on shared dorm Wi-Fi, a coffee-shop hotspot, or a compromised router). The attacker intercepts traffic, decrypts it, reads or alters passwords and session cookies, and forwards it to the real server so the victim notices nothing.

### Normal HTTPS: Why MITM Fails by Default

```
[Victim Phone]                    [Attacker on Wi-Fi]                    [bank.com]
      |                                    |                                  |
      |--- 1. Connect to bank.com -------->|                                  |
      |                                    |--- Forges cert for bank.com      |
      |<-- 2. Sends forged cert -----------|    (signed by attacker's key)    |
      |                                    |                                  |
  [OS Check]                               |                                  |
  "Who signed this? Unknown CA!"           |                                  |
      |                                    |                                  |
  [X] BLOCKED! Browser shows               |                                  |
      full-screen security warning.        |                                  |
```

### Compromised Custom Root CA: How MITM Succeeds Silently

If the victim's phone trusts a custom Root CA, and an attacker obtains that CA's `rootCA-key.pem`, the security barrier disappears completely:

```
[Guest Phone]                     [Attacker with leaked                  [bank.com]
(Trusts Host Root CA)                 rootCA-key.pem]                         |
      |                                    |                                  |
      |--- 1. Connect to bank.com -------->|                                  |
      |                                    |--- Stamps fake cert for bank.com |
      |<-- 2. Sends forged cert -----------|    using leaked rootCA-key.pem   |
      |                                    |                                  |
  [OS Check]                               |                                  |
  "Valid stamp from a trusted              |                                  |
   Root CA! Show green padlock."           |                                  |
      |                                    |                                  |
      |=== 3. Sends bank password ========>|--- 4. Decrypts, logs password -->|
      |<== 5. Receives real page ==========|<-- 6. Forwards real response ----|
```

The phone displays a normal HTTPS padlock. The user has zero visual cue that another machine is reading every packet in plaintext.

### Three Concrete Risks of `mkcert` in a Party Console

#### A. The "Blank Check" Problem

A Root CA installed through iOS or Android trust settings is **not scoped** to `192.168.1.150` or to `local-party-console`. It is a cryptographic blank check across the entire internet.

Whoever possesses `rootCA-key.pem` can mint valid, browser-trusted certificates for:
- `google.com` and `gmail.com`
- `apple.com` and `icloud.com`
- Online banking portals, university logins, and messaging apps

Real public CAs protect their master keys inside audited, air-gapped Hardware Security Modules (HSMs) and publish every issued certificate to public Certificate Transparency logs. A developer laptop file has none of those safeguards.

#### B. The Danger of Mishandling or Leaking `rootCA-key.pem`

`rootCA-key.pem` sits as a plain file on the host's personal laptop. That key can leak in routine ways:
- Info-stealer malware or a compromised npm/dev tool reads local files on the laptop.
- A careless cloud backup, disk clone, or dotfile sync uploads the key.
- A host zips up the project folder or cert directory to share with a friend.

The risk outlives game night. Friends rarely remember to uninstall a root profile after leaving your living room. Months later, on a campus network or airport Wi-Fi, every guest phone that still trusts that Root CA remains vulnerable to silent MITM interception until the owner manually removes the profile.

#### C. The Social Engineering Risk

Asking non-technical friends to *"download this security profile, ignore the red OS warnings, and turn on Full Root Trust so we can play a game"* teaches a dangerous habit.

Mobile operating systems hide root-trust toggles behind multiple warning screens for a reason: malicious Wi-Fi portals, adware, and spyware use the exact same steps to hijack phones. Normalizing that flow for a party game trains friends to bypass one of their phone's strongest security defenses.

---

## 4. The Current Architecture: Public Split-Brain DNS (DuckDNS + Let's Encrypt)

To get a real green padlock with zero custom Root CAs, `local-party-console` uses **Public Split-Brain DNS** backed by **DuckDNS** and **Let's Encrypt**.

### How Certificate Provisioning Works (DNS-01)

Running `./scripts/setup-ssl.sh` (macOS / Linux) or `.\scripts\setup-ssl.ps1` (Windows PowerShell) automates the entire setup:

1. Certbot (`certbot-dns-duckdns`) asks Let's Encrypt for a certificate for `<your-subdomain>.duckdns.org`.
2. Let's Encrypt issues a **DNS-01 challenge** ("Publish this proof token in a DNS TXT record for your subdomain").
3. Certbot writes that TXT record through the DuckDNS API using your personal token in `.env.local` (gitignored). No public inbound ports or port forwarding are opened on your home router.
4. Let's Encrypt verifies domain ownership and signs a real 90-day leaf certificate strictly for `<your-subdomain>.duckdns.org`.
5. The script links `certs/dev.pem` and `certs/dev-key.pem` (gitignored) and updates your DuckDNS `A` record to point to your laptop's private Wi-Fi IP (for example, `192.168.1.150`).

### How Split-Brain DNS Traffic Flows

"Split-Brain DNS" means a **public** domain name resolves to a **private** RFC 1918 LAN IP address. The phone uses the public internet only for a tiny, one-time DNS lookup; every byte of actual HTTP, WebSocket, and WebRTC traffic stays inside the room.

```
             PUBLIC INTERNET (One-time DNS lookup only)
      +-------------------------------------------------+
      |  Public DNS (DuckDNS)                           |
      |  yourname-party.duckdns.org  -->  192.168.1.150 |
      +-------------------------------------------------+
             ^                      |
             | 1. "What IP is       | 2. "192.168.1.150"
             |    yourname-party    |    (cached by phone)
             |    .duckdns.org?"    v
      =================================================================================
                    LIVING-ROOM WI-FI (100% of game traffic)

      +----------------------+    3. HTTPS / wss:// (:8443)    +------------------------+
      |    Guest Phone       | ==============================> |   Host Laptop (Server) |
      |  (Safari / Chrome)   |    Valid Let's Encrypt cert     |   192.168.1.150:8443   |
      |                      |    checked by factory OS CA     |                        |
      |  No profiles!        |                                 |   certs/dev.pem        |
      |  No trust overrides! | <==== 4. WebRTC UDP Input ====> |   certs/dev-key.pem    |
      +----------------------+       (<1ms local LAN hop)      +------------------------+
```

### Why This Eliminates the Security Risks

- **Zero guest profile installs:** Friends scan the QR code and start playing. Their phones verify the certificate against Let's Encrypt, which is already trusted by iOS and Android from the factory.
- **Zero "blank check":** Let's Encrypt issues a **leaf certificate**, not a Root CA. It is cryptographically valid only for `yourname-party.duckdns.org`. Even in the worst case where `certs/dev-key.pem` were stolen, an attacker could never forge certificates for `google.com`, `apple.com`, or any bank.
- **Zero lingering trust on friend devices:** Nothing is installed on guest phones. When friends walk out the door, their devices are completely unchanged.
- **Short lifetime and clean rotation:** Let's Encrypt certificates expire after 90 days. Rotating or revoking a compromised leaf key takes one script run on the host laptop and requires zero action from past guests.
- **Zero social-engineering anti-patterns:** Guests never click through OS security warnings or alter system trust stores.

### Practical Trade-Offs

This architecture is much safer, with three minor operational trade-offs to understand:

1. **Public A-record visibility:** Anyone on the internet can run `dig yourname-party.duckdns.org` and see your local IP (for example, `192.168.1.150`). Because RFC 1918 addresses (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) are non-routable on the public internet, outside attackers cannot connect to that address.
2. **DNS rebinding protection on campus or enterprise Wi-Fi:** Some dorm, office, and enterprise routers deliberately block public domains from resolving to private LAN IPs (a defense called *DNS rebinding protection*) or enable *client isolation*. When that happens, connect the host laptop and guest phones to a personal travel router or a host phone personal hotspot, update DuckDNS with the Wi-Fi sync one-liner in [README.md](../README.md#switching-wi-fi--moving-to-a-friends-dorm), and restart `pnpm play`.
3. **Brief internet dependency:** Obtaining or renewing the 90-day certificate via DNS-01 and performing the initial DNS lookup require internet connectivity. Once resolved, live HTTPS, `wss://`, and WebRTC gameplay packets stay strictly on local Wi-Fi.

---

## 5. Summary Comparison: `mkcert` vs. DuckDNS + Let's Encrypt

| Dimension | Custom Root CA (`mkcert`) — Historical Prototype | Public Split-Brain DNS (DuckDNS + Let's Encrypt) — Current |
| :--- | :--- | :--- |
| **Trust Anchor** | Unaudited custom Root CA created on the host laptop. | Factory-installed public Root CA (Let's Encrypt). |
| **Certificate Scope** | **Global ("Blank Check")** — can sign for any domain on the internet. | **Single hostname** — leaf cert valid only for `<subdomain>.duckdns.org`. |
| **MITM Blast Radius if Key Leaks** | **Critical:** attacker can silently intercept `google.com`, `apple.com`, and banks on every guest phone. | **Contained:** attacker cannot impersonate any external website; only the party subdomain is affected and can be rotated immediately. |
| **Guest Phone Setup** | Download profile, install CA, and toggle **Full Root Trust** in OS Settings. | Scan QR code. Zero downloads and zero OS setting changes. |
| **Residual Risk After Game Night** | Permanent until every friend remembers to delete the Root CA profile. | None — nothing is installed on guest phones. |
| **Social Engineering Impact** | High — trains friends to override critical OS security warnings. | None — respects standard browser and OS trust boundaries. |
| **Gameplay Latency & Path** | `<1ms` local Wi-Fi (100% LAN). | `<1ms` local Wi-Fi (100% LAN after one DNS lookup). |
| **Offline / Campus Wi-Fi Behavior** | Works completely offline; no DNS dependency. | Needs internet for setup/lookup; bypass campus DNS rebinding filters with a travel router or phone hotspot. |
