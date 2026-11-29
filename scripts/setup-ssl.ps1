#Requires -Version 5.1
$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir

$LeConfigDir = Join-Path $env:USERPROFILE '.config\letsencrypt'
$LeWorkDir = Join-Path $env:USERPROFILE '.local\share\letsencrypt\work'
$LeLogsDir = Join-Path $env:USERPROFILE '.local\share\letsencrypt\logs'
$SecretsDir = Join-Path $env:USERPROFILE '.secrets\certbot'
$CredsFile = Join-Path $SecretsDir 'duckdns.ini'
$EnvLocalFile = Join-Path $RepoRoot '.env.local'
$CertsDir = Join-Path $RepoRoot 'certs'

function Write-Info {
    param([string]$Message)
    Write-Host "[setup-ssl] $Message"
}

function Write-Warn {
    param([string]$Message)
    Write-Warning "[setup-ssl] $Message"
}

function Stop-Setup {
    param([string]$Message)
    Write-Error "[setup-ssl] $Message"
    exit 1
}

function Write-Utf8NoBom {
    param(
        [string]$Path,
        [string]$Content
    )
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Content, $utf8NoBom)
}

function Set-UserOnlyAcl {
    param([string]$TargetPath)
    $currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & icacls $TargetPath /inheritance:r /grant:r "${currentUser}:(F)" | Out-Null
        if ($LASTEXITCODE -ne 0) {
            Write-Warn "Could not tighten ACL on $TargetPath with icacls."
        }
    } finally {
        $ErrorActionPreference = $prevPref
    }
}

function Normalize-Subdomain {
    param([string]$Raw)
    if ($null -eq $Raw) { return '' }
    $value = $Raw.Trim()
    $value = $value -replace '^https?://', ''
    $value = ($value -split '/')[0]
    $value = $value.ToLowerInvariant()
    $value = $value -replace '\.duckdns\.org$', ''
    return $value
}

function Refresh-SessionPath {
    $machinePath = [System.Environment]::GetEnvironmentVariable('Path', 'Machine')
    $userPath = [System.Environment]::GetEnvironmentVariable('Path', 'User')
    $extraDirs = @(
        (Join-Path $env:USERPROFILE '.local\bin'),
        (Join-Path $env:ProgramFiles 'Certbot\bin')
    )
    $parts = @()
    if ($machinePath) { $parts += $machinePath }
    if ($userPath) { $parts += $userPath }
    $parts += $extraDirs
    $env:PATH = ($parts -join ';')
}

function Get-CertbotCandidates {
    $candidates = New-Object System.Collections.Generic.List[string]
    $localPipx = Join-Path $env:USERPROFILE '.local\bin\certbot.exe'
    if (Test-Path $localPipx) { $candidates.Add($localPipx) }

    $cmd = Get-Command certbot -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -and -not $candidates.Contains($cmd.Source)) {
        $candidates.Add($cmd.Source)
    }

    $progFilesCertbot = Join-Path $env:ProgramFiles 'Certbot\bin\certbot.exe'
    if ((Test-Path $progFilesCertbot) -and -not $candidates.Contains($progFilesCertbot)) {
        $candidates.Add($progFilesCertbot)
    }

    return $candidates
}

