/**
 * Preload Script - Secure IPC Bridge
 * 
 * Exposes a safe API to the renderer via contextBridge.
 * No Node.js APIs leak to the renderer.
 */

const { contextBridge, ipcRenderer } = require('electron');

// Typed channel lists for safety
const INVOKE_CHANNELS = [
    'SIP:DIAL',
    'SIP:HANGUP',
    'SIP:ANSWER',
    'SIP:MUTE',
    'SIP:HOLD',
    'SIP:RESUME',
    'SIP:REGISTER',
    'SIP:CONFIGURE',
    'SIP:GET_STATUS',
    'SIP:GET_CONFIG',
    'AUDIO:GET_DEVICES',
    'CALL_LOG:LOAD',
    'CALL_LOG:SAVE',
    'CONTACTS:LOAD',
    'CONTACTS:SAVE',
    'CONTACTS:SUBSCRIBE',
    'CONTACTS:UNSUBSCRIBE',
    'PROFILES:LOAD',
    'PROFILES:SAVE',
    'PROFILES:DELETE',
    'PROFILES:GET_ACTIVE_ID',
    'PROFILES:SET_ACTIVE',
    'WINDOW:MINIMIZE',
    'WINDOW:MAXIMIZE',
    'WINDOW:CLOSE'
];

const LISTEN_CHANNELS = [
    'SIP:STATUS',
    'SIP:INCOMING',
    'SIP:REGISTERED',
    'SIP:UNREGISTERED',
    'SIP:ERROR',
    'SIP:PRESENCE',
    'CONSOLE:LINK',
    'PROFILES:REFRESH',
    'AUDIO:MUTE_STATE',
    'terminal-output'
];

