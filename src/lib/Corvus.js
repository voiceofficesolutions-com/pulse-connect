/**
 * Corvus Console - Interactive REPL for SIP Stack Control
 * 
 * Provides a standardized console interface that can be attached to
 * multiple stream types (SSH, IPC, stdin/stdout).
 */

const repl = require('repl');
const { EventEmitter } = require('events');

class Corvus extends EventEmitter {
  constructor(stack, options = {}) {
    super();
    this.stack = stack;
    this.logger = options.logger || console;
    this.streams = new Set();
    this.activeCalls = new Map();
    this.blastSession = null;

    // Bind stack events
    this._bindStackEvents();
  }

  /**
   * Attach a read/write stream to the console
   * @param {Stream} stream - Duplex stream (SSH channel, IPC pipe, etc.)
   * @returns {repl.REPLServer} The REPL instance
   */
  attachStream(stream) {
    const replServer = repl.start({
      prompt: '\x1b[36mpulse>\x1b[0m ',
      input: stream,
      output: stream,
      terminal: true,
      useColors: true,
      ignoreUndefined: true,
      preview: false,
      eval: (cmd, context, filename, callback) => {
        this._evalCommand(cmd.trim(), replServer, callback);
      }
    });

    // Expose context
    replServer.context.stack = this.stack;
    replServer.context.corvus = this;
    replServer.context.calls = this.activeCalls;

    // Track stream
    this.streams.add(stream);
    stream.on('close', () => this.streams.delete(stream));

    replServer.on('exit', () => {
      stream.end();
      this.streams.delete(stream);
    });

    // Welcome message
    stream.write('\r\n\x1b[35m╔══════════════════════════════════════╗\x1b[0m\r\n');
    stream.write('\x1b[35m║\x1b[0m   \x1b[1;37mPulse Corvus Console v1.0.0\x1b[0m       \x1b[35m║\x1b[0m\r\n');
    stream.write('\x1b[35m╚══════════════════════════════════════╝\x1b[0m\r\n\r\n');
    stream.write('Type \x1b[33mhelp\x1b[0m for available commands.\r\n\r\n');

    return replServer;
  }

  /**
   * Broadcast message to all attached streams
   */
  broadcast(message) {
    const formatted = `\r\n\x1b[90m[${new Date().toISOString()}]\x1b[0m ${message}\r\n`;
    for (const stream of this.streams) {
      if (stream.writable) {
        stream.write(formatted);
      }
    }
  }

  _bindStackEvents() {
    // Call established (pulse-core event)
    this.stack.on('call-established', (data) => {
      this.broadcast(`\x1b[33mCALL\x1b[0m ${data.callId}: established`);
      this.activeCalls.set(data.callId, { state: 'established', startTime: Date.now(), ...data });
    });

    // Call terminated (pulse-core event)
    this.stack.on('call-terminated', (data) => {
      this.broadcast(`\x1b[33mCALL\x1b[0m ${data.callId}: terminated`);
      this.activeCalls.delete(data.callId);
    });

    // Incoming call (pulse-core uses 'incomingCall')
    this.stack.on('incomingCall', (call) => {
      this.broadcast(`\x1b[32mINCOMING\x1b[0m from ${call.from} (Call-ID: ${call.callId})`);
      this.activeCalls.set(call.callId, { state: 'ringing', call, startTime: Date.now() });
    });

    this.stack.on('registered', () => {
      this.broadcast('\x1b[32mREGISTERED\x1b[0m with SIP server');
    });
  }

