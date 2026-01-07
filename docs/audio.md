# Audio System

This document describes the audio pipeline implementation in Pulse Client.

## Overview

The audio system handles real-time bidirectional audio between the user's microphone/speakers and the SIP network. It uses native audio through PortAudio and performs sample rate conversion for network compatibility.

## Components

### Audio Manager (`src/audio/audioManager.js`)

The central audio controller that:

- Sets up per-call audio pipelines
- Manages mute state
- Handles resource cleanup

### Codecs (`src/audio/codecs.js`)

G.711 μ-law codec implementation:

- `pcmToUlaw(buffer)` - Encode 16-bit PCM to μ-law
- `ulawToPcm(buffer)` - Decode μ-law to 16-bit PCM
- `createRtpPacket(payload, rtpState)` - Wrap audio in RTP

### Ringback (`src/audio/ringback.js`)

Generates US standard ringback tone:

- 440Hz + 480Hz dual-tone
- 2 seconds on, 4 seconds off
- Plays locally while waiting for remote answer

## Audio Pipeline

### Outbound (Microphone → Network)

```
┌──────────────┐
│  Microphone  │  Native rate (e.g., 48kHz)
│  PortAudio   │
└──────┬───────┘
       │
       ▼
┌──────────────┐
│  Downsample  │  48kHz → 8kHz
│  (averaging) │
└──────┬───────┘
       │
       ▼
┌──────────────┐
│  PCM → μ-law │  16-bit → 8-bit
│   Encode     │
└──────┬───────┘
       │
       ▼
┌──────────────┐
│  RTP Packet  │  12-byte header + payload
│   Create     │
└──────┬───────┘
       │
       ▼
┌──────────────┐
│  UDP Socket  │  → Remote IP:Port
│    Send      │
└──────────────┘
```

### Inbound (Network → Speaker)

```
┌──────────────┐
│  UDP Socket  │  ← Remote IP:Port
│   Receive    │
└──────┬───────┘
       │
       ▼
┌──────────────┐
│  RTP Parse   │  Skip 12-byte header
│              │
└──────┬───────┘
       │
       ▼
┌──────────────┐
│  μ-law → PCM │  8-bit → 16-bit
│   Decode     │
└──────┬───────┘
       │
       ▼
┌──────────────┐
│  Upsample    │  8kHz → 48kHz
│  (interp)    │
└──────┬───────┘
       │
       ▼
┌──────────────┐
│   Speaker    │  Native rate
│  PortAudio   │
└──────────────┘
```

## Sample Rate Conversion

### Why Resampling?

SIP/RTP audio typically uses 8kHz (G.711). Most modern audio hardware prefers 44.1kHz or 48kHz. Direct 8kHz may not be supported.

### Downsampling (Mic Input)

Converts native rate to 8kHz using averaging:

```javascript
function downsampleTo8k(pcmNative, nativeRate) {
    const ratio = nativeRate / 8000;  // e.g., 6 for 48kHz
    
    for (let i = 0; i < samples8k; i++) {
        // Average 'ratio' samples for anti-aliasing
        let sum = 0;
        for (let j = 0; j < ratio; j++) {
            sum += pcmNative.readInt16LE((i * ratio + j) * 2);
        }
        pcm8k.writeInt16LE(Math.round(sum / ratio), i * 2);
    }
}
```

### Upsampling (Speaker Output)

Converts 8kHz to native rate using linear interpolation:

```javascript
function upsampleFrom8k(pcm8k, nativeRate) {
    const ratio = nativeRate / 8000;  // e.g., 6 for 48kHz
    
    for (let i = 0; i < samples8k; i++) {
        const sample = pcm8k.readInt16LE(i * 2);
        const nextSample = pcm8k.readInt16LE((i + 1) * 2);
        
        // Linear interpolation between samples
        for (let j = 0; j < ratio; j++) {
            const t = j / ratio;
            const interpolated = sample * (1 - t) + nextSample * t;
            pcmNative.writeInt16LE(interpolated, (i * ratio + j) * 2);
        }
    }
}
```

## G.711 μ-law Encoding

### Compression Curve

μ-law uses logarithmic compression:

```
F(x) = sgn(x) * ln(1 + μ|x|) / ln(1 + μ)

where μ = 255 (North American standard)
```

