# IPC API Reference

The IPC (Inter-Process Communication) API defines the interface between the Renderer process and the Main process.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                         RENDERER                            │
│                                                             │
│  window.pulse.dial('1234')                                  │
│         │                                                   │
│         ▼                                                   │
│  ┌─────────────────────────────────────────────────────┐   │
│  │                    preload.js                        │   │
│  │                                                      │   │
│  │  dial: (n) => ipcRenderer.invoke('SIP:DIAL', n)     │   │
│  └──────────────────────────┬──────────────────────────┘   │
└─────────────────────────────┼───────────────────────────────┘
                              │ IPC
┌─────────────────────────────┼───────────────────────────────┐
│                         MAIN                                │
│                              ▼                              │
│  ┌─────────────────────────────────────────────────────┐   │
│  │                    main.js                           │   │
│  │                                                      │   │
│  │  ipcMain.handle('SIP:DIAL', (e, n) => { ... })      │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

## Invoke Channels (Request/Response)

These are async request/response channels using `ipcRenderer.invoke()`.

---

### SIP:DIAL

Initiate an outbound call.

**Parameters:**
- `number` (string) - Phone number or SIP URI
- `options` (object, optional) - Call options

**Returns:**
```javascript
{
    callId: "pending-1704123456789",
    destination: "sip:5551234567@sip.example.com"
}
```

**Example:**
```javascript
const { callId, destination } = await window.pulse.dial('5551234567');
```

---

### SIP:HANGUP

End an active call.

**Parameters:**
- `callId` (string) - The call ID to hang up

**Returns:**
```javascript
{ success: true }
```

**Example:**
```javascript
await window.pulse.hangup(callId);
```

---

### SIP:ANSWER

Answer an incoming call.

**Parameters:**
- `callId` (string) - The incoming call ID

**Returns:**
```javascript
{ success: true }
```

**Example:**
```javascript
await window.pulse.answer(incomingCallId);
```

---

### SIP:MUTE

Toggle or set mute state.

**Parameters:**
- `enabled` (boolean, optional) - Set specific mute state, or toggle if omitted

**Returns:**
```javascript
{ muted: true }
```

**Example:**
```javascript
const { muted } = await window.pulse.mute();      // Toggle
await window.pulse.mute(true);                     // Force mute
await window.pulse.mute(false);                    // Force unmute
```

---

### SIP:REGISTER

Register with SIP server.

**Parameters:**
- `config` (object, optional) - Override config for this registration

**Returns:**
```javascript
{ success: true }
```

**Example:**
```javascript
await window.pulse.register();
await window.pulse.register({ extension: '1002', password: 'new' });
```

---

### SIP:CONFIGURE

Update configuration and optionally reinitialize.

**Parameters:**
- `config` (object) - Configuration fields to update

**Returns:**
```javascript
{
    success: true,
    reinitialized: true  // true if SIP stack was reinitialized
}
```

**Example:**
```javascript
await window.pulse.configure({
    domain: 'new.sip.com',
    extension: '1001',
    password: 'secret',
    stunEnabled: true,
    keepAlive: true,
    inputDevice: 0,
    outputDevice: 1
});
```

---

### SIP:GET_CONFIG

Get current configuration.

**Parameters:** None

**Returns:**
```javascript
{
    domain: "sip.example.com",
    server: "sip.example.com",
    extension: "1001",
    password: "secret",        // Decrypted
    stunEnabled: true,
    keepAlive: true
}
```

**Example:**
```javascript
const config = await window.pulse.getConfig();
```

---

### SIP:GET_STATUS

Get current registration and call status.

**Parameters:** None

**Returns:**
```javascript
{
    connected: true,
    registered: true,
    extension: "1001",
    muted: false,
    // ... additional info from SipClient
}
```

**Example:**
```javascript
const status = await window.pulse.getStatus();
```

---

### AUDIO:GET_DEVICES

List available audio devices.

**Parameters:** None

**Returns:**
```javascript
{
    input: [
        { id: 0, name: "Built-in Microphone" },
        { id: 1, name: "USB Headset" }
    ],
    output: [
        { id: 0, name: "Built-in Speakers" },
        { id: 1, name: "USB Headset" }
    ],
    currentInput: -1,
    currentOutput: -1
}
```