  async _evalCommand(input, replServer, callback) {
    // Remove quotes and newlines
    const cmd = input.replace(/^['"]|['"]$/g, '').replace(/\n$/, '');

    if (!cmd) {
      callback();
      return;
    }

    const [command, ...args] = cmd.split(/\s+/);
    const argsStr = args.join(' ');

    switch (command.toLowerCase()) {
      case 'help':
        this._showHelp(replServer);
        break;

      case 'dial':
        await this._cmdDial(argsStr, replServer);
        break;

      case 'hangup':
        await this._cmdHangup(argsStr, replServer);
        break;

      case 'status':
        this._cmdStatus(replServer);
        break;

      case 'blast':
        this._cmdBlast(argsStr, replServer);
        break;

      case 'blast:stop':
        this._cmdBlastStop(replServer);
        break;

      case 'register':
        await this._cmdRegister(argsStr, replServer);
        break;

      case 'mute':
        this._cmdMute(replServer);
        break;

      case 'link':
        this._cmdLink(replServer);
        break;

      default:
        replServer.output.write(`\x1b[31mUnknown command: ${command}\x1b[0m\r\n`);
        replServer.output.write(`Type \x1b[33mhelp\x1b[0m for available commands.\r\n`);
    }

    callback();
  }

  _showHelp(replServer) {
    replServer.output.write('\r\n\x1b[1;36m=== Available Commands ===\x1b[0m\r\n');
    replServer.output.write('  \x1b[33mdial\x1b[0m <number> [carrierId]  - Make an outbound call\r\n');
    replServer.output.write('  \x1b[33mhangup\x1b[0m [callId]             - Hang up a call\r\n');
    replServer.output.write('  \x1b[33mstatus\x1b[0m                       - Show stack and call status\r\n');
    replServer.output.write('  \x1b[33mregister\x1b[0m [ext domain pass]  - Register with SIP server\r\n');
    replServer.output.write('  \x1b[33mmute\x1b[0m                         - Toggle microphone mute\r\n');
    replServer.output.write('  \x1b[33mlink\x1b[0m                         - Sync console config to GUI\r\n');
    replServer.output.write('  \x1b[33mblast\x1b[0m <file> [concurrency]  - Start auto-dialer\r\n');
    replServer.output.write('  \x1b[33mblast:stop\x1b[0m                   - Stop auto-dialer\r\n');
    replServer.output.write('  \x1b[33mhelp\x1b[0m                         - Show this help\r\n');
    replServer.output.write('\r\n');
  }

  async _cmdDial(args, replServer) {
    const [number, carrierId] = args.trim().split(/\s+/);
    if (!number) {
      replServer.output.write('\x1b[31mUsage: dial <number> [carrierId]\x1b[0m\r\n');
      return;
    }
    try {
      replServer.output.write(`\x1b[90mDialing ${number}...\x1b[0m\r\n`);
      const call = await this.stack.call(number, { carrierId });
      replServer.output.write(`\x1b[32mCall initiated:\x1b[0m ${call.callId}\r\n`);
    } catch (err) {
      replServer.output.write(`\x1b[31mDial failed:\x1b[0m ${err.message}\r\n`);
    }
  }

  async _cmdHangup(callId, replServer) {
    const id = callId.trim() || this._getLastCallId();
    if (!id) {
      replServer.output.write('\x1b[31mNo active calls\x1b[0m\r\n');
      return;
    }
    try {
      const callData = this.activeCalls.get(id);
      if (callData && callData.call && typeof callData.call.hangup === 'function') {
        await callData.call.hangup();
      }
      this.activeCalls.delete(id);
      replServer.output.write(`\x1b[33mHung up:\x1b[0m ${id}\r\n`);
    } catch (err) {
      replServer.output.write(`\x1b[31mHangup failed:\x1b[0m ${err.message}\r\n`);
    }
  }

  _cmdStatus(replServer) {
    const info = this.stack.getInfo ? this.stack.getInfo() : {};
    replServer.output.write('\r\n\x1b[1;36m=== Stack Status ===\x1b[0m\r\n');
    replServer.output.write(`  Domain:     ${info.domain || 'N/A'}\r\n`);
    replServer.output.write(`  Extension:  ${info.extension || 'N/A'}\r\n`);
    replServer.output.write(`  Registered: ${info.registered ? '\x1b[32mYes\x1b[0m' : '\x1b[31mNo\x1b[0m'}\r\n`);
    replServer.output.write(`  Public IP:  ${info.publicIp || 'N/A'}\r\n`);

    replServer.output.write('\r\n\x1b[1;36m=== Active Calls ===\x1b[0m\r\n');
    if (this.activeCalls.size === 0) {
      replServer.output.write('  \x1b[90m(none)\x1b[0m\r\n');
    } else {
      for (const [id, call] of this.activeCalls) {
        const duration = Math.floor((Date.now() - call.startTime) / 1000);
        replServer.output.write(`  ${id}: ${call.state} (${duration}s)\r\n`);
      }
    }
    replServer.output.write('\r\n');
  }

  _cmdBlast(args, replServer) {
    const [file, concurrency = '5'] = args.trim().split(/\s+/);
    if (!file) {
      replServer.output.write('\x1b[31mUsage: blast <file> [concurrency]\x1b[0m\r\n');
      return;
    }

    replServer.output.write(`\x1b[33mStarting blast dialer...\x1b[0m\r\n`);
    replServer.output.write(`  File: ${file}\r\n`);
    replServer.output.write(`  Concurrency: ${concurrency}\r\n`);

    this.emit('blast:start', { file, concurrency: parseInt(concurrency, 10) });
  }

  _cmdBlastStop(replServer) {
    this.emit('blast:stop');
    replServer.output.write('\x1b[33mBlast dialer stop requested\x1b[0m\r\n');
  }

  async _cmdRegister(args, replServer) {
    try {
      // Parse arguments: register [extension] [domain] [password]
      const parts = args.trim().split(/\s+/).filter(Boolean);

      if (parts.length === 3) {
        const [extension, domain, password] = parts;
        replServer.output.write(`\x1b[90mConfiguring ${extension}@${domain}...\x1b[0m\r\n`);

                // Configure stack with new credentials
                this.emit('config:update',{
                  extension,
                  domain,
                  server: domain, // Use domain as server by default
                  password
                });
                await new Promise(resolve => setTimeout(resolve, 500));

        replServer.output.write(`\x1b[32mRegistering ${extension}@${domain}...\x1b[0m\r\n`);
      } else if (parts.length === 0) {
        // Use existing config
        replServer.output.write('\x1b[90mRegistering with current config...\x1b[0m\r\n');
      } else {
        replServer.output.write('\x1b[31mUsage: register [extension domain password]\x1b[0m\r\n');
        replServer.output.write('  register              - Use current config\r\n');
        replServer.output.write('  register 101 sip.example.com mypass - Register with credentials\r\n');
        return;
      }

      await this.stack.register();
      replServer.output.write('\x1b[32mRegistration initiated\x1b[0m\r\n');
    } catch (err) {
      replServer.output.write(`\x1b[31mRegistration failed:\x1b[0m ${err.message}\r\n`);
    }
  }

  _cmdMute(replServer) {
    this.emit('audio:mute');
    replServer.output.write('\x1b[33mMute toggled\x1b[0m\r\n');
  }

  _cmdLink(replServer) {
    const info = this.stack.getInfo ? this.stack.getInfo() : {};

    if (!info.domain || !info.extension) {
      replServer.output.write('\x1b[31mNo active configuration to link\x1b[0m\r\n');
      replServer.output.write('Register first, then use link command.\r\n');
      return;
    }

    // Emit event to send config to GUI
    this.emit('console:link', {
      domain: info.domain,
      extension: info.extension,
      // Password is not available from getInfo for security
    });

    replServer.output.write('\x1b[32mLinked to GUI!\x1b[0m\r\n');
    replServer.output.write(`  Extension: ${info.extension}\r\n`);
    replServer.output.write(`  Domain: ${info.domain}\r\n`);
  }

  _getLastCallId() {
    const ids = Array.from(this.activeCalls.keys());
    return ids.length > 0 ? ids[ids.length - 1] : null;
  }

  destroy() {
    for (const stream of this.streams) {
      stream.end();
    }
    this.streams.clear();
    this.removeAllListeners();
  }
}

module.exports = { Corvus };
