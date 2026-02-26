# Pulse Client

A modern, cross-platform VoIP softphone built with Electron. Pulse Client delivers enterprise-grade SIP telephony with native audio performance, an integrated power-user console, and multi-profile management — all wrapped in a sleek desktop UI.

> **Built on [pulse-core](https://github.com/markleethomasI/pulse-core)** — the SIP/RTP engine that handles signaling, media negotiation, and codec processing under the hood.

---

## ✨ Feature Highlights

### 📞 Full SIP Telephony Stack

| Capability | Details |
|---|---|
| **Outbound & Inbound Calls** | Dial numbers, SIP URIs, or extension-to-extension; receive inbound calls with answer/reject modal |
| **Hold & Resume** | Place active calls on hold and resume them via UI or console |
| **Mute** | Toggle microphone on/off without tearing down the media stream |
| **Call Transfer** | Blind transfer to another number or extension |
| **Call Log** | Persistent call history stored to disk and reloaded on launch |
| **Dialpad** | Full DTMF dialpad in the UI with keyboard support |

### 🎧 Native Audio Pipeline

- **PortAudio via naudiodon** — bypasses Web Audio entirely for true low-latency, native device access
- **G.711 μ-law codec** — standard PCMU encoding/decoding with lookup-table acceleration
- **Automatic sample-rate conversion** — resamples between hardware rate (typically 48 kHz) and network rate (8 kHz) transparently
- **US-standard ringback tone** — 440 Hz + 480 Hz dual-tone, generated locally while waiting for remote answer
- **Bluetooth headset support** — works out of the box with PipeWire; route audio through system default or select a specific device
- **Per-call audio resources** — each call gets its own mic/speaker/RTP pipeline with deterministic cleanup

### 👤 Extension Profiles

- Create, edit, and delete SIP credential profiles (extension + domain + password)
- Switch profiles to instantly re-register on a different PBX or account
- Passwords encrypted at rest via Electron `safeStorage` / OS keychain
- Profile auto-save when credentials are changed through the Corvus console

### 📇 Contacts & Presence (BLF)

- Persistent contact list stored to disk
- SIP SUBSCRIBE/NOTIFY presence monitoring for contacts
- Real-time BLF (Busy Lamp Field) status updates pushed to the UI

### 🖥️ Corvus Console

An integrated interactive terminal (powered by [xterm.js](https://xtermjs.org/)) for power users:

| Command | Description |
|---|---|
| `call <number>` / `dial <number>` | Initiate call |
| `hangup` | End current call |
| `answer` | Answer incoming call |
| `mute` | Toggle mute |
| `hold` / `transfer <number>` | Hold or blind-transfer |
| `status` / `info` / `devices` | Registration, SIP, and audio info |
| `blast start <file> <n>` | Start auto-dialer with _n_ concurrent workers |
| `blast stop` / `blast status` | Control the dialer |
| `config` / `set <key> <val>` / `reload` | Configuration management |
| `debug sip` / `debug rtp` | Toggle protocol-level logging |
| `help` | Full command list |

Commands can be chained with semicolons and piped over SSH for scripting:

```bash
echo "call 5551234567; sleep 30; hangup" | ssh -p 2222 admin@localhost
```

### 🔐 SSH Remote Console

- Full remote access to the Corvus console over SSH (port 2222, configurable)
- Password authentication (default `admin` — change for production)
- Attach multiple concurrent SSH sessions

### 📡 Auto-Dialer (Blast)

- Multi-threaded blast dialing powered by Node.js worker threads
- Configurable concurrency (number of simultaneous workers)
- Reads number lists from plain-text files (one per line, `#` comments supported)
- Real-time progress tracking: answered / voicemail / failed counters

### 🔒 Security

| Layer | Implementation |
|---|---|
| **Context isolation** | Renderer has zero access to Node.js — only the `window.pulse` API |
| **IPC channel whitelisting** | Only explicitly allowed channels pass through the preload bridge |
| **Password encryption** | OS keychain via Electron `safeStorage` (base64 ciphertext at rest) |
| **STUN / NAT traversal** | Automatic public-IP resolution for SDP via configurable STUN server |
| **OPTIONS keep-alive** | Maintains NAT bindings to prevent registration drops |

### 🏗️ Graceful Degradation

The app is designed to keep running with reduced functionality rather than crash:

| Failure | Behavior |
|---|---|
| SIP registration fails | Stack stays available; retry from settings |
| Audio device fails | Falls back to no-op — call continues |
| SSH host key missing | SSH server disabled; integrated terminal still works |
| Config file missing/corrupt | Regenerated with sensible defaults |

---

## 🖼️ Architecture

Pulse Client follows an **Engine-in-Main** pattern. All SIP signaling, RTP media, and native audio run in Electron's Main process. The Renderer is a pure browser sandbox for the UI.

```
┌──────────────────────────────────────────────────────────────────┐
│                          MAIN PROCESS                            │
│                                                                  │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐        │
│  │   SIP    │  │  Audio   │  │  Config  │  │  Corvus  │        │
│  │ Manager  │  │ Manager  │  │ Manager  │  │ Console  │        │
│  │          │  │          │  │          │  │          │        │
│  │• Calls   │  │• PortAudio│  │• Load/Save│  │• Commands│        │
│  │• Register│  │• Resample│  │• Encrypt │  │• Events  │        │
│  │• Events  │  │• G.711   │  │• Profiles│  │• Scripting│        │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘        │
│       │             │             │             │               │
│  ┌────┴─────┐  ┌────┴─────┐                                    │
│  │   SSH    │  │  Blast   │                                     │
│  │  Server  │  │ Manager  │──→ Worker Threads (1..n)            │
│  └──────────┘  └──────────┘                                     │
│                        │                                         │
│                   ┌────┴────┐                                    │
│                   │  IPC    │                                    │
│                   └────┬────┘                                    │
└────────────────────────┼─────────────────────────────────────────┘
                         │
┌────────────────────────┼─────────────────────────────────────────┐
│                   RENDERER PROCESS                                │
│               ┌────────┴────────┐                                │
│               │   preload.js    │  (Context Bridge)              │
│               └────────┬────────┘                                │
│               ┌────────┴────────┐                                │
│               │  renderer.js    │  UI Logic + xterm.js           │
│               └────────┬────────┘                                │
│               ┌────────┴────────┐                                │
│               │   index.html    │  DOM / CSS                     │
│               └─────────────────┘                                │
└──────────────────────────────────────────────────────────────────┘
```

### Audio Pipeline

```
Mic (48 kHz) → Downsample → PCM (8 kHz) → G.711 μ-law → RTP packet → UDP send
UDP recv → RTP parse → G.711 → PCM (8 kHz) → Upsample → Speaker (48 kHz)
```

---

## 📦 Installation

### Prerequisites (All Platforms)

- **Node.js 18+** and **npm 9+**
- **Git** (for cloning and the `pulse-core` dependency)
- SSH key configured for GitHub access (pulse-core is pulled via `git+ssh://`)

### Linux (Debian / Ubuntu)

```bash
# 1. Install system-level audio dependencies
sudo apt-get update
sudo apt-get install -y build-essential libasound2-dev libportaudio2

# 2. Clone the repository
git clone git@github.com:markleethomasI/pulse-connect.git
cd pulse-connect

# 3. Install Node dependencies and rebuild native modules for Electron
npm install          # postinstall runs electron-rebuild automatically

# 4. (If naudiodon fails) Apply the C++ header patch and rebuild
npm run install-and-patch
npm run rebuild

# 5. Run in development mode
npm run dev
```

#### Linux Build Outputs

```bash
npm run build:linux   # Produces .AppImage and .deb in dist/
```

### Linux (Fedora)

```bash
sudo dnf install alsa-lib-devel portaudio-devel
# Then follow steps 2-5 above
```

### Linux (Arch)

```bash
sudo pacman -S alsa-lib portaudio
# Then follow steps 2-5 above
```

### Windows

```powershell
# 1. Install Node.js 20+ LTS from https://nodejs.org
#    (includes npm; make sure to check "Install tools for native modules"
#     in the installer — it sets up Python, VS Build Tools, etc.)

# 2. Open a terminal (PowerShell or Git Bash) and clone the repo
git clone git@github.com:markleethomasI/pulse-connect.git
cd pulse-connect

# 3. Install dependencies
npm install          # postinstall runs electron-rebuild automatically

# 4. Run in development mode
npm run dev
```

> **Note:** Windows native-module compilation requires the **Visual Studio C++ Build Tools** and **Python 3**. The Node.js installer can set these up automatically if you select the relevant checkbox during installation. If you already have Node installed without them, run `npm install -g windows-build-tools` from an admin terminal.

#### Windows Build Outputs

```powershell
npm run build:win   # Produces NSIS installer (.exe) in dist\
```

### macOS

```bash
# 1. Install Xcode command-line tools (provides C++ compiler)
xcode-select --install

# 2. Clone the repository
git clone git@github.com:markleethomasI/pulse-connect.git
cd pulse-connect

# 3. Install dependencies
npm install

# 4. Run in development mode
npm run dev
```

#### macOS Build Outputs

```bash
npm run build:mac   # Produces .dmg in dist/
```

---

## ⚙️ Configuration

Configuration lives at `~/.config/pulse-client/config.json` and is created automatically on first launch.

### SIP Settings

| Key | Type | Default | Description |
|---|---|---|---|
| `sip.domain` | string | `""` | SIP registrar domain |
| `sip.server` | string | _(same as domain)_ | Outbound proxy address (if different) |
| `sip.extension` | string | `""` | SIP username / extension |
| `sip.password` | string | `""` | Encrypted via OS keychain |
| `sip.stunEnabled` | boolean | `true` | Enable STUN for NAT traversal |
| `sip.stunServer` | string | `stun.l.google.com` | STUN server address |
| `sip.keepAlive` | boolean | `true` | Send OPTIONS keep-alive |

### Audio Settings

| Key | Type | Default | Description |
|---|---|---|---|
| `audio.nativeSampleRate` | number | `48000` | Hardware sample rate (48000, 44100, 16000, 8000) |
| `audio.inputDevice` | number | `-1` | Mic device ID (`-1` = system default) |
| `audio.outputDevice` | number | `-1` | Speaker device ID (`-1` = system default) |

### SSH Settings

| Key | Type | Default | Description |
|---|---|---|---|
| `ssh.port` | number | `2222` | SSH server listen port |
| `ssh.hostKeyPath` | string | `<app-dir>/ssh_host_key` | Path to RSA host key |

### Environment Variable Overrides

```bash
SIP_DOMAIN=sip.example.com \
SIP_EXTENSION=1001 \
SIP_PASSWORD=secret \
SSH_PORT=2222 \
npm run dev
```

---

## 🔧 Development

### NPM Scripts

| Script | Description |
|---|---|
| `npm run dev` | Launch Electron in dev mode (DevTools auto-open) |
| `npm start` | Launch in production mode |
| `npm run rebuild` | Rebuild `naudiodon` for Electron |
| `npm run build` | Package with electron-builder (current platform) |
| `npm run build:win` | Build Windows NSIS installer |
| `npm run build:linux` | Build AppImage + `.deb` |
| `npm run build:mac` | Build macOS `.dmg` |

### Debugging

```bash
# Main-process inspector
npm run dev -- --inspect
# Then open chrome://inspect in Chrome/Edge

# DevTools opens automatically in dev mode for renderer debugging
```

### Project Structure

```
pulse-connect/
├── package.json              # Dependencies & build config
├── webpack.config.js         # Multi-target Webpack (main, preload, renderer, worker)
├── .github/workflows/        # CI/CD — builds Win/Linux/Mac on tag push
├── docs/                     # In-depth developer documentation
│   ├── architecture.md       # Process model & module design
│   ├── audio.md              # Audio pipeline deep-dive
│   ├── configuration.md      # Full config schema reference
│   ├── console.md            # Corvus command reference
│   ├── development.md        # Contributing guide
│   └── ipc-api.md            # IPC channel reference
└── src/
    ├── main.js               # Main-process orchestrator
    ├── preload.js             # Secure IPC context bridge
    ├── config/config.js       # Config persistence, encryption, profiles
    ├── audio/
    │   ├── audioManager.js    # Per-call audio pipeline setup
    │   ├── codecs.js          # G.711 μ-law encode/decode
    │   └── ringback.js        # Ringback tone generator
    ├── sip/sipManager.js      # SIP stack lifecycle & events
    ├── ssh/sshServer.js       # Embedded SSH server
    ├── dialer/blastManager.js # Auto-dialer worker manager
    ├── lib/
    │   ├── Corvus.js          # Interactive console engine
    │   └── logger.js          # Logging utilities
    ├── workers/
    │   └── dialer.worker.js   # Blast-dialer worker thread
    └── renderer/
        ├── index.html         # UI markup
        ├── renderer.js        # UI logic (dialpad, modals, call log, contacts)
        └── styles.css         # Styling
```

---

## 🔑 SSH Console Setup

Generate a host key to enable remote console access (optional — the in-app terminal works without it):

```bash
ssh-keygen -t rsa -f ssh_host_key -N ""
```

Then connect from any SSH client:

```bash
ssh -p 2222 admin@localhost
# Default password: admin
```

---

## 🐛 Troubleshooting

### "Format not supported: Invalid sample rate"

Your audio device doesn't support 8 kHz directly. Set the hardware rate in `~/.config/pulse-client/config.json`:

```json
{ "audio": { "nativeSampleRate": 48000 } }
```

### Bluetooth headset not appearing

1. Verify PipeWire is running: `systemctl --user status pipewire`
2. Set headset as default: `wpctl set-default <id>`
3. Use "Default" device (`-1`) in Pulse Client settings

### SIP registration fails

- Double-check domain, extension, and password in Settings
- If the config file is corrupted, delete it and restart: `rm ~/.config/pulse-client/config.json`

### "Cannot find module 'naudiodon'"

```bash
npm run rebuild
```

### Native module version mismatch

```bash
rm -rf node_modules
npm install
npm run rebuild
```

### "Address already in use" (UDP port)

A previous instance is still running:

```bash
pkill -f electron
```

---

## 🚀 CI/CD

Automated builds are handled by GitHub Actions (`.github/workflows/build.yml`):

- **Trigger:** Push a `v*` tag _or_ manual dispatch with platform selector
- **Platforms:** Windows (NSIS `.exe`), Linux (AppImage + `.deb`), macOS (`.dmg`)
- **Release:** Draft GitHub Release auto-created on tag push with all platform artifacts attached

---

## 📄 License

MIT
# pulse-connect
