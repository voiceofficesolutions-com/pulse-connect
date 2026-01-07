# Architecture

This document describes the technical architecture of Pulse Client.

## Overview

Pulse Client follows an **Engine-in-Main** architecture where all computation-heavy and I/O-intensive operations run in Electron's Main process. The Renderer process is kept lightweight, handling only UI rendering and user input.

## Design Principles

### 1. Security Through Isolation

The Renderer has no direct access to Node.js APIs. All communication happens through a strictly-typed IPC bridge defined in `preload.js`.

### 2. Native Performance

Audio processing uses PortAudio through naudiodon for low-latency, native audio streaming. This bypasses web audio APIs entirely for better real-time performance.

### 3. Modular Services

Each domain concern is isolated into its own module:

| Module | Responsibility |
|--------|----------------|
| `config` | Configuration persistence and encryption |
| `audio` | Audio capture, playback, and encoding |
| `sip` | SIP signaling and call management |
| `ssh` | Remote console access |
| `dialer` | Auto-dialer worker management |

## Process Model

```
┌─────────────────────────────────────────────────────────────────┐
│                        MAIN PROCESS                             │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                     Orchestrator                         │   │
│  │                      (main.js)                           │   │
│  │                                                          │   │
│  │  • App lifecycle                                         │   │
│  │  • Window management                                     │   │
│  │  • IPC handler registration                              │   │
│  └─────────────────────────────────────────────────────────┘   │
│                              │                                  │
│         ┌────────────────────┼────────────────────┐            │
│         ▼                    ▼                    ▼            │
│  ┌─────────────┐     ┌─────────────┐     ┌─────────────┐       │
│  │    SIP      │     │    Audio    │     │   Config    │       │
│  │   Manager   │     │   Manager   │     │   Manager   │       │
│  │             │     │             │     │             │       │
│  │ • SipClient │     │ • PortAudio │     │ • Load/Save │       │
│  │ • Events    │     │ • Resample  │     │ • Encrypt   │       │
│  │ • Calls     │     │ • G.711     │     │ • Decrypt   │       │
│  └─────────────┘     └─────────────┘     └─────────────┘       │
│         │                    │                                  │
│         ▼                    ▼                                  │
│  ┌─────────────┐     ┌─────────────┐     ┌─────────────┐       │
│  │   Corvus    │     │    SSH      │     │   Blast     │       │
│  │   Console   │     │   Server    │     │  Manager    │       │
│  └─────────────┘     └─────────────┘     └─────────────┘       │
│                                                 │               │
│                                    ┌────────────┴────────────┐ │
│                                    ▼            ▼            ▼ │
│                              ┌─────────┐  ┌─────────┐  ┌─────────┐
│                              │ Worker  │  │ Worker  │  │ Worker  │
│                              │ Thread  │  │ Thread  │  │ Thread  │
│                              └─────────┘  └─────────┘  └─────────┘
└─────────────────────────────────────────────────────────────────┘
                               │
                          IPC Channel
                               │
┌──────────────────────────────┼──────────────────────────────────┐
│                        RENDERER PROCESS                         │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                     preload.js                           │   │
│  │               (Context Bridge / IPC)                     │   │
│  └─────────────────────────────────────────────────────────┘   │
│                              │                                  │
│                              ▼                                  │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                     renderer.js                          │   │
│  │                     (UI Logic)                           │   │
│  └─────────────────────────────────────────────────────────┘   │
│                              │                                  │
│                              ▼                                  │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                     index.html                           │   │
│  │                     (DOM / CSS)                          │   │
│  └─────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

## Module Details

### SIP Manager (`src/sip/sipManager.js`)

Wraps the pulse-core `SipClient` with lifecycle management:

- **Connection** - UDP socket setup without registration
- **Registration** - Optional, can fail without breaking the stack
- **Event Forwarding** - Maps SipClient events to IPC messages

Key pattern: **Deferred Registration**
```javascript
// Stack connects but doesn't require registration to succeed
sipStack = await initializeSipStack(config, deps, autoRegister=true);
// If registration fails, stack is still usable
```

### Audio Manager (`src/audio/audioManager.js`)

Handles real-time audio with:

- **Native Rate Audio** - Uses hardware-preferred rate (48kHz default)
- **Resampling** - Converts to/from 8kHz for network
- **Per-Call Pipeline** - Each call gets its own audio resources

```
Mic Input (native rate)
    ↓
Downsample to 8kHz
    ↓
PCM → G.711 u-law encode
    ↓
Create RTP packet
    ↓
UDP send to remote

UDP receive from remote
    ↓
Parse RTP packet
    ↓
G.711 u-law → PCM decode
    ↓
Upsample to native rate
    ↓
Speaker Output (native rate)
```

### Config Manager (`src/config/config.js`)

Handles configuration with security:

- **Persistence** - JSON file in user data directory
- **Encryption** - Password encrypted via Electron's `safeStorage`
- **Merge with Defaults** - Ensures all keys exist
- **Environment Override** - Env vars take precedence

### Blast Manager (`src/dialer/blastManager.js`)

Manages auto-dialer worker threads:

- **Worker Pool** - Configurable concurrency
- **Number Distribution** - Splits file across workers
- **Progress Tracking** - Forwards status to Corvus console

### SSH Server (`src/ssh/sshServer.js`)

Provides remote console access:

- **Authentication** - Basic password auth (configurable)
- **Stream Attachment** - Connects SSH stream to Corvus console
- **Host Key** - Uses RSA key from file

## IPC Protocol

### Invoke Channels (Request/Response)

```
Renderer → Main → Response
```

| Channel | Parameters | Response |
|---------|------------|----------|
| `SIP:DIAL` | `(number, options)` | `{callId, destination}` |
| `SIP:HANGUP` | `(callId)` | `{success}` |
| `SIP:CONFIGURE` | `(config)` | `{success, reinitialized}` |
| `SIP:GET_STATUS` | `()` | `{connected, registered, ...}` |
| `AUDIO:GET_DEVICES` | `()` | `{input[], output[]}` |

### Listen Channels (Events)

```
Main → Renderer (broadcast)
```

| Channel | Data |
|---------|------|
| `SIP:STATUS` | `{callId, state, reason?}` |
| `SIP:INCOMING` | `{callId, from, to}` |
| `SIP:REGISTERED` | `{extension}` |

## State Management

### Call State

Tracked via dual-ID mapping:

```javascript
// Pending ID (immediate, for UI)
const pendingCallId = `pending-${Date.now()}`;

// Actual ID (from SIP, after INVITE accepted)
const actualCallId = dialogInfo.dialogHeaders?.callId;

// Both map to same call object
activeCallsMap.set(pendingCallId, call);
activeCallsMap.set(actualCallId, call);
```

### Registration State

Managed in sipManager:

```javascript
let isRegistered = false;
let registeredExtension = null;

// Updated by events
stack.on('registered', () => { isRegistered = true; });
stack.on('unregistered', () => { isRegistered = false; });
```

## Error Handling

### Graceful Degradation

The system continues operating with reduced functionality:

| Failure | Behavior |
|---------|----------|
| Registration fails | Stack available, can retry in settings |
| Audio device fails | Falls back to no-op, call continues |
| SSH key missing | SSH server disabled, app continues |
| Config load fails | Uses defaults |

### Resource Cleanup

Each call returns a cleanup function:

```javascript
const cleanup = setupCallAudio(...);

// Later, when call ends
cleanup();  // Stops mic, speaker, removes RTP listener
```
