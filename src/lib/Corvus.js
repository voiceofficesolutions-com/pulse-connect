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
      preview: false
    });

    // Expose context
    replServer.context.stack = this.stack;
    replServer.context.corvus = this;
    replServer.context.calls = this.activeCalls;

    // Register commands
    this._registerCommands(replServer);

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
    stream.write('Type \x1b[33m.help\x1b[0m for available commands.\r\n\r\n');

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

  _registerCommands(replServer) {
    // dial <number> [carrier]
    replServer.defineCommand('dial', {
      help: 'Make an outbound call: .dial <number> [carrierId]',
      action: async (args) => {
        const [number, carrierId] = args.trim().split(/\s+/);
        if (!number) {
          replServer.output.write('\x1b[31mUsage: .dial <number> [carrierId]\x1b[0m\r\n');
          replServer.displayPrompt();
          return;
        }
        try {
          replServer.output.write(`\x1b[90mDialing ${number}...\x1b[0m\r\n`);
          const call = await this.stack.call(number, { carrierId });
          replServer.output.write(`\x1b[32mCall initiated:\x1b[0m ${call.callId}\r\n`);
        } catch (err) {
          replServer.output.write(`\x1b[31mDial failed:\x1b[0m ${err.message}\r\n`);
        }
        replServer.displayPrompt();
      }
    });

    // hangup [callId]
    replServer.defineCommand('hangup', {
      help: 'Hang up a call: .hangup [callId] (defaults to most recent)',
      action: async (callId) => {
        const id = callId.trim() || this._getLastCallId();
        if (!id) {
          replServer.output.write('\x1b[31mNo active calls\x1b[0m\r\n');
          replServer.displayPrompt();
          return;
        }
        try {
          // Get the call object from our tracked calls
          const callData = this.activeCalls.get(id);
          if (callData && callData.call && typeof callData.call.hangup === 'function') {
            await callData.call.hangup();
          }
          this.activeCalls.delete(id);
          replServer.output.write(`\x1b[33mHung up:\x1b[0m ${id}\r\n`);
        } catch (err) {
          replServer.output.write(`\x1b[31mHangup failed:\x1b[0m ${err.message}\r\n`);
        }
        replServer.displayPrompt();
      }
    });

    // status
    replServer.defineCommand('status', {
      help: 'Show stack and call status',
      action: () => {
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
        replServer.displayPrompt();
      }
    });

    // blast <file> [concurrency]
    replServer.defineCommand('blast', {
      help: 'Start auto-dialer: .blast <numbers.csv> [concurrency=5]',
      action: async (args) => {
        const [file, concurrency = '5'] = args.trim().split(/\s+/);
        if (!file) {
          replServer.output.write('\x1b[31mUsage: .blast <numbers.csv> [concurrency]\x1b[0m\r\n');
          replServer.displayPrompt();
          return;
        }

        replServer.output.write(`\x1b[33mStarting blast dialer...\x1b[0m\r\n`);
        replServer.output.write(`  File: ${file}\r\n`);
        replServer.output.write(`  Concurrency: ${concurrency}\r\n`);

        this.emit('blast:start', { file, concurrency: parseInt(concurrency, 10) });
        replServer.displayPrompt();
      }
    });

    // blast:stop
    replServer.defineCommand('blast:stop', {
      help: 'Stop the auto-dialer',
      action: () => {
        this.emit('blast:stop');
        replServer.output.write('\x1b[33mBlast dialer stop requested\x1b[0m\r\n');
        replServer.displayPrompt();
      }
    });

    // register
    replServer.defineCommand('register', {
      help: 'Register with SIP server',
      action: async () => {
        try {
          await this.stack.register();
          replServer.output.write('\x1b[32mRegistration initiated\x1b[0m\r\n');
        } catch (err) {
          replServer.output.write(`\x1b[31mRegistration failed:\x1b[0m ${err.message}\r\n`);
        }
        replServer.displayPrompt();
      }
    });

    // mute
    replServer.defineCommand('mute', {
      help: 'Toggle microphone mute',
      action: () => {
        this.emit('audio:mute');
        replServer.output.write('\x1b[33mMute toggled\x1b[0m\r\n');
        replServer.displayPrompt();
      }
    });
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
