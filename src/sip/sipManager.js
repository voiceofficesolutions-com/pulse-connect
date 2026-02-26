/**
 * SIP Manager - SIP Stack Lifecycle and Event Handling
 * 
 * Manages SipClient initialization, registration, and event forwarding.
 */

const { SipClient } = require('pulse-core');

// SIP state
let sipStack = null;
let isRegistered = false;
let registeredExtension = null;
const activeCallsMap = new Map();

/**
 * Initialize SIP stack
 * @param {Object} config - SIP configuration
 * @param {Object} dependencies - External dependencies
 * @param {Function} dependencies.sendToRenderer - IPC send function
 * @param {Map} dependencies.activeCallAudio - Audio cleanup tracking
 * @param {boolean} [autoRegister=false] - Whether to auto-register on init
 * @returns {Object} SipClient instance
 */
async function initializeSipStack(config, dependencies = {}, autoRegister = false) {
    const { sendToRenderer, activeCallAudio } = dependencies;

    try {
        // Create SipClient instance
        sipStack = new SipClient({
            domain: config.sip.domain || 'localhost',
            server: config.sip.server || config.sip.domain || 'localhost',
            extension: config.sip.extension || 'anonymous',
            password: config.sip.password || '',
            callTimeoutMs: 0,           // 0 = no timeout (disabled)
            hangupDelayMs: 0,           // 0 = no auto-hangup
            logger: console,
            handleIncomingCalls: true,
            // NAT traversal settings
            stunEnabled: config.sip.stunEnabled,
            stunServer: config.sip.stunServer || 'stun.l.google.com',
            keepAlive: config.sip.keepAlive
        });

        // Connect to SIP network (just UDP socket, no registration)
        await sipStack.connect();

        // Bind events if sendToRenderer is provided
        if (sendToRenderer) {
            bindStackEventsToRenderer(sipStack, sendToRenderer, activeCallAudio, config);
        }

        console.log('[Main] SIP stack connected (not registered)');

        // Only auto-register if explicitly requested AND credentials exist
        if (autoRegister && config.sip.extension && config.sip.password) {
            try {
                await sipStack.register();
                isRegistered = true;
                registeredExtension = config.sip.extension;
                console.log('[Main] SIP stack registered');
            } catch (err) {
                console.warn('[Main] Auto-registration failed:', err.message);
                // Stack is still usable, just not registered
            }
        }

        return sipStack;

    } catch (err) {
        console.error('[Main] Failed to initialize SIP stack:', err);
        return null;
    }
}

/**
 * Bind SIP stack events to renderer via IPC
 * @param {Object} stack - SipClient instance
 * @param {Function} sendToRenderer - IPC send function
 * @param {Map} activeCallAudio - Audio cleanup tracking
 * @param {Object} config - SIP configuration
 */
function bindStackEventsToRenderer(stack, sendToRenderer, activeCallAudio, config) {
    if (!stack) return;

    // Track active calls for the renderer
    const activeCalls = new Map();

    // Incoming call event (pulse-core uses 'incomingCall')
    stack.on('incomingCall', (call) => {
        activeCalls.set(call.callId, call);
        sendToRenderer('SIP:INCOMING', {
            callId: call.callId,
            from: call.from,
            to: call.to
        });
        sendToRenderer('SIP:STATUS', { callId: call.callId, state: 'ringing' });
    });

    // Call established
    stack.on('call-established', (data) => {
        // Only send serializable data (not rtpSocket, etc.)
        sendToRenderer('SIP:STATUS', {
            callId: data.callId,
            state: 'established',
            from: data.from,
            to: data.to
        });
    });

    // Call terminated
    stack.on('call-terminated', (data) => {
        activeCalls.delete(data.callId);

        // Clean up audio resources for this call
        if (activeCallAudio) {
            const audioCleanup = activeCallAudio.get(data.callId);
            if (audioCleanup) {
                audioCleanup();
                activeCallAudio.delete(data.callId);
            }
        }

        // Only send serializable data
        sendToRenderer('SIP:STATUS', {
            callId: data.callId,
            state: 'terminated',
            reason: data.reason
        });
    });

    // Registration events
    stack.on('registered', (data) => {
        isRegistered = true;
        registeredExtension = data?.extension || config.sip.extension;
        sendToRenderer('SIP:REGISTERED', { extension: registeredExtension });
    });

    stack.on('unregistered', () => {
        isRegistered = false;
        registeredExtension = null;
        sendToRenderer('SIP:UNREGISTERED', {});
    });

    // Hold state changes
    stack.on('hold-state-changed', (data) => {
        sendToRenderer('SIP:STATUS', { callId: data.callId, state: data.isHeld ? 'hold' : 'established' });
    });

    // Store active calls reference for answer/hangup
    stack._activeCalls = activeCalls;
}

/**
 * Get SIP stack instance
 * @returns {Object|null}
 */
function getSipStack() {
    return sipStack;
}

/**
 * Get registration status
 * @returns {Object}
 */
function getRegistrationStatus() {
    return {
        isRegistered,
        registeredExtension
    };
}

/**
 * Set registration status
 * @param {boolean} registered
 * @param {string} extension
 */
function setRegistrationStatus(registered, extension) {
    isRegistered = registered;
    registeredExtension = extension;
}

/**
 * Get active calls map
 * @returns {Map}
 */
function getActiveCallsMap() {
    return activeCallsMap;
}

/**
 * Destroy SIP stack
 */
async function destroySipStack() {
    if (sipStack) {
        await sipStack.destroy();
        sipStack = null;
        isRegistered = false;
        registeredExtension = null;
    }
}

module.exports = {
    initializeSipStack,
    bindStackEventsToRenderer,
    getSipStack,
    getRegistrationStatus,
    setRegistrationStatus,
    getActiveCallsMap,
    destroySipStack
};
