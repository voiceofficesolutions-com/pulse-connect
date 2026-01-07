/**
 * Configuration Management
 * 
 * Handles loading, saving, and encryption of app configuration.
 * Uses Electron's safeStorage for OS-level encryption of sensitive values.
 */

const { app, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

// Config file path
const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');

// Default configuration (no sensitive values - user must enter password)
const DEFAULT_CONFIG = {
    sip: {
        domain: '',
        server: '',
        extension: '',
        password: '',
        stunEnabled: true,
        stunServer: 'stun.l.google.com',
        keepAlive: true
    },
    ssh: {
        port: 2222,
        hostKeyPath: path.join(__dirname, '../../ssh_host_key')
    },
    audio: {
        sampleRate: 8000,      // Network sample rate (don't change)
        nativeSampleRate: 48000,  // Hardware sample rate (try 16000 or 44100 for BT)
        channels: 1,
        bitDepth: 16,
        inputDevice: -1,  // -1 = default device
        outputDevice: -1
    }
};

/**
 * Encrypt sensitive data using OS keychain
 * @param {string} value - Value to encrypt
 * @returns {string|null} Base64-encoded encrypted value, or original if encryption unavailable
 */
function encryptValue(value) {
    if (!value) return null;
    try {
        if (safeStorage.isEncryptionAvailable()) {
            const encrypted = safeStorage.encryptString(value);
            return encrypted.toString('base64');
        }
    } catch (err) {
        console.warn('[Config] Encryption unavailable:', err.message);
    }
    return value; // Fallback to plaintext if encryption unavailable
}

/**
 * Decrypt sensitive data
 * @param {string} encrypted - Base64-encoded encrypted value or plaintext
 * @returns {string|null} Decrypted value, or original if it's plaintext
 */
function decryptValue(encrypted) {
    if (!encrypted) return null;

    // Check if this looks like an encrypted value (long base64 string)
    // safeStorage encrypted values are typically 40+ characters base64
    const looksEncrypted = encrypted.length > 40 && /^[A-Za-z0-9+/=]+$/.test(encrypted);

    if (!looksEncrypted) {
        // Likely plaintext password, return as-is
        console.log('[Config] Password appears to be plaintext, using as-is');
        return encrypted;
    }

    console.log('[Config] Password appears encrypted, attempting decryption...');

    try {
        if (safeStorage.isEncryptionAvailable()) {
            const buffer = Buffer.from(encrypted, 'base64');
            const decrypted = safeStorage.decryptString(buffer);
            console.log('[Config] Password decrypted successfully');
            return decrypted;
        } else {
            console.warn('[Config] Encryption not available, cannot decrypt');
            return null;
        }
    } catch (err) {
        // Decryption failed - this could be corrupted or from a different machine
        console.error('[Config] Decryption failed:', err.message);
        console.error('[Config] The saved password is corrupted. Please re-enter in Settings.');
        // Return null to force re-entry rather than using corrupted data
        return null;
    }
}

/**
 * Load persisted config or use defaults
 * @returns {Object} Configuration object
 */
function loadConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            const saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));

            // Decrypt sensitive values
            if (saved.sip && saved.sip.password) {
                saved.sip.password = decryptValue(saved.sip.password);
            }

            // Merge with defaults to ensure all keys exist
            return {
                sip: { ...DEFAULT_CONFIG.sip, ...saved.sip },
                ssh: { ...DEFAULT_CONFIG.ssh, ...saved.ssh },
                audio: { ...DEFAULT_CONFIG.audio, ...saved.audio }
            };
        }
    } catch (err) {
        console.warn('[Config] Failed to load config, using defaults:', err.message);
    }
    return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
}

/**
 * Save config to disk (with encryption for sensitive values)
 * @param {Object} config - Configuration object to save
 */
function saveConfig(config) {
    try {
        // Create a copy to avoid mutating the original
        const toSave = JSON.parse(JSON.stringify(config));

        // Encrypt sensitive values
        if (toSave.sip && toSave.sip.password) {
            toSave.sip.password = encryptValue(toSave.sip.password);
        }

        fs.writeFileSync(CONFIG_PATH, JSON.stringify(toSave, null, 2));
        console.log('[Config] Configuration saved (password encrypted)');
    } catch (err) {
        console.error('[Config] Failed to save config:', err.message);
    }
}

// Configuration singleton (loaded from file or env vars)
const CONFIG = loadConfig();

// Override from environment if present
if (process.env.SIP_DOMAIN) CONFIG.sip.domain = process.env.SIP_DOMAIN;
if (process.env.SIP_SERVER) CONFIG.sip.server = process.env.SIP_SERVER;
if (process.env.SIP_EXTENSION) CONFIG.sip.extension = process.env.SIP_EXTENSION;
if (process.env.SIP_PASSWORD) CONFIG.sip.password = process.env.SIP_PASSWORD;
if (process.env.SSH_PORT) CONFIG.ssh.port = parseInt(process.env.SSH_PORT, 10);

