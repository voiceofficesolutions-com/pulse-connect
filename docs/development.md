# Development Guide

Guide for developers contributing to Pulse Client.

## Prerequisites

- **Node.js 18+** - JavaScript runtime
- **npm 9+** - Package manager
- **Electron 28+** - Desktop framework
- **PortAudio** - Native audio library

### Linux Dependencies

```bash
# Debian/Ubuntu
sudo apt install libasound2-dev libportaudio2

# Fedora
sudo dnf install alsa-lib-devel portaudio-devel

# Arch
sudo pacman -S alsa-lib portaudio
```

## Setup

```bash
# Clone repository
git clone https://github.com/example/pulse-corvus.git
cd pulse-corvus

# Install dependencies
npm install

# Rebuild native modules for Electron
npm run rebuild
```

## Project Structure

```
pulse-corvus/
├── package.json          # Dependencies and scripts
├── webpack.config.js     # Webpack for renderer bundling
├── .npmrc                # npm config for Electron
├── ssh_host_key          # SSH server key (generate yourself)
├── README.md             # User documentation
├── docs/                 # Developer documentation
│   ├── architecture.md
│   ├── audio.md
│   ├── console.md
│   ├── configuration.md
│   ├── ipc-api.md
│   └── development.md   # This file
├── src/
│   ├── main.js          # Main process entry
│   ├── preload.js       # IPC bridge
│   ├── config/
│   │   └── config.js    # Configuration management
│   ├── audio/
│   │   ├── audioManager.js
│   │   ├── codecs.js
│   │   └── ringback.js
│   ├── sip/
│   │   └── sipManager.js
│   ├── ssh/
│   │   └── sshServer.js
│   ├── dialer/
│   │   └── blastManager.js
│   ├── lib/
│   │   ├── Corvus.js    # Console system
│   │   └── logger.js
│   ├── workers/
│   │   └── dialer.worker.js
│   └── renderer/
│       ├── index.html
│       ├── renderer.js
│       └── styles.css
└── dist/                 # Build output (gitignored)
```

## Development Workflow

### Running

```bash
# Development mode with DevTools
npm run dev

# Production mode
npm start
```

### Building

```bash
# Build renderer bundle
npm run build

# Package for distribution
npm run package
```

### Debugging

DevTools opens automatically in dev mode. Use:

- **Console** - JavaScript logs and errors
- **Network** - IPC message inspection
- **Sources** - Breakpoints in renderer code

For Main process debugging:

```bash
# Run with inspector
npm run dev -- --inspect

# Then open chrome://inspect in Chrome
```

## Code Style

### Formatting

- 4 spaces indentation
- Single quotes for strings
- Semicolons required
- Trailing commas in multiline

### Naming

| Type | Convention | Example |
|------|------------|---------|
| Variables | camelCase | `callStatus` |
| Functions | camelCase | `setupCallAudio` |
| Constants | UPPER_SNAKE | `SAMPLE_RATE` |
| Classes | PascalCase | `SipManager` |
| Files | camelCase | `audioManager.js` |

### Documentation

Use JSDoc for functions:

```javascript
/**
 * Set up audio pipeline for a call
 * @param {dgram.Socket} rtpSocket - RTP UDP socket
 * @param {string} remoteIp - Remote IP address
 * @param {number} remotePort - Remote port
 * @returns {Function} Cleanup function
 */
function setupCallAudio(rtpSocket, remoteIp, remotePort) {
    // ...
}
```

## Testing

### Manual Testing

1. Start app with `npm run dev`
2. Configure SIP settings
3. Make test calls
4. Verify audio quality

### Audio Testing

```bash
# Test audio devices
aplay -l  # List output devices
arecord -l  # List input devices

# Test audio playback
speaker-test -c 1 -t wav

# Test recording
arecord -d 5 test.wav && aplay test.wav
```

### SIP Testing

```bash
# Monitor SIP traffic
sudo tcpdump -i any port 5060 -A

# Test registration with sngrep
sngrep
```

## Common Tasks

### Adding a New IPC Channel

1. Add to channel whitelist in `preload.js`:

```javascript
const INVOKE_CHANNELS = [
    // ...
    'NEW:CHANNEL'
];
```

2. Add handler in `main.js`:

```javascript
ipcMain.handle('NEW:CHANNEL', async (event, arg) => {
    // Handle request
    return { result: 'value' };
});
```

3. Add to exposed API in `preload.js`:

```javascript
newFeature: (arg) => ipcRenderer.invoke('NEW:CHANNEL', arg),
```

### Adding a Console Command

In `Corvus.js`:

```javascript
registerCommand('mycommand', {
    description: 'My new command',
    usage: 'mycommand <arg>',
    handler: async (args, ctx) => {
        // Implementation
        ctx.write('Output\n');
    }
});
```

### Adding Audio Codec Support

1. Add encoding/decoding in `codecs.js`:

```javascript
function pcmToMyCodec(pcmBuffer) {
    // Encode logic
}

function myCodecToPcm(encoded) {
    // Decode logic
}
```

2. Update `audioManager.js` to use the codec

3. Negotiate codec in SDP (requires pulse-core changes)

## Debugging Tips

### IPC Issues

Enable IPC debugging:

```javascript
// In preload.js
console.log('[IPC] Invoking:', channel, args);
```

### Audio Issues

1. Check device list: `naudiodon.getDevices()`
2. Verify sample rate compatibility
3. Test with default device (-1) first
4. Check PipeWire/PulseAudio routing

### Memory Leaks

1. Use DevTools Memory tab
2. Watch for growing Maps
3. Ensure cleanup functions are called
4. Check event listener removal

## Architecture Decisions

### Why Engine-in-Main?

- Native audio requires Main process
- UDP sockets are Main-only in Electron
- Reduces IPC overhead for real-time audio
- Simplifies security model

### Why PortAudio?

- Lower latency than Web Audio
- Direct hardware access
- Consistent across platforms
- Required for 8kHz support

### Why No React/Vue?

- Minimal UI requirements
- Faster startup
- Lower memory footprint
- Simpler debugging

### Why Separate Modules?

- Maintainability at scale
- Independent testing
- Clear ownership
- Easier refactoring

## Release Checklist

1. [ ] Update version in `package.json`
2. [ ] Update CHANGELOG.md
3. [ ] Test on Linux
4. [ ] Run `npm run build`
5. [ ] Run `npm run package`
6. [ ] Test packaged app
7. [ ] Create git tag
8. [ ] Push release

## Troubleshooting

### "Cannot find module 'naudiodon'"

```bash
npm run rebuild
```

### "ENOENT: ssh_host_key"

```bash
ssh-keygen -t rsa -f ssh_host_key
```

### "Address already in use" (UDP)

Previous app instance still running. Kill it:

```bash
pkill -f electron
```

### Native module version mismatch

```bash
# Clear and rebuild
rm -rf node_modules
npm install
npm run rebuild
```
