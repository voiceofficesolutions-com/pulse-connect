# Pulse Client

A modern VoIP softphone built with Electron, featuring native audio, SIP/RTP support, and an integrated console for advanced operations.

## Features

- **SIP Registration & Calling** - Full SIP support via pulse-core library
- **Native Audio Pipeline** - Low-latency audio using PortAudio via naudiodon
- **Bluetooth Headset Support** - Works with PipeWire for Bluetooth audio routing
- **Audio Resampling** - Automatic sample rate conversion (48kHz ↔ 8kHz)
- **Secure Configuration** - OS-level encryption of passwords via Electron's safeStorage
- **Corvus Console** - Integrated command console for power users
- **SSH Remote Access** - Remote console access via SSH
- **Auto-Dialer** - Blast dialing with worker threads

## Quick Start

```bash
# Install dependencies
npm install

# Run in development mode
npm run dev

# Build for production
npm run build
```

## Configuration

Configuration is stored in `~/.config/pulse-client/config.json` and encrypted passwords use OS keychain.

### SIP Settings

| Setting | Description |
|---------|-------------|
| `domain` | SIP server domain (e.g., `sip.example.com`) |
| `server` | SIP server address (optional, defaults to domain) |
| `extension` | SIP extension/username |
| `password` | SIP password (encrypted at rest) |
| `stunEnabled` | Enable STUN for NAT traversal |
| `keepAlive` | Enable OPTIONS keep-alive |

### Audio Settings

| Setting | Description |
|---------|-------------|
| `inputDevice` | Microphone device ID (-1 = default) |
| `outputDevice` | Speaker device ID (-1 = default) |
| `nativeSampleRate` | Hardware sample rate (default: 48000) |

### Environment Variables

Override config via environment:

```bash
SIP_DOMAIN=sip.example.com \
SIP_EXTENSION=1001 \
SIP_PASSWORD=secret \
npm run dev
```

## Architecture

### Engine-in-Main Pattern

All SIP, audio, and networking runs in the **Main process**. The Renderer is strictly for UI.

```
┌─────────────────────────────────────────────────────────────┐
│                      MAIN PROCESS                           │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐    │
│  │   SIP    │  │  Audio   │  │  Config  │  │   SSH    │    │
│  │ Manager  │  │ Manager  │  │  Module  │  │  Server  │    │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘    │
│       │             │             │             │           │
│       └─────────────┴─────────────┴─────────────┘           │
│                         │                                   │
│                    ┌────┴────┐                              │
│                    │  IPC    │                              │
│                    └────┬────┘                              │
└─────────────────────────┼───────────────────────────────────┘
                          │
┌─────────────────────────┼───────────────────────────────────┐
│                    RENDERER                                 │
│                    ┌────┴────┐                              │
│                    │   UI    │                              │
│                    └─────────┘                              │
└─────────────────────────────────────────────────────────────┘
```

### Module Structure

```
src/
├── main.js                 # Orchestrator (~300 lines)
├── preload.js              # IPC bridge to renderer
├── config/
│   └── config.js           # Configuration persistence
├── audio/
│   ├── audioManager.js     # Call audio pipeline
│   ├── codecs.js           # G.711 u-law encoding
│   └── ringback.js         # Ringback tone generator
├── sip/
│   └── sipManager.js       # SIP stack lifecycle
├── ssh/
│   └── sshServer.js        # Remote console access
├── dialer/
│   └── blastManager.js     # Auto-dialer workers
├── lib/
│   ├── Corvus.js           # Interactive console
│   └── logger.js           # Logging utilities
├── workers/
│   └── dialer.worker.js    # Blast dialer thread
└── renderer/
    ├── index.html          # UI markup
    ├── renderer.js         # UI logic
    └── styles.css          # Styling
```

## Audio Pipeline

### Sample Rate Conversion

The audio system uses the native hardware rate (typically 48kHz) and resamples to/from 8kHz for the network:

```
Microphone (48kHz) → Downsample → PCM (8kHz) → G.711 u-law → RTP
RTP → G.711 u-law → PCM (8kHz) → Upsample → Speaker (48kHz)
```

### Bluetooth Headsets

For Bluetooth headsets, use the **PipeWire** device in settings. PipeWire routes audio through its ALSA plugin to your connected Bluetooth device.

1. Connect your Bluetooth headset
2. Set it as default in GNOME Settings (or via `wpctl set-default`)
3. In Pulse Client settings, select "pipewire" or use Default (-1)

## IPC API

### Available Channels

| Channel | Direction | Description |
|---------|-----------|-------------|
| `SIP:DIAL` | invoke | Initiate outbound call |
| `SIP:HANGUP` | invoke | End active call |
| `SIP:ANSWER` | invoke | Answer incoming call |
| `SIP:MUTE` | invoke | Toggle mute |
| `SIP:REGISTER` | invoke | Register with SIP server |
| `SIP:CONFIGURE` | invoke | Update configuration |
| `SIP:GET_CONFIG` | invoke | Get current config |
| `SIP:GET_STATUS` | invoke | Get registration status |
| `AUDIO:GET_DEVICES` | invoke | List audio devices |
| `SIP:STATUS` | listen | Call state changes |
| `SIP:INCOMING` | listen | Incoming call notification |
| `SIP:REGISTERED` | listen | Registration success |

## SSH Console

Enable remote console access by generating an SSH host key:

```bash
ssh-keygen -t rsa -f ssh_host_key
```

Then connect:

```bash
ssh -p 2222 admin@localhost
# Password: admin (configurable)
```

### Console Commands

- `call <number>` - Initiate call
- `hangup` - End current call
- `status` - Show registration status
- `blast start <file> <concurrency>` - Start auto-dialer
- `blast stop` - Stop auto-dialer
- `help` - Show all commands

## Development

### Prerequisites

- Node.js 18+
- Electron 28+
- PortAudio development headers (for naudiodon)

### Building Native Modules

```bash
# Rebuild for Electron
npm run rebuild

# Or manually
npx electron-rebuild
```

### Debug Mode

```bash
npm run dev  # Opens DevTools automatically
```

## Troubleshooting

### "Format not supported: Invalid sample rate"

Your audio device doesn't support 8kHz. Edit `config.json` and set:

```json
{
  "audio": {
    "nativeSampleRate": 48000
  }
}
```

Common values: 8000, 16000, 44100, 48000

### Bluetooth headset not appearing

1. Ensure PipeWire is running: `systemctl --user status pipewire`
2. Set headset as default: `wpctl set-default <id>`
3. Use "Default" device (-1) in Pulse settings

### Registration fails

Check your SIP credentials. The password is encrypted - if corrupted, delete `config.json` and reconfigure.

## License

MIT
