# Configuration Reference

Complete reference for Pulse Client configuration options.

## Configuration File

Location: `~/.config/pulse-client/config.json`

The file is created automatically on first run with default values.

## Full Schema

```json
{
    "sip": {
        "domain": "sip.example.com",
        "server": "sip.example.com",
        "extension": "1001",
        "password": "(encrypted)",
        "stunEnabled": true,
        "stunServer": "stun.l.google.com",
        "keepAlive": true
    },
    "ssh": {
        "port": 2222,
        "hostKeyPath": "/path/to/ssh_host_key"
    },
    "audio": {
        "sampleRate": 8000,
        "nativeSampleRate": 48000,
        "channels": 1,
        "bitDepth": 16,
        "inputDevice": -1,
        "outputDevice": -1
    }
}
```

## SIP Configuration

### domain

**Type:** `string`  
**Default:** `""`  
**Required:** Yes

The SIP domain for registration and calls. This is typically your SIP provider's domain.

```json
"domain": "sip.example.com"
```

### server

**Type:** `string`  
**Default:** Same as domain  
**Required:** No

The SIP server address. If different from domain (e.g., using an outbound proxy).

```json
"server": "proxy.example.com"
```

### extension

**Type:** `string`  
**Default:** `""`  
**Required:** Yes for registration

The SIP extension or username for authentication.

```json
"extension": "1001"
```

### password

**Type:** `string` (encrypted)  
**Default:** `""`  
**Required:** Yes for registration

The SIP password. Stored encrypted using OS keychain via Electron's safeStorage.

> **Security:** Never edit this field directly. Use the Settings modal or environment variables.

### stunEnabled

**Type:** `boolean`  
**Default:** `true`

Enable STUN for NAT traversal. Resolves public IP for SDP.

```json
"stunEnabled": true
```

### stunServer

**Type:** `string`  
**Default:** `"stun.l.google.com"`

STUN server address. Google's public STUN server is used by default.

```json
"stunServer": "stun.l.google.com"
```

### keepAlive

**Type:** `boolean`  
**Default:** `true`

Enable OPTIONS keep-alive to maintain NAT bindings.

```json
"keepAlive": true
```

## SSH Configuration

### port

**Type:** `number`  
**Default:** `2222`

SSH server listen port for remote console access.

```json
"port": 2222
```

### hostKeyPath

**Type:** `string`  
**Default:** `"<app-dir>/ssh_host_key"`

Path to RSA host key file. Generate with:

```bash
ssh-keygen -t rsa -f ssh_host_key
```

## Audio Configuration

### sampleRate

**Type:** `number`  
**Default:** `8000`  
**Do not change**

Network audio sample rate. Fixed at 8000Hz for G.711 compatibility.

### nativeSampleRate

**Type:** `number`  
**Default:** `48000`

Hardware audio sample rate. Audio is resampled between this and 8kHz.

| Value | Use Case |
|-------|----------|
| 8000 | Direct (if hardware supports) |
| 16000 | Bluetooth HFP profile |
| 44100 | CD quality, some devices |
| 48000 | Most compatible (default) |

### channels

**Type:** `number`  
**Default:** `1`  
**Do not change**

Audio channels. Fixed at 1 (mono) for telephony.

### bitDepth

**Type:** `number`  
**Default:** `16`  
**Do not change**

Audio bit depth. Fixed at 16-bit for PCM processing.

### inputDevice

**Type:** `number`  
**Default:** `-1`

Microphone device ID from PortAudio.

| Value | Meaning |
|-------|---------|
| -1 | Default device |
| 0+ | Specific device ID |

### outputDevice

**Type:** `number`  
**Default:** `-1`

Speaker device ID from PortAudio.

| Value | Meaning |
|-------|---------|
| -1 | Default device |
| 0+ | Specific device ID |

## Environment Variables

Environment variables override config file values:

| Variable | Overrides |
|----------|-----------|
| `SIP_DOMAIN` | `sip.domain` |
| `SIP_SERVER` | `sip.server` |
| `SIP_EXTENSION` | `sip.extension` |
| `SIP_PASSWORD` | `sip.password` |
| `SSH_PORT` | `ssh.port` |

### Example

```bash
SIP_DOMAIN=sip.example.com \
SIP_EXTENSION=1001 \
SIP_PASSWORD=secret \
npm run dev
```

## Password Encryption

Passwords are encrypted using Electron's `safeStorage` API:

1. On save, password is encrypted with OS keychain
2. Stored as base64-encoded ciphertext
3. On load, decrypted back to plaintext
4. If decryption fails, treated as corrupted

### Manual Password Reset

If password is corrupted:

```bash
# Delete config to reset
rm ~/.config/pulse-client/config.json

# Or edit directly (will be re-encrypted on save)
nano ~/.config/pulse-client/config.json
# Set password to plaintext, it will be encrypted on next save
```

## Configuration Merging

On load, saved config is merged with defaults:

```javascript
{
    sip: { ...DEFAULT_CONFIG.sip, ...saved.sip },
    ssh: { ...DEFAULT_CONFIG.ssh, ...saved.ssh },
    audio: { ...DEFAULT_CONFIG.audio, ...saved.audio }
}
```

This ensures new config options have defaults even in old config files.

## Configuration Changes

### Hot Reload

These changes apply immediately:
- Audio device selection
- Mute state

### Requires Stack Reinit

These changes reinitialize SIP stack:
- Domain change
- STUN enable/disable
- Keep-alive enable/disable

### Requires App Restart

These changes require restart:
- SSH port
- Native sample rate

## Validation

Configuration is validated on load:

| Field | Validation |
|-------|------------|
| `domain` | Non-empty string |
| `extension` | Non-empty for registration |
| `port` | Number 1-65535 |
| `nativeSampleRate` | Must be > 0 |
| `inputDevice` | -1 or valid device ID |
| `outputDevice` | -1 or valid device ID |

## Default Config File

Created on first run:

```json
{
    "sip": {
        "domain": "",
        "server": "",
        "extension": "",
        "password": "",
        "stunEnabled": true,
        "stunServer": "stun.l.google.com",
        "keepAlive": true
    },
    "ssh": {
        "port": 2222,
        "hostKeyPath": "/home/user/pulse-client/ssh_host_key"
    },
    "audio": {
        "sampleRate": 8000,
        "nativeSampleRate": 48000,
        "channels": 1,
        "bitDepth": 16,
        "inputDevice": -1,
        "outputDevice": -1
    }
}
```