function Test-DuckDnsPlugin {
    param([string]$CertbotBin)
    if (-not $CertbotBin -or -not (Test-Path $CertbotBin)) { return $false }
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = & $CertbotBin plugins `
            --config-dir $LeConfigDir `
            --work-dir $LeWorkDir `
            --logs-dir $LeLogsDir 2>&1 | Out-String
        return ($LASTEXITCODE -eq 0 -and $output -match 'dns-duckdns')
    } finally {
        $ErrorActionPreference = $prevPref
    }
}

function Ensure-CertbotAndPlugin {
    New-Item -ItemType Directory -Force -Path $LeConfigDir, $LeWorkDir, $LeLogsDir | Out-Null

    foreach ($candidate in (Get-CertbotCandidates)) {
        if (Test-DuckDnsPlugin -CertbotBin $candidate) {
            Write-Info "Found certbot with dns-duckdns plugin: $candidate"
            return $candidate
        }
    }

    $candidates = @(Get-CertbotCandidates)
    if ($candidates.Count -eq 0) {
        if (Get-Command winget -ErrorAction SilentlyContinue) {
            Write-Info "Installing Certbot with winget..."
            & winget install --id EFF.Certbot -e --accept-package-agreements --accept-source-agreements
            if ($LASTEXITCODE -ne 0) {
                Stop-Setup "winget failed to install Certbot. Install Certbot manually and re-run this script."
            }
            Refresh-SessionPath
        } elseif (Get-Command choco -ErrorAction SilentlyContinue) {
            Write-Info "Installing Certbot with Chocolatey..."
            & choco install certbot -y
            if ($LASTEXITCODE -ne 0) {
                Stop-Setup "Chocolatey failed to install Certbot. Install Certbot manually and re-run this script."
            }
            Refresh-SessionPath
        } elseif (Get-Command pipx -ErrorAction SilentlyContinue) {
            Write-Info "Installing Certbot with pipx..."
            & pipx install certbot
            & pipx inject certbot certbot-dns-duckdns
            Refresh-SessionPath
        } else {
            Stop-Setup "Certbot is not installed and neither winget nor choco was found. Install Certbot from https://certbot.eff.org/instructions or install winget/Chocolatey, then re-run this script."
        }
    }

    foreach ($candidate in (Get-CertbotCandidates)) {
        if (Test-DuckDnsPlugin -CertbotBin $candidate) {
            Write-Info "Verified certbot with dns-duckdns plugin: $candidate"
            return $candidate
        }
    }

    Write-Info "Installing certbot-dns-duckdns plugin..."
    $certbotPython = Join-Path $env:ProgramFiles 'Certbot\Python\python.exe'
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        if (Test-Path $certbotPython) {
            & $certbotPython -m pip install --quiet certbot-dns-duckdns
        } elseif (Get-Command pipx -ErrorAction SilentlyContinue) {
            & pipx install certbot 2>$null | Out-Null
            & pipx inject certbot certbot-dns-duckdns
            Refresh-SessionPath
        } elseif (Get-Command py -ErrorAction SilentlyContinue) {
            & py -m pip install --user --quiet certbot-dns-duckdns
        } elseif (Get-Command pip -ErrorAction SilentlyContinue) {
            & pip install --user --quiet certbot-dns-duckdns
        }
    } finally {
        $ErrorActionPreference = $prevPref
    }

    foreach ($candidate in (Get-CertbotCandidates)) {
        if (Test-DuckDnsPlugin -CertbotBin $candidate) {
            Write-Info "Verified certbot with dns-duckdns plugin: $candidate"
            return $candidate
        }
    }

    Stop-Setup "Could not verify certbot-dns-duckdns plugin. Install it into Certbot's Python environment (for example: `"$certbotPython`" -m pip install certbot-dns-duckdns) and re-run this script."
}

function Update-EnvLocal {
    param(
        [string]$EnvFile,
        [string]$Domain,
        [string]$Token
    )
    $lines = New-Object System.Collections.Generic.List[string]
    if (Test-Path $EnvFile) {
        foreach ($line in (Get-Content -Path $EnvFile)) {
            if ($line -match '^DUCKDNS_DOMAIN=' -or $line -match '^DUCKDNS_TOKEN=') {
                continue
            }
            $lines.Add($line)
        }
    }
    $lines.Add("DUCKDNS_DOMAIN=$Domain")
    $lines.Add("DUCKDNS_TOKEN=$Token")
    $content = ($lines -join "`n") + "`n"
    Write-Utf8NoBom -Path $EnvFile -Content $content
    Set-UserOnlyAcl -TargetPath $EnvFile
}

function Get-LanIpv4 {
    try {
        $defaultRoute = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Sort-Object -Property RouteMetric, InterfaceMetric |
            Select-Object -First 1
        if ($defaultRoute) {
            $routeIp = Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $defaultRoute.InterfaceIndex -ErrorAction SilentlyContinue |
                Where-Object {
                    $_.InterfaceAlias -notmatch 'Loopback|vEthernet' -and
                    $_.IPAddress -notlike '169.254.*' -and
                    $_.IPAddress -ne '127.0.0.1'
                } |
                Select-Object -First 1
            if ($routeIp -and $routeIp.IPAddress) {
                return $routeIp.IPAddress
            }
        }
    } catch {
        # Fall back to scanning all IPv4 interfaces below.
    }

    $fallback = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $_.InterfaceAlias -notmatch 'Loopback|vEthernet' -and
            $_.IPAddress -notlike '169.254.*' -and
            $_.IPAddress -ne '127.0.0.1'
        } |
        Select-Object -First 1

    if ($fallback -and $fallback.IPAddress) {
        return $fallback.IPAddress
    }
    return ''
}

function Sync-DuckDnsIp {
    param(
        [string]$Domain,
        [string]$Token,
        [string]$IpAddress
    )
    try {
        $uri = "https://www.duckdns.org/update?domains=$Domain&token=$Token&ip=$IpAddress"
        $response = Invoke-RestMethod -Uri $uri -TimeoutSec 15
    } catch {
        Stop-Setup "Could not reach DuckDNS to update IP for ${Domain}.duckdns.org."
    }

    $trimmed = "$response".Trim()
    if ($trimmed -ne 'OK') {
        Stop-Setup "DuckDNS IP sync failed for ${Domain}.duckdns.org (response: $trimmed). Check your subdomain and token."
    }
}

Write-Host ''
Write-Host "=== Local Party Arcade: DuckDNS Let's Encrypt SSL Setup ==="
Write-Host ''