// Expose safe API to renderer
contextBridge.exposeInMainWorld('pulse', {
    // =========================================================================
    // SIP Controls
    // =========================================================================

    /**
     * Dial a number
     * @param {string} number - Destination number or SIP URI
     * @param {object} options - Call options (carrierId, timeout, etc.)
     * @returns {Promise<{callId: string, destination: string}>}
     */
    dial: (number, options = {}) => ipcRenderer.invoke('SIP:DIAL', number, options),

    /**
     * Hang up a call
     * @param {string} callId - Call ID to hang up (optional, hangs up current)
     */
    hangup: (callId) => ipcRenderer.invoke('SIP:HANGUP', callId),

    /**
     * Answer an incoming call
     * @param {string} callId - Call ID to answer
     */
    answer: (callId) => ipcRenderer.invoke('SIP:ANSWER', callId),

    /**
     * Toggle or set mute state
     * @param {boolean} enabled - Mute state (optional, toggles if not provided)
     */
    mute: (enabled) => ipcRenderer.invoke('SIP:MUTE', enabled),

    /**
     * Put call on hold
     * @param {string} callId - Call ID to hold
     */
    hold: (callId) => ipcRenderer.invoke('SIP:HOLD', callId),

    /**
     * Resume held call
     * @param {string} callId - Call ID to resume
     */
    resume: (callId) => ipcRenderer.invoke('SIP:RESUME', callId),

    /**
     * Register with SIP server
     * @param {object} config - Optional credentials override
     */
    register: (config) => ipcRenderer.invoke('SIP:REGISTER', config),

    /**
     * Update SIP configuration
     * @param {object} config - Configuration object
     */
    configure: (config) => ipcRenderer.invoke('SIP:CONFIGURE', config),

    /**
     * Get current status
     * @returns {Promise<object>} Status object
     */
    getStatus: () => ipcRenderer.invoke('SIP:GET_STATUS'),

    /**
     * Get current configuration
     * @returns {Promise<object>} Config object (domain, extension, etc.)
     */
    getConfig: () => ipcRenderer.invoke('SIP:GET_CONFIG'),

    /**
     * Load call log from disk
     * @returns {Promise<Array>} Call log entries
     */
    loadCallLog: () => ipcRenderer.invoke('CALL_LOG:LOAD'),

    /**
     * Save call log to disk
     * @param {Array} callLog - Call log entries
     * @returns {Promise<object>} Success result
     */
    saveCallLog: (callLog) => ipcRenderer.invoke('CALL_LOG:SAVE', callLog),

    /**
     * Load contacts from disk
     * @returns {Promise<Array>} Contact entries
     */
    loadContacts: () => ipcRenderer.invoke('CONTACTS:LOAD'),

    /**
     * Save contacts to disk
     * @param {Array} contacts - Contact entries
     * @returns {Promise<object>} Success result
     */
    saveContacts: (contacts) => ipcRenderer.invoke('CONTACTS:SAVE', contacts),

    /**
     * Subscribe to contact presence
     * @param {string} uri - Contact SIP URI
     * @returns {Promise<object>} Success result
     */
    subscribePresence: (uri) => ipcRenderer.invoke('CONTACTS:SUBSCRIBE', uri),

    /**
     * Unsubscribe from contact presence
     * @param {string} uri - Contact SIP URI
     * @returns {Promise<object>} Success result
     */
    unsubscribePresence: (uri) => ipcRenderer.invoke('CONTACTS:UNSUBSCRIBE', uri),

    // =========================================================================
    // Extension Profiles
    // =========================================================================

    /**
     * Load all extension profiles
     * @returns {Promise<Array>} Profile entries
     */
    loadProfiles: () => ipcRenderer.invoke('PROFILES:LOAD'),

    /**
     * Save extension profile
     * @param {object} profile - Profile to save
     * @returns {Promise<object>} Success result
     */
    saveProfile: (profile) => ipcRenderer.invoke('PROFILES:SAVE', profile),

    /**
     * Delete extension profile
     * @param {string} profileId - Profile ID to delete
     * @returns {Promise<object>} Success result
     */
    deleteProfile: (profileId) => ipcRenderer.invoke('PROFILES:DELETE', profileId),

    /**
     * Get active profile ID
     * @returns {Promise<string|null>} Active profile ID
     */
    getActiveProfileId: () => ipcRenderer.invoke('PROFILES:GET_ACTIVE_ID'),

    /**
     * Set active profile
     * @param {string} profileId - Profile ID to set as active
     * @returns {Promise<object>} Success result
     */
    setActiveProfile: (profileId) => ipcRenderer.invoke('PROFILES:SET_ACTIVE', profileId),

    // =========================================================================
    // Window Controls
    // =========================================================================

    minimize: () => ipcRenderer.invoke('WINDOW:MINIMIZE'),
    maximize: () => ipcRenderer.invoke('WINDOW:MAXIMIZE'),
    close: () => ipcRenderer.invoke('WINDOW:CLOSE'),

    // =========================================================================
    // Audio
    // =========================================================================

    getAudioDevices: () => ipcRenderer.invoke('AUDIO:GET_DEVICES'),

    // =========================================================================
    // Event Listeners
    // =========================================================================

    /**
     * Subscribe to call status changes
     * @param {function} callback - Handler (event, {callId, state, data})
     * @returns {function} Unsubscribe function
     */
    onStatusChange: (callback) => {
        const handler = (event, data) => callback(data);
        ipcRenderer.on('SIP:STATUS', handler);
        return () => ipcRenderer.removeListener('SIP:STATUS', handler);
    },

    /**
     * Subscribe to incoming call notifications
     * @param {function} callback - Handler (event, {callId, from, to})
     * @returns {function} Unsubscribe function
     */
    onIncomingCall: (callback) => {
        const handler = (event, data) => callback(data);
        ipcRenderer.on('SIP:INCOMING', handler);
        return () => ipcRenderer.removeListener('SIP:INCOMING', handler);
    },

    /**
     * Subscribe to registration events
     * @param {function} callback - Handler (event, {extension})
     * @returns {function} Unsubscribe function
     */
    onRegistered: (callback) => {
        const handler = (event, data) => callback(data);
        ipcRenderer.on('SIP:REGISTERED', handler);
        return () => ipcRenderer.removeListener('SIP:REGISTERED', handler);
    },

    /**
     * Subscribe to unregistration events
     * @param {function} callback - Handler
     * @returns {function} Unsubscribe function
     */
    onUnregistered: (callback) => {
        const handler = (event, data) => callback(data);
        ipcRenderer.on('SIP:UNREGISTERED', handler);
        return () => ipcRenderer.removeListener('SIP:UNREGISTERED', handler);
    },

    /**
     * Subscribe to SIP errors
     * @param {function} callback - Handler (event, {message})
     * @returns {function} Unsubscribe function
     */
    onError: (callback) => {
        const handler = (event, data) => callback(data);
        ipcRenderer.on('SIP:ERROR', handler);
        return () => ipcRenderer.removeListener('SIP:ERROR', handler);
    },

    /**
     * Subscribe to presence state changes
     * @param {function} callback - Handler (event, {uri, state})
     * @returns {function} Unsubscribe function
     */
    onPresenceChange: (callback) => {
        const handler = (event, data) => callback(data);
        ipcRenderer.on('SIP:PRESENCE', handler);
        return () => ipcRenderer.removeListener('SIP:PRESENCE', handler);
    },

    /**
     * Subscribe to console link events (when link command is used)
     * @param {function} callback - Handler (event, {domain, extension, password})
     * @returns {function} Unsubscribe function
     */
    onConsoleLink: (callback) => {
        const handler = (event, data) => callback(data);
        ipcRenderer.on('CONSOLE:LINK', handler);
        return () => ipcRenderer.removeListener('CONSOLE:LINK', handler);
    },

    onProfilesRefresh: (callback) => {
        const handler = (event, data) => callback(data);
        ipcRenderer.on('PROFILES:REFRESH', handler);
        return () => ipcRenderer.removeListener('PROFILES:REFRESH', handler);
    },

    /**
     * Subscribe to mute state changes
     * @param {function} callback - Handler (event, {muted})
     * @returns {function} Unsubscribe function
     */
    onMuteChange: (callback) => {
        const handler = (event, data) => callback(data);
        ipcRenderer.on('AUDIO:MUTE_STATE', handler);
        return () => ipcRenderer.removeListener('AUDIO:MUTE_STATE', handler);
    },

    // =========================================================================
    // Terminal Bridge (for xterm.js)
    // =========================================================================

    /**
     * Send terminal input to Corvus console
     * @param {string} data - Input data (keystrokes)
     */
    terminalInput: (data) => {
        ipcRenderer.send('terminal-input', data);
    },

    /**
     * Subscribe to terminal output from Corvus console
     * @param {function} callback - Handler (data: string)
     * @returns {function} Unsubscribe function
     */
    onTerminalOutput: (callback) => {
        const handler = (event, data) => callback(data);
        ipcRenderer.on('terminal-output', handler);
        return () => ipcRenderer.removeListener('terminal-output', handler);
    }
});

// Expose platform info for UI adaptation
contextBridge.exposeInMainWorld('platform', {
    isMac: process.platform === 'darwin',
    isWindows: process.platform === 'win32',
    isLinux: process.platform === 'linux'
});