// ============================================================================
// Call Log Persistence
// ============================================================================

const CALL_LOG_PATH = path.join(app.getPath('userData'), 'call-log.json');

/**
 * Load call log from disk
 * @returns {Array} Call log entries
 */
function loadCallLog() {
    try {
        if (fs.existsSync(CALL_LOG_PATH)) {
            const data = fs.readFileSync(CALL_LOG_PATH, 'utf8');
            const parsed = JSON.parse(data);
            console.log(`[Config] Loaded ${parsed.length} call log entries`);
            return parsed;
        }
    } catch (err) {
        console.warn('[Config] Failed to load call log:', err.message);
    }
    return [];
}

/**
 * Save call log to disk
 * @param {Array} callLog - Call log entries to save
 */
function saveCallLog(callLog) {
    try {
        fs.writeFileSync(CALL_LOG_PATH, JSON.stringify(callLog, null, 2));
        console.log(`[Config] Saved ${callLog.length} call log entries`);
    } catch (err) {
        console.error('[Config] Failed to save call log:', err.message);
    }
}

// ============================================================================
// Contacts Persistence
// ============================================================================

const CONTACTS_PATH = path.join(app.getPath('userData'), 'contacts.json');

/**
 * Load contacts from disk
 * @returns {Array} Contact entries
 */
function loadContacts() {
    try {
        if (fs.existsSync(CONTACTS_PATH)) {
            const data = fs.readFileSync(CONTACTS_PATH, 'utf8');
            const parsed = JSON.parse(data);
            console.log(`[Config] Loaded ${parsed.length} contacts`);
            return parsed;
        }
    } catch (err) {
        console.warn('[Config] Failed to load contacts:', err.message);
    }
    return [];
}

/**
 * Save contacts to disk
 * @param {Array} contacts - Contact entries to save
 */
function saveContacts(contacts) {
    try {
        fs.writeFileSync(CONTACTS_PATH, JSON.stringify(contacts, null, 2));
        console.log(`[Config] Saved ${contacts.length} contacts`);
    } catch (err) {
        console.error('[Config] Failed to save contacts:', err.message);
    }
}

// ============================================================================
// Extension Profiles Persistence
// ============================================================================

const PROFILES_PATH = path.join(app.getPath('userData'), 'profiles.json');
const ACTIVE_PROFILE_PATH = path.join(app.getPath('userData'), 'active-profile.txt');

/**
 * Load extension profiles from disk
 * @returns {Array} Profile entries
 */
function loadProfiles() {
    try {
        if (fs.existsSync(PROFILES_PATH)) {
            const data = fs.readFileSync(PROFILES_PATH, 'utf8');
            const parsed = JSON.parse(data);
            console.log(`[Config] Loaded ${parsed.length} profiles`);
            return parsed;
        }
    } catch (err) {
        console.warn('[Config] Failed to load profiles:', err.message);
    }
    return [];
}

/**
 * Save extension profiles to disk
 * @param {Array} profiles - Profile entries to save
 */
function saveProfiles(profiles) {
    try {
        fs.writeFileSync(PROFILES_PATH, JSON.stringify(profiles, null, 2));
        console.log(`[Config] Saved ${profiles.length} profiles`);
    } catch (err) {
        console.error('[Config] Failed to save profiles:', err.message);
    }
}

/**
 * Get active profile ID
 * @returns {string|null} Active profile ID
 */
function getActiveProfileId() {
    try {
        if (fs.existsSync(ACTIVE_PROFILE_PATH)) {
            return fs.readFileSync(ACTIVE_PROFILE_PATH, 'utf8').trim();
        }
    } catch (err) {
        console.warn('[Config] Failed to load active profile ID:', err.message);
    }
    return null;
}

/**
 * Set active profile ID
 * @param {string} profileId - Profile ID to set as active
 */
function setActiveProfileId(profileId) {
    try {
        fs.writeFileSync(ACTIVE_PROFILE_PATH, profileId || '');
        console.log(`[Config] Set active profile: ${profileId}`);
    } catch (err) {
        console.error('[Config] Failed to save active profile ID:', err.message);
    }
}

module.exports = {
    CONFIG,
    loadConfig,
    saveConfig,
    DEFAULT_CONFIG,
    loadCallLog,
    saveCallLog,
    loadContacts,
    saveContacts,
    loadProfiles,
    saveProfiles,
    getActiveProfileId,
    setActiveProfileId,
    encryptValue,
    decryptValue
};