$rawDomain = Read-Host 'DuckDNS subdomain (e.g. yourname-party)'
$domain = Normalize-Subdomain -Raw $rawDomain
if ([string]::IsNullOrWhiteSpace($domain)) {
    Stop-Setup 'DuckDNS subdomain cannot be empty.'
}
if ($domain -notmatch '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$') {
    Stop-Setup "Invalid DuckDNS subdomain: '$domain'. Use only letters, numbers, and hyphens."
}

$secureToken = Read-Host 'DuckDNS token (input hidden)' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
try {
    $token = ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)).Trim()
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

if ([string]::IsNullOrWhiteSpace($token)) {
    Stop-Setup 'DuckDNS token cannot be empty.'
}
if ($token -notmatch '^[A-Za-z0-9._-]+$') {
    Stop-Setup 'Invalid DuckDNS token format. Copy the token directly from https://www.duckdns.org.'
}

$fqdn = "${domain}.duckdns.org"
$certbotBin = Ensure-CertbotAndPlugin

Write-Info "Writing DuckDNS credentials to $CredsFile (user-only ACL)..."
New-Item -ItemType Directory -Force -Path $SecretsDir | Out-Null
Write-Utf8NoBom -Path $CredsFile -Content "dns_duckdns_token = $token`n"
Set-UserOnlyAcl -TargetPath $SecretsDir
Set-UserOnlyAcl -TargetPath $CredsFile

Write-Info "Requesting Let's Encrypt certificate for $fqdn (waiting ~60s for DNS propagation)..."
$prevPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
    & $certbotBin certonly `
        --non-interactive `
        --agree-tos `
        --register-unsafely-without-email `
        --keep-until-expiring `
        --authenticator dns-duckdns `
        --dns-duckdns-credentials $CredsFile `
        --dns-duckdns-propagation-seconds 60 `
        --config-dir $LeConfigDir `
        --work-dir $LeWorkDir `
        --logs-dir $LeLogsDir `
        -d $fqdn
    $certbotExit = $LASTEXITCODE
} finally {
    $ErrorActionPreference = $prevPref
}

if ($certbotExit -ne 0) {
    Stop-Setup "Certbot failed to issue a certificate for $fqdn. Check logs in $LeLogsDir."
}

$liveDir = Join-Path $LeConfigDir "live\$fqdn"
$fullchain = Join-Path $liveDir 'fullchain.pem'
$privkey = Join-Path $liveDir 'privkey.pem'
if (-not (Test-Path $fullchain) -or -not (Test-Path $privkey)) {
    Stop-Setup "Certificate files were not found under $liveDir."
}

New-Item -ItemType Directory -Force -Path $CertsDir | Out-Null
$destCert = Join-Path $CertsDir 'dev.pem'
$destKey = Join-Path $CertsDir 'dev-key.pem'

foreach ($existing in @($destCert, $destKey)) {
    if (Get-Item -LiteralPath $existing -Force -ErrorAction SilentlyContinue) {
        Remove-Item -LiteralPath $existing -Force
    }
}

$copiedFallback = $false
try {
    New-Item -ItemType SymbolicLink -Path $destCert -Target $fullchain | Out-Null
    New-Item -ItemType SymbolicLink -Path $destKey -Target $privkey | Out-Null
    Write-Info 'Linked certs\dev.pem and certs\dev-key.pem.'
} catch {
    Copy-Item -Path $fullchain -Destination $destCert -Force
    Copy-Item -Path $privkey -Destination $destKey -Force
    $copiedFallback = $true
    Write-Warn 'Could not create symbolic links (enable Windows Developer Mode or run PowerShell as Administrator to use symlinks). Copied certs\dev.pem and certs\dev-key.pem instead. Re-run .\scripts\setup-ssl.ps1 after renewing your certificate.'
}

Update-EnvLocal -EnvFile $EnvLocalFile -Domain $domain -Token $token
Write-Info 'Saved DUCKDNS_DOMAIN and DUCKDNS_TOKEN to .env.local (user-only ACL).'

$lanIp = Get-LanIpv4
if ([string]::IsNullOrWhiteSpace($lanIp)) {
    Write-Warn 'Could not detect your local IPv4 address automatically. Connect to Wi-Fi and sync DuckDNS before starting.'
} else {
    Write-Info "Syncing $fqdn -> $lanIp on DuckDNS..."
    Sync-DuckDnsIp -Domain $domain -Token $token -IpAddress $lanIp
    Write-Info "DuckDNS updated: $fqdn -> $lanIp (OK)."
}

Write-Host ''
Write-Host 'Setup complete! Next step:'
Write-Host '  pnpm play'
Write-Host ''
Write-Host 'Open the Main Display URL printed by pnpm play in Chrome on your TV or laptop.'
if ($copiedFallback) {
    Write-Host 'Reminder: Because certs were copied instead of symlinked, re-run .\scripts\setup-ssl.ps1 when renewing.'
}
