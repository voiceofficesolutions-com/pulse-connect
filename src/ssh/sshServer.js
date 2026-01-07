/**
 * SSH Server - Remote Corvus Console Access
 * 
 * Provides SSH access to the Corvus command console for remote administration.
 */

const fs = require('fs');
const { Server: SSHServer } = require('ssh2');

let sshServer = null;

/**
 * Initialize SSH server for remote console access
 * @param {Object} config - SSH configuration
 * @param {number} config.port - SSH port (default 2222)
 * @param {string} config.hostKeyPath - Path to SSH host key
 * @param {Object} corvus - Corvus console instance
 */
function initializeSSHServer(config, corvus) {
    // Generate or load host key
    let hostKey;
    try {
        if (fs.existsSync(config.hostKeyPath)) {
            hostKey = fs.readFileSync(config.hostKeyPath);
        } else {
            console.warn('[SSH] No host key found. SSH server disabled.');
            console.warn('[SSH] Generate with: ssh-keygen -t rsa -f ssh_host_key');
            return null;
        }
    } catch (err) {
        console.error('[SSH] Failed to load host key:', err);
        return null;
    }

    sshServer = new SSHServer({
        hostKeys: [hostKey]
    }, (client) => {
        console.log('[SSH] Client connected');

        client.on('authentication', (ctx) => {
            // Simple password auth (customize for production)
            if (ctx.method === 'password' && ctx.username === 'admin' && ctx.password === 'pulse') {
                ctx.accept();
            } else if (ctx.method === 'none') {
                ctx.reject(['password']);
            } else {
                ctx.reject();
            }
        });

        client.on('ready', () => {
            console.log('[SSH] Client authenticated');

            client.on('session', (accept) => {
                const session = accept();

                session.on('pty', (accept) => {
                    accept();
                });

                session.on('shell', (accept) => {
                    const stream = accept();

                    // Attach SSH stream to Corvus console
                    if (corvus) {
                        corvus.attachStream(stream);
                    } else {
                        stream.write('Corvus console not available\r\n');
                        stream.end();
                    }
                });
            });
        });

        client.on('error', (err) => {
            console.error('[SSH] Client error:', err.message);
        });
    });

    sshServer.listen(config.port, '0.0.0.0', () => {
        console.log(`[SSH] Server listening on port ${config.port}`);
    });

    return sshServer;
}

/**
 * Shutdown SSH server
 */
function shutdownSSHServer() {
    if (sshServer) {
        sshServer.close();
        sshServer = null;
    }
}

/**
 * Get SSH server instance
 * @returns {SSHServer|null}
 */
function getSSHServer() {
    return sshServer;
}

module.exports = {
    initializeSSHServer,
    shutdownSSHServer,
    getSSHServer
};