**Example:**
```javascript
const devices = await window.pulse.getAudioDevices();
```

---

### WINDOW:MINIMIZE

Minimize the window.

**Parameters:** None

**Returns:** None

**Example:**
```javascript
await window.pulse.minimize();
```

---

### WINDOW:MAXIMIZE

Toggle maximize/restore window.

**Parameters:** None

**Returns:** None

**Example:**
```javascript
await window.pulse.maximize();
```

---

### WINDOW:CLOSE

Close the window.

**Parameters:** None

**Returns:** None

**Example:**
```javascript
await window.pulse.close();
```

---

## Listen Channels (Events)

These are one-way events from Main to Renderer using `ipcRenderer.on()`.

---

### SIP:STATUS

Call state changes.

**Data:**
```javascript
{
    callId: "abc123",
    state: "established",  // ringing, established, terminated, hold, failed
    reason: "Remote hangup"  // Optional, for terminated/failed
}
```

**Example:**
```javascript
window.pulse.onStatus((event, data) => {
    console.log(`Call ${data.callId} is ${data.state}`);
});
```

---

### SIP:INCOMING

Incoming call notification.

**Data:**
```javascript
{
    callId: "abc123",
    from: "sip:5559876543@example.com",
    to: "sip:1001@example.com"
}
```

**Example:**
```javascript
window.pulse.onIncoming((event, data) => {
    showIncomingCallModal(data.from);
});
```

---

### SIP:REGISTERED

Registration successful.

**Data:**
```javascript
{
    extension: "1001"
}
```

**Example:**
```javascript
window.pulse.onRegistered((event, data) => {
    updateStatusBar('Online', data.extension);
});
```

---

### SIP:UNREGISTERED

Registration lost.

**Data:** `{}`

**Example:**
```javascript
window.pulse.onUnregistered(() => {
    updateStatusBar('Offline');
});
```

---

### SIP:ERROR

Error notification.

**Data:**
```javascript
{
    code: "REGISTRATION_FAILED",
    message: "Authentication failed"
}
```

**Example:**
```javascript
window.pulse.onError((event, data) => {
    showErrorToast(data.message);
});
```

---

### AUDIO:MUTE_STATE

Mute state changed.

**Data:**
```javascript
{
    muted: true
}
```

**Example:**
```javascript
window.pulse.onMuteState((event, data) => {
    updateMuteButton(data.muted);
});
```

---

### terminal-output

Console output from Corvus.

**Data:** `string` - Text to display

**Example:**
```javascript
window.pulse.onTerminalOutput((event, text) => {
    terminal.write(text);
});
```

---

## Send Channels (One-way to Main)

### terminal-input

Send input to Corvus console.

**Data:** `string` - User input

**Example:**
```javascript
window.pulse.sendTerminalInput('call 5551234567\n');
```

---

## Exposed API (`window.pulse`)

The preload script exposes a clean API:

```javascript
window.pulse = {
    // SIP Controls
    dial: (number, options) => ...,
    hangup: (callId) => ...,
    answer: (callId) => ...,
    mute: (enabled) => ...,
    register: (config) => ...,
    configure: (config) => ...,
    getConfig: () => ...,
    getStatus: () => ...,
    
    // Audio
    getAudioDevices: () => ...,
    
    // Window Controls
    minimize: () => ...,
    maximize: () => ...,
    close: () => ...,
    
    // Events
    onStatus: (callback) => ...,
    onIncoming: (callback) => ...,
    onRegistered: (callback) => ...,
    onUnregistered: (callback) => ...,
    onError: (callback) => ...,
    onMuteState: (callback) => ...,
    onTerminalOutput: (callback) => ...,
    
    // Terminal
    sendTerminalInput: (data) => ...
}
```

## Security

### Context Isolation

The Renderer runs with `contextIsolation: true`, meaning:

- No direct access to Node.js APIs
- No access to Electron IPC directly
- Only `window.pulse` API is available

### Channel Whitelisting

Only whitelisted channels are allowed:

```javascript
const INVOKE_CHANNELS = [
    'SIP:DIAL',
    'SIP:HANGUP',
    // ...
];

const LISTEN_CHANNELS = [
    'SIP:STATUS',
    'SIP:INCOMING',
    // ...
];
```

Attempts to use non-whitelisted channels throw errors.