This gives 14-bit dynamic range in 8 bits.

### Lookup Tables

For performance, encoding/decoding uses lookup tables:

```javascript
// Precomputed μ-law lookup table
const ULAW_TABLE = new Int16Array([
    -32124, -31100, -30076, ...  // 256 entries
]);

function ulawToLinear(ulawByte) {
    return ULAW_TABLE[ulawByte];
}
```

## RTP Packet Format

```
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|V=2|P|X|  CC   |M|     PT      |       sequence number         |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                           timestamp                           |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|           synchronization source (SSRC) identifier           |
+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+=+
|                          payload...                           |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

### Packet Creation

```javascript
function createRtpPacket(payload, rtpState) {
    const header = Buffer.alloc(12);
    
    // Version=2, no padding, no extension, no CSRC
    header[0] = 0x80;
    
    // Payload type 0 = PCMU (μ-law)
    header[1] = 0;
    
    // Sequence number (16-bit, wraps)
    header.writeUInt16BE(rtpState.sequence & 0xFFFF, 2);
    rtpState.sequence++;
    
    // Timestamp (increments by 160 per packet = 20ms at 8kHz)
    header.writeUInt32BE(rtpState.timestamp >>> 0, 4);
    rtpState.timestamp += 160;
    
    // SSRC (random, stable per call)
    header.writeUInt32BE(rtpState.ssrc >>> 0, 8);
    
    return Buffer.concat([header, payload]);
}
```

## Device Selection

### PortAudio Device IDs

- `-1` = Default device (recommended)
- `0+` = Specific device ID from `naudiodon.getDevices()`

### PipeWire Integration

For Bluetooth and modern audio routing:

1. PipeWire provides virtual ALSA devices
2. "Default" device routes through PipeWire
3. PipeWire handles Bluetooth A2DP/HFP

### Querying Devices

```javascript
const devices = require('naudiodon').getDevices();

devices.forEach(d => {
    console.log(`ID: ${d.id}`);
    console.log(`  Name: ${d.name}`);
    console.log(`  In:  ${d.maxInputChannels}`);
    console.log(`  Out: ${d.maxOutputChannels}`);
});
```

## Configuration

### Audio Section

```json
{
    "audio": {
        "sampleRate": 8000,         // Network rate (don't change)
        "nativeSampleRate": 48000,  // Hardware rate
        "channels": 1,              // Mono
        "bitDepth": 16,             // 16-bit PCM
        "inputDevice": -1,          // Mic device ID
        "outputDevice": -1          // Speaker device ID
    }
}
```

### Native Sample Rate Options

| Rate | Use Case |
|------|----------|
| 8000 | Direct (if supported) |
| 16000 | Bluetooth HFP |
| 44100 | CD quality, some devices |
| 48000 | Default, most compatible |

## Mute Implementation

Mute is implemented by suppressing microphone data:

```javascript
micInput.on('data', (pcmBuffer) => {
    if (isMuted) return;  // Don't send when muted
    // ... process and send
});
```

This keeps the audio pipeline running (no reconnection needed) but stops transmitting.

## Ringback Tone

### US Standard

- Frequencies: 440Hz + 480Hz
- Cadence: 2 seconds on, 4 seconds off

### Generation

```javascript
const SAMPLE_RATE = 8000;
const FREQ1 = 440, FREQ2 = 480;
const AMPLITUDE = 0.3;

for (let i = 0; i < samples; i++) {
    const t = i / SAMPLE_RATE;
    const sample = Math.sin(2 * Math.PI * FREQ1 * t) +
                   Math.sin(2 * Math.PI * FREQ2 * t);
    buffer.writeInt16LE(sample * AMPLITUDE * 32767, i * 2);
}
```

## Troubleshooting

### "Format not supported: Invalid sample rate"

The device doesn't support 8kHz. Set `nativeSampleRate` to 48000.

### No audio but call connects

1. Check mute state
2. Verify device selection in settings
3. Check system volume

### Bluetooth headset not listed

Use "Default" device after setting headset as system default via:

```bash
wpctl set-default <sink-id>    # Speaker
wpctl set-default <source-id>  # Microphone
```

### Audio underruns ("output underflow")

Normal during startup. Persistent underruns indicate CPU issues.
