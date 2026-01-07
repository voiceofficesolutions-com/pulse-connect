/**
 * Pulse Client - Electron Main Process
 * 
 * Engine-in-Main architecture: All SIP, audio, and networking runs here.
 * The Renderer is strictly for UI display and user input.
 * 
 * This file is the orchestrator that wires together the modular components.
 */

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { Duplex } = require('stream');

// Extracted modules
const { CONFIG, saveConfig, loadCallLog, saveCallLog, loadContacts, saveContacts, loadProfiles, saveProfiles, getActiveProfileId, setActiveProfileId, encryptValue } = require('./config/config');
const { activeCallAudio, setupCallAudio, initializeAudioPipeline, toggleMute, getMuted, setMuted } = require('./audio/audioManager');
const { startRingback, stopRingback } = require('./audio/ringback');
const { initializeSipStack, getSipStack, getRegistrationStatus, setRegistrationStatus, getActiveCallsMap, destroySipStack } = require('./sip/sipManager');
const { initializeSSHServer, shutdownSSHServer } = require('./ssh/sshServer');
const { handleBlastStart, handleBlastStop, getDialerWorkers } = require('./dialer/blastManager');
const { createMainLogger } = require('./lib/logger');
const { Corvus } = require('./lib/Corvus');

// Global references
let mainWindow = null;
let corvus = null;
let sipStack = null;
const presenceSubscriptions = new Map(); // uri -> subscription object


// ============================================================================
// Application Lifecycle
// ============================================================================

app.whenReady().then(async () => {
    await initializeApp();
    createWindow();
    setupIpcHandlers();
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        shutdown();
        app.quit();
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});

// ============================================================================
// Window Creation
// ============================================================================

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 800,
        minHeight: 600,
        backgroundColor: '#0a0a14',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false
        },
        titleBarStyle: 'hiddenInset',
        frame: process.platform === 'darwin'
    });

    mainWindow.loadFile(path.join(__dirname, 'renderer/index.html'));

    if (process.argv.includes('--dev')) {
        mainWindow.webContents.openDevTools();
    }
}

// ============================================================================
// App Initialization
// ============================================================================

async function initializeApp() {
    // Initialize SIP stack with event forwarding to renderer
    // autoRegister=true attempts registration but doesn't fail if it fails
    sipStack = await initializeSipStack(CONFIG, {
        sendToRenderer,
        activeCallAudio
    }, true);

    if (sipStack) {
        // Initialize Corvus console with the stack
        corvus = new Corvus(sipStack, { logger: createMainLogger('Corvus') });

        // Bind Corvus blast events to worker management
        corvus.on('blast:start', (opts) => handleBlastStart(opts, CONFIG, corvus));
        corvus.on('blast:stop', handleBlastStop);
        corvus.on('audio:mute', toggleMute);
        corvus.on('console:link', (profileData) => {
            console.log('[Corvus] Link command - forwarding to GUI:', profileData);
            sendToRenderer('CONSOLE:LINK', profileData);
        });
        corvus.on('config:update', async (newConfig) => {
            console.log('[Corvus] Updating CONFIG with new credentials');
            Object.assign(CONFIG.sip, newConfig);
            await saveConfig(CONFIG);

            // Auto-save as profile
            const profiles = loadProfiles();
            const existingIdx = profiles.findIndex(p => p.domain === newConfig.domain && p.extension === newConfig.extension);
            const profile = {
                id: existingIdx >= 0 ? profiles[existingIdx].id : Date.now().toString(),
                name: `${newConfig.extension}@${newConfig.domain}`,
                domain: newConfig.domain,
                extension: newConfig.extension,
                password: encryptValue(newConfig.password),
                createdAt: Date.now()
            };
            if (existingIdx >= 0) profiles[existingIdx] = profile;
            else profiles.push(profile);
            saveProfiles(profiles);
            setActiveProfileId(profile.id);
            sendToRenderer('PROFILES:REFRESH', { activeId: profile.id });
            console.log('[Corvus] Profile auto-saved:', profile.name);

            // Re-initialize SIP stack with new credentials
            console.log('[Corvus] Reinitializing SIP stack with new credentials...');
            if (sipStack) {
                try {
                    await sipStack.destroy();
                } catch (err) {
                    console.error('[Corvus] Error destroying old stack:', err);
                }
            }
            sipStack = await initializeSipStack(CONFIG, { sendToRenderer, activeCallAudio });

            // Update Corvus with new stack instance
            corvus.stack = sipStack;
            console.log('[Corvus] Stack reinitialized successfully');
        });
    }

    // Initialize audio pipeline
    initializeAudioPipeline();

    // Initialize SSH server for remote console access
    initializeSSHServer(CONFIG.ssh, corvus);

    console.log('[Main] Application initialized');
}

