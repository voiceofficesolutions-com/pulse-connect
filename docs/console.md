# Corvus Console

The Corvus console is an interactive command-line interface for power users, providing direct access to call control and system management.

## Access Methods

### 1. Integrated Terminal

Built into the Pulse Client UI at the bottom of the screen.

### 2. SSH Remote Access

```bash
ssh -p 2222 admin@localhost
```

Default password: `admin`

## Setup

### SSH Host Key

Generate a host key to enable SSH access:

```bash
cd /path/to/pulse-client
ssh-keygen -t rsa -f ssh_host_key
```

Without this key, SSH server is disabled but the integrated terminal still works.

## Commands

### Call Control

| Command | Description | Example |
|---------|-------------|---------|
| `call <number>` | Initiate outbound call | `call 5551234567` |
| `dial <number>` | Alias for call | `dial sip:user@domain.com` |
| `hangup` | End current call | `hangup` |
| `answer` | Answer incoming call | `answer` |
| `mute` | Toggle mute | `mute` |
| `hold` | Toggle hold | `hold` |
| `transfer <number>` | Blind transfer | `transfer 5559876543` |

### Status

| Command | Description |
|---------|-------------|
| `status` | Show registration and call status |
| `info` | Detailed SIP client info |
| `devices` | List audio devices |

### Auto-Dialer (Blast)

| Command | Description | Example |
|---------|-------------|---------|
| `blast start <file> <n>` | Start dialing with n workers | `blast start numbers.txt 10` |
| `blast stop` | Stop all dialer workers | `blast stop` |
| `blast status` | Show dialer progress | `blast status` |

### Configuration

| Command | Description |
|---------|-------------|
| `config` | Show current configuration |
| `set <key> <value>` | Update configuration |
| `reload` | Reload configuration from disk |

### Debug

| Command | Description |
|---------|-------------|
| `debug sip` | Toggle SIP message logging |
| `debug rtp` | Toggle RTP stats logging |
| `loglevel <level>` | Set log level (debug/info/warn/error) |

### System

| Command | Description |
|---------|-------------|
| `help` | Show available commands |
| `clear` | Clear terminal |
| `exit` | Disconnect (SSH only) |

## Number File Format

For the auto-dialer, create a text file with one number per line:

```
5551234567
5559876543
sip:user@domain.com
5553334444
```

Lines starting with `#` are ignored:

```
# Sales leads - January
5551234567
5559876543
# Skip this one
# 5550000000
5553334444
```

## Events

The console shows real-time events:

```
[CALL] Outgoing call to 5551234567
[CALL] Ringing...
[CALL] Established (Call-ID: abc123)
[CALL] Duration: 00:45
[CALL] Terminated: Remote hangup
```

## Scripting

Commands can be chained with semicolons:

```bash
echo "call 5551234567; sleep 30; hangup" | ssh -p 2222 admin@localhost
```

## Integration

### Programmatic Access

The Corvus console is exposed to the main process:

```javascript
const { Corvus } = require('./lib/Corvus');

const corvus = new Corvus(sipStack, { logger });

// Execute command
corvus.execute('call 5551234567');

// Listen for events
corvus.on('call:start', (callId) => { ... });
corvus.on('call:end', (callId, reason) => { ... });
corvus.on('blast:progress', (stats) => { ... });
```

### Custom Commands

Extend Corvus with custom commands:

```javascript
corvus.registerCommand('mycommand', {
    description: 'My custom command',
    usage: 'mycommand <arg>',
    handler: async (args, ctx) => {
        ctx.write(`Received: ${args.join(' ')}\n`);
    }
});
```

## SSH Configuration

### Port

Default: 2222

Change in config:

```json
{
    "ssh": {
        "port": 2222
    }
}
```

### Authentication

Currently uses simple password authentication. For production, consider:

1. Key-based authentication
2. Disabling SSH entirely
3. Binding to localhost only

### Host Key Location

```json
{
    "ssh": {
        "hostKeyPath": "/path/to/ssh_host_key"
    }
}
```

## Security Considerations

1. **Change default password** before production use
2. **Firewall SSH port** if not needed externally
3. **Use key-based auth** for better security
4. **Audit console access** in production

## Examples

### Basic Call Flow

```
> status
Registration: 101@sip.example.com (registered)
Active calls: 0

> call 5551234567
[CALL] Dialing 5551234567...
[CALL] Ringing
[CALL] Established

> mute
[AUDIO] Muted

> mute
[AUDIO] Unmuted

> hangup
[CALL] Terminated
```

### Blast Dialing

```
> blast start leads.txt 5
[BLAST] Starting with 5 workers
[BLAST] Loaded 500 numbers from leads.txt
[BLAST] Worker 0: dialing 5551234567
[BLAST] Worker 1: dialing 5559876543
...

> blast status
[BLAST] Progress: 127/500 (25.4%)
[BLAST] Workers: 5 active
[BLAST] Answered: 23, Voicemail: 45, Failed: 59

> blast stop
[BLAST] Stopping all workers...
[BLAST] Stopped
```