// ============================================================================
// IPC Handlers
// ============================================================================

function setupIpcHandlers() {
    // Track pending (not yet established) calls for cancellation
    const pendingCalls = new Map();

    // Dial command with audio hookup
    ipcMain.handle('SIP:DIAL', async (event, number, options = {}) => {
        if (!sipStack) throw new Error('SIP stack not initialized');

        // Normalize number to full SIP URI if needed
        let destination = number.trim();
        if (!destination.startsWith('sip:')) {
            destination = `sip:${destination}`;
        }
        if (!destination.includes('@')) {
            destination = `${destination}@${CONFIG.sip.domain}`;
        }
        console.log(`[Main] Dialing: ${destination}`);

        const pendingCallId = `pending-${Date.now()}`;
        let actualCallId = null;
        let hangupFunction = null;
        let callAudioCleanup = null;
        let isCancelled = false;
        const activeCallsMap = getActiveCallsMap();

        // Track this pending call for cancellation
        // We'll update the cancel function when onCallCreated fires
        let cancelSipRequest = null;

        pendingCalls.set(pendingCallId, {
            cancel: () => {
                isCancelled = true;
                stopRingback();

                // If we have the SIP cancel function, use it to send CANCEL
                if (cancelSipRequest) {
                    console.log('[Main] Sending SIP CANCEL request...');
                    cancelSipRequest();
                }

                pendingCalls.delete(pendingCallId);
                activeCallsMap.delete(pendingCallId);
                console.log('[Main] Call cancelled by user (during setup)');
            }
        });

        // Store a placeholder that will be updated when call establishes
        activeCallsMap.set(pendingCallId, {
            hangup: async () => {
                if (hangupFunction) {
                    await hangupFunction();
                } else {
                    // If call not yet established, mark as cancelled
                    const pending = pendingCalls.get(pendingCallId);
                    if (pending) {
                        pending.cancel();
                        sendToRenderer('SIP:STATUS', { callId: pendingCallId, state: 'terminated', reason: 'cancelled' });
                    } else {
                        console.warn('[Main] Call not yet established, cannot hangup');
                    }
                }
            }
        });

        // Start ringback tone
        startRingback();

        // Start the call (don't await - it doesn't resolve until call ends!)
        sipStack.call(destination, {
            ...options,
            onCallCreated: ({ cancel }) => {
                console.log('[Main] Call created, cancel function available');
                cancelSipRequest = cancel;
                // Send ringing status to renderer so call log can track it
                sendToRenderer('SIP:STATUS', { callId: pendingCallId, state: 'ringing' });
            },
            onCallEstablished: (dialogInfo) => {
                // Check if cancelled during setup
                if (isCancelled) {
                    console.log('[Main] Call was cancelled, hanging up immediately');
                    if (dialogInfo.hangup) {
                        dialogInfo.hangup();
                    }
                    return;
                }

                console.log('[Audio] Call established, setting up audio pipeline');
                stopRingback();
                pendingCalls.delete(pendingCallId);

                actualCallId = dialogInfo.dialogHeaders?.callId;
                hangupFunction = dialogInfo.hangup;

                if (actualCallId) {
                    activeCallsMap.set(actualCallId, { hangup: hangupFunction });
                    activeCallsMap.set(pendingCallId, { hangup: hangupFunction });
                }

                // Send established status with pending callId so renderer can start timer
                sendToRenderer('SIP:STATUS', { callId: pendingCallId, state: 'established' });

                if (dialogInfo.rtpSocket && dialogInfo.rtpInfo) {
                    callAudioCleanup = setupCallAudio(
                        dialogInfo.rtpSocket,
                        dialogInfo.rtpInfo.rtpIp,
                        dialogInfo.rtpInfo.rtpPort,
                        dialogInfo.rtpState || { sequence: 0, timestamp: 0, ssrc: Math.floor(Math.random() * 0xFFFFFFFF) },
                        CONFIG.audio  // Pass audio device config
                    );

                    if (actualCallId) activeCallAudio.set(actualCallId, callAudioCleanup);
                    activeCallAudio.set(pendingCallId, callAudioCleanup);
                } else {
                    console.warn('[Audio] No RTP socket in dialogInfo');
                }
            }
        }).then(() => {
            console.log('[Main] Call ended:', pendingCallId);
            stopRingback();
            pendingCalls.delete(pendingCallId);
            activeCallsMap.delete(pendingCallId);
            if (actualCallId) activeCallsMap.delete(actualCallId);
            sendToRenderer('SIP:STATUS', { callId: pendingCallId, state: 'terminated', reason: 'ended' });
        }).catch(err => {
            console.error('[Main] Call failed:', err.message);
            stopRingback();
            pendingCalls.delete(pendingCallId);
            activeCallsMap.delete(pendingCallId);
            if (actualCallId) activeCallsMap.delete(actualCallId);
            sendToRenderer('SIP:STATUS', { callId: pendingCallId, state: 'failed', reason: err.message });
        });

        return { callId: pendingCallId, destination };
    });

    // Hangup command
    ipcMain.handle('SIP:HANGUP', async (event, callId) => {
        if (!sipStack) throw new Error('SIP stack not initialized');

        const activeCallsMap = getActiveCallsMap();
        let call = activeCallsMap.get(callId);

        if (!call) {
            call = sipStack._activeCalls?.get(callId);
        }

        if (call && typeof call.hangup === 'function') {
            console.log('[Main] Hanging up call:', callId);
            await call.hangup();
            activeCallsMap.delete(callId);
        } else {
            console.warn('[Main] Call not found for hangup:', callId);
        }

        return { success: true };
    });

    // Answer incoming call
    ipcMain.handle('SIP:ANSWER', async (event, callId) => {
        if (!sipStack) throw new Error('SIP stack not initialized');
        const call = sipStack._activeCalls?.get(callId);
        if (!call) throw new Error('Call not found: ' + callId);
        await call.answer();
        return { success: true };
    });

    // Mute toggle
    ipcMain.handle('SIP:MUTE', async (event, enabled) => {
        const muted = enabled !== undefined ? enabled : !getMuted();
        setMuted(muted);
        sendToRenderer('AUDIO:MUTE_STATE', { muted });
        return { muted };
    });

    // Hold call
    ipcMain.handle('SIP:HOLD', async (event, callId) => {
        if (!sipStack) throw new Error('SIP stack not initialized');
        const activeCallsMap = getActiveCallsMap();
        let call = activeCallsMap.get(callId) || sipStack._activeCalls?.get(callId);

        if (!call) throw new Error('Call not found: ' + callId);

        if (typeof call.hold === 'function') {
            await call.hold();
            return { success: true, held: true };
        } else if (sipStack.holdCall) {
            await sipStack.holdCall(callId);
            return { success: true, held: true };
        }
        throw new Error('Hold not supported for this call');
    });

    // Resume call
    ipcMain.handle('SIP:RESUME', async (event, callId) => {
        if (!sipStack) throw new Error('SIP stack not initialized');
        const activeCallsMap = getActiveCallsMap();
        let call = activeCallsMap.get(callId) || sipStack._activeCalls?.get(callId);

        if (!call) throw new Error('Call not found: ' + callId);

        if (typeof call.resume === 'function') {
            await call.resume();
            return { success: true, held: false };
        } else if (sipStack.resumeCall) {
            await sipStack.resumeCall(callId);
            return { success: true, held: false };
        }
        throw new Error('Resume not supported for this call');
    });

    // Registration
    ipcMain.handle('SIP:REGISTER', async (event, config) => {
        if (config) {
            Object.assign(CONFIG.sip, config);
        }

        // Initialize stack if not available
        if (!sipStack) {
            console.log('[Main] SIP stack not initialized, initializing now...');
            sipStack = await initializeSipStack(CONFIG, { sendToRenderer, activeCallAudio });
            if (!sipStack) {
                throw new Error('Failed to initialize SIP stack');
            }
        } else {
            // Stack exists, just register
            await sipStack.register(CONFIG.sip.extension, CONFIG.sip.password);
        }
        return { success: true };
    });

    // Configuration update
    ipcMain.handle('SIP:CONFIGURE', async (event, config) => {
        const domainChanged = config.domain && config.domain !== CONFIG.sip.domain;
        const stunChanged = config.stunEnabled !== undefined && config.stunEnabled !== CONFIG.sip.stunEnabled;
        const keepAliveChanged = config.keepAlive !== undefined && config.keepAlive !== CONFIG.sip.keepAlive;

        Object.assign(CONFIG.sip, config);

        // Save audio device settings if provided
        if (config.inputDevice !== undefined) CONFIG.audio.inputDevice = config.inputDevice;
        if (config.outputDevice !== undefined) CONFIG.audio.outputDevice = config.outputDevice;

        saveConfig(CONFIG);

        const needsReinit = domainChanged || stunChanged || keepAliveChanged || !sipStack;
        if (needsReinit) {
            console.log('[Main] Configuration changed or stack missing, reinitializing SIP stack...');

            // Destroy old stack if exists
            if (sipStack) {
                try {
                    await sipStack.destroy();
                } catch (err) {
                    console.error('[Main] Error destroying old stack:', err);
                }
            }

            sipStack = await initializeSipStack(CONFIG, { sendToRenderer, activeCallAudio });
        }

        return { success: true, reinitialized: needsReinit };
    });

    // Load call log
    ipcMain.handle('CALL_LOG:LOAD', async () => {
        return loadCallLog();
    });

    // Save call log
    ipcMain.handle('CALL_LOG:SAVE', async (event, callLog) => {
        saveCallLog(callLog);
        return { success: true };
    });

    // Load contacts
    ipcMain.handle('CONTACTS:LOAD', async () => {
        return loadContacts();
    });

    // Save contacts
    ipcMain.handle('CONTACTS:SAVE', async (event, contacts) => {
        saveContacts(contacts);
        return { success: true };
    });

    // Subscribe to contact presence
    ipcMain.handle('CONTACTS:SUBSCRIBE', async (event, uri) => {
        if (!sipStack) throw new Error('SIP stack not initialized');

        try {
            console.log(`[Presence] Subscribing to ${uri}`);

            // Create BLF subscription using dialog event (Asterisk/FreePBX)
            const subscription = await sipStack.subscribe("sip:**108@c9909.ratetel.com", 'dialog');

            // Store subscription
            presenceSubscriptions.set("sip:**108@c9909.ratetel.com", subscription);

            // Forward presence events to renderer
            subscription.on('notify', (state) => {
                console.log(`[Presence] ${uri} state changed:`, state);
                sendToRenderer('SIP:PRESENCE', { uri, state });
            });

            subscription.on('terminated', () => {
                console.log(`[Presence] Subscription terminated for ${uri}`);
                presenceSubscriptions.delete(uri);
                sendToRenderer('SIP:PRESENCE', { uri, state: 'offline' });
            });

            return { success: true };
        } catch (err) {
            console.warn(`[Presence] Failed to subscribe to ${uri}:`, err.message);
            return { success: false, error: err.message };
        }
    });

    // Unsubscribe from contact presence
    ipcMain.handle('CONTACTS:UNSUBSCRIBE', async (event, uri) => {
        const subscription = presenceSubscriptions.get(uri);
        if (subscription) {
            try {
                await subscription.unsubscribe();
                presenceSubscriptions.delete(uri);
                console.log(`[Presence] Unsubscribed from ${uri}`);
                return { success: true };
            } catch (err) {
                console.warn(`[Presence] Failed to unsubscribe from ${uri}:`, err.message);
                return { success: false, error: err.message };
            }
        }
        return { success: true }; // Already unsubscribed
    });

    // ========================================================================
    // Extension Profiles IPC Handlers
    // ========================================================================

    ipcMain.handle('PROFILES:LOAD', async () => {
        return loadProfiles();
    });

    ipcMain.handle('PROFILES:SAVE', async (event, profile) => {
        const profiles = loadProfiles();
        const existingIndex = profiles.findIndex(p => p.id === profile.id);

        // Encrypt password if provided
        if (profile.password) {
            profile.password = encryptValue(profile.password);
        }

        if (existingIndex >= 0) {
            profiles[existingIndex] = profile;
        } else {
            profiles.push(profile);
        }

        saveProfiles(profiles);
        return { success: true };
    });

    ipcMain.handle('PROFILES:DELETE', async (event, profileId) => {
        const profiles = loadProfiles();
        const filtered = profiles.filter(p => p.id !== profileId);
        saveProfiles(filtered);

        // If deleting active profile, clear it
        if (getActiveProfileId() === profileId) {
            setActiveProfileId(null);
        }

        return { success: true };
    });

    ipcMain.handle('PROFILES:GET_ACTIVE_ID', async () => {
        return getActiveProfileId();
    });

    ipcMain.handle('PROFILES:SET_ACTIVE', async (event, profileId) => {
        setActiveProfileId(profileId);
        return { success: true };
    });


    // Get current config
    ipcMain.handle('SIP:GET_CONFIG', async () => ({
        domain: CONFIG.sip.domain,
        server: CONFIG.sip.server,
        extension: CONFIG.sip.extension,
        password: CONFIG.sip.password,
        stunEnabled: CONFIG.sip.stunEnabled,
        keepAlive: CONFIG.sip.keepAlive
    }));

    // Status query
    ipcMain.handle('SIP:GET_STATUS', async () => {
        if (!sipStack) return { connected: false, registered: false };
        const { isRegistered, registeredExtension } = getRegistrationStatus();
        const info = sipStack.getInfo ? sipStack.getInfo() : {};
        return {
            connected: true,
            registered: isRegistered,
            extension: registeredExtension,
            ...info,
            muted: getMuted()
        };
    });

    // Get audio devices
    ipcMain.handle('AUDIO:GET_DEVICES', async () => {
        const portAudio = require('naudiodon');
        try {
            const devices = portAudio.getDevices();
            const inputDevices = devices.filter(d => d.maxInputChannels > 0);
            const outputDevices = devices.filter(d => d.maxOutputChannels > 0);
            return {
                input: inputDevices.map(d => ({ id: d.id, name: d.name })),
                output: outputDevices.map(d => ({ id: d.id, name: d.name })),
                currentInput: CONFIG.audio.inputDevice,
                currentOutput: CONFIG.audio.outputDevice
            };
        } catch (err) {
            console.error('[Audio] Failed to get devices:', err);
            return { input: [], output: [], error: err.message };
        }
    });

    // Terminal input from GUI -> Corvus
    ipcMain.on('terminal-input', (event, data) => {
        if (!corvus) return;

        if (!corvus._ipcStream) {
            corvus._ipcStream = createIpcStream();
            corvus.attachStream(corvus._ipcStream);
        }

        corvus._ipcStream.emit('data', data);
    });

    // Window controls
    ipcMain.handle('WINDOW:MINIMIZE', () => {
        if (mainWindow) mainWindow.minimize();
    });

    ipcMain.handle('WINDOW:MAXIMIZE', () => {
        if (mainWindow) {
            if (mainWindow.isMaximized()) {
                mainWindow.unmaximize();
            } else {
                mainWindow.maximize();
            }
        }
    });

    ipcMain.handle('WINDOW:CLOSE', () => {
        if (mainWindow) mainWindow.close();
    });
}

// ============================================================================
// Utilities
// ============================================================================

function createIpcStream() {
    const stream = new Duplex({
        read() { },
        write(chunk, encoding, callback) {
            sendToRenderer('terminal-output', chunk.toString());
            callback();
        }
    });

    stream.columns = 80;
    stream.rows = 24;
    stream.isTTY = true;

    return stream;
}

function sendToRenderer(channel, data) {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, data);
    }
}

// ============================================================================
// Shutdown
// ============================================================================

async function shutdown() {
    console.log('[Main] Shutting down...');

    // Stop dialer workers
    const dialerWorkers = getDialerWorkers();
    for (const [id, worker] of dialerWorkers) {
        worker.postMessage({ type: 'SHUTDOWN' });
    }

    // Stop SSH server
    shutdownSSHServer();

    // Destroy SIP stack
    await destroySipStack();

    // Destroy Corvus
    if (corvus) corvus.destroy();
}

process.on('SIGINT', () => {
    shutdown().then(() => process.exit(0));
});

process.on('SIGTERM', () => {
    shutdown().then(() => process.exit(0));
});
