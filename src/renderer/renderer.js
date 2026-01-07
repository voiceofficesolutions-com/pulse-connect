/**
 * Pulse Client - Renderer Script
 * 
 * Connects UI elements to the preload API (window.pulse).
 * No Node.js APIs available here - pure browser sandbox.
 */

// ============================================================================
// State
// ============================================================================

const state = {
    currentCallId: null,
    incomingCallId: null,
    callStartTime: null,
    durationInterval: null,
    isMuted: false,
    isRegistered: false,
    terminal: null,
    callLog: [],
    currentCallMetadata: null,
    contacts: [],
    contactPresence: new Map(), // uri -> presence state
    profiles: [],
    activeProfileId: null,
    editingProfileId: null
};

// ============================================================================
// DOM Elements
// ============================================================================

const elements = {
    phoneInput: document.getElementById('phone-number'),
    clearBtn: document.getElementById('clear-btn'),
    callBtn: document.getElementById('call-btn'),
    hangupBtn: document.getElementById('hangup-btn'),
    muteBtn: document.getElementById('mute-btn'),
    activeCall: document.getElementById('active-call'),
    callDestination: document.getElementById('call-destination'),
    callStatus: document.getElementById('call-status'),
    callDuration: document.getElementById('call-duration'),
    registrationStatus: document.getElementById('registration-status'),
    terminalContainer: document.getElementById('terminal-container'),
    terminalClear: document.getElementById('terminal-clear'),
    incomingModal: document.getElementById('incoming-modal'),
    incomingFrom: document.getElementById('incoming-from'),
    answerBtn: document.getElementById('answer-btn'),
    rejectBtn: document.getElementById('reject-btn'),
    settingsBtn: document.getElementById('settings-btn'),
    settingsModal: document.getElementById('settings-modal'),
    settingsForm: document.getElementById('settings-form'),
    settingsCancel: document.getElementById('settings-cancel'),
    minimizeBtn: document.getElementById('minimize-btn'),
    maximizeBtn: document.getElementById('maximize-btn'),
    closeBtn: document.getElementById('close-btn')
};

// ============================================================================
// Dialpad
// ============================================================================

document.querySelectorAll('.dial-key').forEach((key) => {
    key.addEventListener('click', () => {
        const digit = key.dataset.key;
        elements.phoneInput.value += digit;
        elements.phoneInput.focus();
    });
});

elements.clearBtn.addEventListener('click', () => {
    elements.phoneInput.value = '';
    elements.phoneInput.focus();
});

// Keyboard input for dialing
elements.phoneInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && elements.phoneInput.value.trim()) {
        makeCall();
    }
});

// ============================================================================
// Call Controls
// ============================================================================

elements.callBtn.addEventListener('click', makeCall);
elements.hangupBtn.addEventListener('click', hangupCall);
elements.muteBtn.addEventListener('click', toggleMute);

async function makeCall() {
    const number = elements.phoneInput.value.trim();
    if (!number) return;

    try {
        elements.callBtn.disabled = true;
        elements.hangupBtn.disabled = false; // Enable immediately so user can cancel
        updateCallUI('connecting', number);

        const result = await window.pulse.dial(number);
        state.currentCallId = result.callId;
    } catch (err) {
        console.error('Call failed:', err);
        updateCallUI('failed', number);
        resetCallUI();
    }
}

async function hangupCall() {
    if (!state.currentCallId) return;

    try {
        await window.pulse.hangup(state.currentCallId);
    } catch (err) {
        console.error('Hangup failed:', err);
    }
}

async function toggleMute() {
    try {
        const result = await window.pulse.mute();
        state.isMuted = result.muted;
        updateMuteUI();
    } catch (err) {
        console.error('Mute toggle failed:', err);
    }
}

// ============================================================================
// Incoming Call Handling
// ============================================================================

elements.answerBtn.addEventListener('click', async () => {
    if (!state.incomingCallId) return;

    try {
        await window.pulse.answer(state.incomingCallId);
        state.currentCallId = state.incomingCallId;
        state.incomingCallId = null;
        hideIncomingModal();
        updateCallUI('established', elements.incomingFrom.textContent);
        elements.hangupBtn.disabled = false;
    } catch (err) {
        console.error('Answer failed:', err);
    }
});

elements.rejectBtn.addEventListener('click', async () => {
    if (!state.incomingCallId) return;

    try {
        await window.pulse.hangup(state.incomingCallId);
    } catch (err) {
        console.error('Reject failed:', err);
    }
    hideIncomingModal();
    state.incomingCallId = null;
});

function showIncomingModal(from) {
    elements.incomingFrom.textContent = from || 'Unknown Caller';
    elements.incomingModal.style.display = 'flex';
}

function hideIncomingModal() {
    elements.incomingModal.style.display = 'none';
}

// ============================================================================
// Settings Modal
// ============================================================================

elements.settingsBtn.addEventListener('click', async () => {
    console.log('Settings button clicked');

    // Load current config to populate form
    try {
        const config = await window.pulse.getConfig();
        document.getElementById('sip-domain').value = config.domain || '';
        document.getElementById('sip-server').value = config.server || '';
        document.getElementById('sip-extension').value = config.extension || '';
        document.getElementById('sip-password').value = config.password || '';
        document.getElementById('stun-enabled').checked = config.stunEnabled !== false;
        document.getElementById('keepalive-enabled').checked = config.keepAlive !== false;
    } catch (err) {
        console.warn('Failed to load config:', err);
    }

    // Load audio devices
    try {
        const devices = await window.pulse.getAudioDevices();
        const inputSelect = document.getElementById('audio-input');
        const outputSelect = document.getElementById('audio-output');

        // Clear and populate input devices
        inputSelect.innerHTML = '<option value="-1">Default</option>';
        devices.input.forEach(d => {
            const opt = document.createElement('option');
            opt.value = d.id;
            opt.textContent = d.name;
            if (d.id === devices.currentInput) opt.selected = true;
            inputSelect.appendChild(opt);
        });

        // Clear and populate output devices
        outputSelect.innerHTML = '<option value="-1">Default</option>';
        devices.output.forEach(d => {
            const opt = document.createElement('option');
            opt.value = d.id;
            opt.textContent = d.name;
            if (d.id === devices.currentOutput) opt.selected = true;
            outputSelect.appendChild(opt);
        });
    } catch (err) {
        console.warn('Failed to load audio devices:', err);
    }

    elements.settingsModal.style.display = 'flex';
});

elements.settingsCancel.addEventListener('click', () => {
    elements.settingsModal.style.display = 'none';
});

elements.settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const config = {
        domain: document.getElementById('sip-domain').value,
        server: document.getElementById('sip-server').value || null,
        extension: document.getElementById('sip-extension').value,
        password: document.getElementById('sip-password').value,
        stunEnabled: document.getElementById('stun-enabled').checked,
        keepAlive: document.getElementById('keepalive-enabled').checked,
        inputDevice: parseInt(document.getElementById('audio-input').value, 10),
        outputDevice: parseInt(document.getElementById('audio-output').value, 10)
    };

    try {
        await window.pulse.configure(config);
        await window.pulse.register(config);
        elements.settingsModal.style.display = 'none';
    } catch (err) {
        console.error('Registration failed:', err);
        alert('Registration failed: ' + err.message);
    }
});

// Close modals on backdrop click
document.querySelectorAll('.modal').forEach((modal) => {
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.style.display = 'none';
        }
    });
});

// Tab switching
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        switchTab(btn.dataset.tab);
    });
});

// Window controls
elements.minimizeBtn?.addEventListener('click', () => window.pulse.minimize());
elements.maximizeBtn?.addEventListener('click', () => window.pulse.maximize());
elements.closeBtn?.addEventListener('click', () => window.pulse.close());

// Contact management
document.getElementById('add-contact-btn')?.addEventListener('click', showAddContactModal);
document.getElementById('add-contact-fab')?.addEventListener('click', showAddContactModal);
document.getElementById('contact-cancel')?.addEventListener('click', () => {
    document.getElementById('contact-modal').style.display = 'none';
});

document.getElementById('contact-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('contact-id').value;
    const name = document.getElementById('contact-name').value.trim();
    const extension = document.getElementById('contact-extension').value.trim();

    if (name && extension) {
        if (id) {
            editContact(id, name, extension);
        } else {
            addContact(name, extension);
        }
        document.getElementById('contact-modal').style.display = 'none';
    }
});

// ============================================================================
// UI Updates
// ============================================================================

function updateCallUI(status, destination) {
    elements.activeCall.style.display = 'block';
    elements.callDestination.textContent = destination || '---';
    elements.callStatus.textContent = formatCallStatus(status);
    elements.callStatus.className = 'call-status ' + status;

    if (status === 'established') {
        state.callStartTime = Date.now();
        startDurationTimer();
    }
}

function resetCallUI() {
    elements.activeCall.style.display = 'none';
    elements.callBtn.disabled = false;
    elements.hangupBtn.disabled = true;
    elements.callStatus.textContent = '';
    elements.callDuration.textContent = '00:00';
    state.currentCallId = null;
    state.callStartTime = null;
    stopDurationTimer();
}

function updateMuteUI() {
    const mutedIcon = elements.muteBtn.querySelector('.muted-icon');
    const unmutedIcon = elements.muteBtn.querySelector('.unmuted-icon');

    if (state.isMuted) {
        mutedIcon.style.display = 'inline';
        unmutedIcon.style.display = 'none';
        elements.muteBtn.classList.add('muted');
    } else {
        mutedIcon.style.display = 'none';
        unmutedIcon.style.display = 'inline';
        elements.muteBtn.classList.remove('muted');
    }
}

function updateRegistrationUI(registered, extension) {
    state.isRegistered = registered;
    const statusEl = elements.registrationStatus;
    const textEl = statusEl.querySelector('.status-text');

    if (registered) {
        statusEl.classList.remove('offline');
        statusEl.classList.add('online');
        textEl.textContent = extension || 'Registered';
    } else {
        statusEl.classList.remove('online');
        statusEl.classList.add('offline');
        textEl.textContent = 'Offline';
    }
}

function formatCallStatus(status) {
    const labels = {
        connecting: 'Connecting...',
        ringing: 'Ringing...',
        established: 'Connected',
        terminated: 'Call Ended',
        failed: 'Failed',
        hold: 'On Hold'
    };
    return labels[status] || status;
}

function startDurationTimer() {
    stopDurationTimer();
    state.durationInterval = setInterval(() => {
        if (!state.callStartTime) return;
        const elapsed = Math.floor((Date.now() - state.callStartTime) / 1000);
        const mins = Math.floor(elapsed / 60).toString().padStart(2, '0');
        const secs = (elapsed % 60).toString().padStart(2, '0');
        elements.callDuration.textContent = `${mins}:${secs}`;
    }, 1000);
}

function stopDurationTimer() {
    if (state.durationInterval) {
        clearInterval(state.durationInterval);
        state.durationInterval = null;
    }
}

// ============================================================================
// Event Subscriptions
// ============================================================================

window.pulse.onStatusChange((data) => {
    console.log('[StatusChange] Received:', data);
    console.log('[StatusChange] Current call ID:', state.currentCallId);
    console.log('[StatusChange] Current metadata:', state.currentCallMetadata);

    if (data.callId === state.currentCallId || !state.currentCallId) {
        console.log('[StatusChange] Processing status:', data.state);

        switch (data.state) {
            case 'ringing':
            case 'trying':
                updateCallUI('ringing', elements.callDestination.textContent);
                // Track call start metadata
                if (!state.currentCallMetadata) {
                    console.log('[StatusChange] Creating metadata for outgoing call');
                    state.currentCallMetadata = {
                        number: elements.callDestination.textContent,
                        type: 'outgoing',
                        timestamp: Date.now(),
                        startTime: null
                    };
                    console.log('[StatusChange] Metadata created:', state.currentCallMetadata);
                }
                break;
            case 'established':
            case 'confirmed':
                updateCallUI('established', elements.callDestination.textContent);
                // Record when call actually connected
                if (state.currentCallMetadata) {
                    console.log('[StatusChange] Recording start time');
                    state.currentCallMetadata.startTime = Date.now();
                } else {
                    console.warn('[StatusChange] No metadata exists when call established!');
                }
                break;
            case 'terminated':
            case 'failed':
                console.log('[StatusChange] Call ending, metadata:', state.currentCallMetadata);

                // Log the call
                if (state.currentCallMetadata) {
                    const duration = state.currentCallMetadata.startTime
                        ? Math.floor((Date.now() - state.currentCallMetadata.startTime) / 1000)
                        : 0;

                    let status = 'completed';
                    if (data.state === 'failed') {
                        status = data.reason === 'cancelled' ? 'cancelled' : 'failed';
                    } else if (duration === 0) {
                        status = 'cancelled';
                    }

                    console.log('[StatusChange] Logging call with status:', status, 'duration:', duration);

                    addCallLogEntry({
                        number: state.currentCallMetadata.number,
                        type: state.currentCallMetadata.type,
                        status: status,
                        duration: duration > 0 ? duration : null,
                        timestamp: state.currentCallMetadata.timestamp
                    });

                    state.currentCallMetadata = null;
                } else {
                    console.warn('[StatusChange] No metadata to log!');
                }

                // Reset UI immediately to prevent timer drift and repeated hangups
                resetCallUI();
                break;
        }
    } else {
        console.log('[StatusChange] Ignoring - call ID mismatch');
    }
});

window.pulse.onIncomingCall((data) => {
    console.log('Incoming call:', data);
    state.incomingCallId = data.callId;

    // Track incoming call metadata
    state.currentCallMetadata = {
        number: data.from,
        type: 'incoming',
        timestamp: Date.now(),
        startTime: null
    };

    showIncomingModal(data.from);
});

window.pulse.onRegistered((data) => {
    console.log('Registered:', data);
    updateRegistrationUI(true, data.extension);
});

window.pulse.onUnregistered(() => {
    console.log('Unregistered');
    updateRegistrationUI(false);
});

window.pulse.onError((data) => {
    console.error('SIP Error:', data.message);
});

window.pulse.onMuteChange((data) => {
    state.isMuted = data.muted;
    updateMuteUI();
});

window.pulse.onPresenceChange((data) => {
    console.log('[Presence] State change:', data);
    if (data.uri && data.state) {
        updateContactPresence(data.uri, data.state);
    }
});

// ============================================================================
// Terminal (optional - only if xterm is available)
// ============================================================================

function initTerminal() {
    // Terminal is optional - skip if xterm not bundled
    if (typeof Terminal === 'undefined') {
        console.log('xterm not available, terminal disabled');
        elements.terminalContainer.innerHTML = '<div style="padding: 20px; color: #888;">Terminal requires xterm.js bundling</div>';
        return;
    }

    const terminal = new Terminal({
        theme: {
            background: '#0a0a14',
            foreground: '#e0e0e0',
            cursor: '#00d4ff'
        },
        fontFamily: '"Fira Code", Consolas, monospace',
        fontSize: 13,
        cursorBlink: true
    });

    terminal.open(elements.terminalContainer);
    state.terminal = terminal;

    // Handle terminal input -> Main process
    terminal.onData((data) => {
        window.pulse.terminalInput(data);
    });

    // Handle terminal output <- Main process
    window.pulse.onTerminalOutput((data) => {
        terminal.write(data);
    });

    elements.terminalClear.addEventListener('click', () => {
        terminal.clear();
    });
}

// ============================================================================
// Initialization
// ============================================================================

// ============================================================================
// Tab Management
// ============================================================================

function switchTab(tabName) {
    // Update tab buttons
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    // Update tab content
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.toggle('active', content.id === `${tabName}-tab`);
    });
}

// ============================================================================
// Call Log Management
// ============================================================================

function addCallLogEntry(entry) {
    console.log('[CallLog] Adding entry:', entry);
    state.callLog.unshift(entry); // Add to beginning
    if (state.callLog.length > 100) {
        state.callLog = state.callLog.slice(0, 100); // Keep last 100
    }
    renderCallLog();

    // Save to disk
    window.pulse.saveCallLog(state.callLog).catch(err => {
        console.error('[CallLog] Failed to save:', err);
    });
}

function renderCallLog() {
    const emptyState = document.getElementById('call-log-empty');
    const logList = document.getElementById('call-log-list');

    if (state.callLog.length === 0) {
        emptyState.classList.remove('hidden');
        logList.innerHTML = '';
        return;
    }

    emptyState.classList.add('hidden');

    logList.innerHTML = state.callLog.map(entry => {
        const icon = getCallIcon(entry.type, entry.status);
        const statusText = getCallStatusText(entry.status);
        const timeStr = formatCallTime(entry.timestamp);
        const durationStr = entry.duration ? formatDuration(entry.duration) : '';

        return `
            <div class="call-log-entry ${entry.type}">
                <div class="call-icon">${icon}</div>
                <div class="call-details">
                    <div class="call-number">${entry.number}</div>
                    <div class="call-meta">
                        <span class="call-status">${statusText}</span>
                        ${durationStr ? `<span>•</span><span class="call-duration">${durationStr}</span>` : ''}
                        <span>•</span>
                        <span>${timeStr}</span>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

function getCallIcon(type, status) {
    if (status === 'missed') return '📵';
    if (status === 'failed') return '⚠️';
    if (type === 'outgoing') return '📞';
    if (type === 'incoming') return '📲';
    return '📞';
}

function getCallStatusText(status) {
    const labels = {
        completed: 'Completed',
        missed: 'Missed',
        failed: 'Failed',
        cancelled: 'Cancelled',
        rejected: 'Rejected'
    };
    return labels[status] || status;
}

function formatCallTime(timestamp) {
    const now = new Date();
    const callTime = new Date(timestamp);
    const diff = now - callTime;

    // Less than a minute
    if (diff < 60000) return 'Just now';

    // Less than an hour
    if (diff < 3600000) {
        const mins = Math.floor(diff / 60000);
        return `${mins} min${mins > 1 ? 's' : ''} ago`;
    }

    // Today
    if (callTime.toDateString() === now.toDateString()) {
        return callTime.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    }

    // Yesterday
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (callTime.toDateString() === yesterday.toDateString()) {
        return 'Yesterday ' + callTime.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    }

    // Older
    return callTime.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatDuration(seconds) {
    if (seconds < 60) {
        return `${seconds}s`;
    }
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// ============================================================================
// Initialization
// ============================================================================

// ============================================================================
// Contacts Management
// ============================================================================

async function loadContacts() {
    try {
        const contacts = await window.pulse.loadContacts();
        state.contacts = contacts;
        renderContacts();

        // Subscribe to presence for all contacts (using Asterisk hint convention)
        for (const contact of contacts) {
            const domain = await getDomain();
            // Use *9...* format for Asterisk BLF hints
            const uri = `sip:*9${contact.extension}*@${domain}`;
            subscribeToPresence(uri);
        }

        console.log(`[Contacts] Loaded ${contacts.length} contacts`);
    } catch (err) {
        console.warn('[Contacts] Failed to load:', err);
    }
}

async function saveContacts() {
    try {
        await window.pulse.saveContacts(state.contacts);
    } catch (err) {
        console.error('[Contacts] Failed to save:', err);
    }
}

function addContact(name, extension) {
    const contact = {
        id: Date.now().toString(),
        name,
        extension
    };

    state.contacts.push(contact);
    saveContacts();
    renderContacts();

    // Subscribe to presence (Asterisk hint)
    getDomain().then(domain => {
        const uri = `sip:*9${extension}*@${domain}`;
        subscribeToPresence(uri);
    });

    console.log('[Contacts] Added:', contact);
}

function editContact(id, name, extension) {
    const contact = state.contacts.find(c => c.id === id);
    if (contact) {
        const oldExtension = contact.extension;
        contact.name = name;
        contact.extension = extension;

        saveContacts();
        renderContacts();

        // Re-subscribe if extension changed
        if (oldExtension !== extension) {
            getDomain().then(domain => {
                const oldUri = `sip:*9${oldExtension}*@${domain}`;
                const newUri = `sip:*9${extension}*@${domain}`;
                window.pulse.unsubscribePresence(oldUri);
                subscribeToPresence(newUri);
            });
        }

        console.log('[Contacts] Edited:', contact);
    }
}

function deleteContact(id) {
    const index = state.contacts.findIndex(c => c.id === id);
    if (index !== -1) {
        const contact = state.contacts[index];
        state.contacts.splice(index, 1);

        saveContacts();
        renderContacts();

        // Unsubscribe from presence
        getDomain().then(domain => {
            const uri = `sip:*9${contact.extension}*@${domain}`;
            window.pulse.unsubscribePresence(uri);
            state.contactPresence.delete(uri);
        });

        console.log('[Contacts] Deleted:', contact);
    }
}

function renderContacts() {
    const emptyState = document.getElementById('contacts-empty');
    const contactsList = document.getElementById('contacts-list');
    const fabBtn = document.getElementById('add-contact-fab');

    if (state.contacts.length === 0) {
        emptyState.classList.remove('hidden');
        contactsList.innerHTML = '';
        if (fabBtn) fabBtn.style.display = 'none';
        return;
    }

    emptyState.classList.add('hidden');
    if (fabBtn) fabBtn.style.display = 'flex';

    contactsList.innerHTML = state.contacts.map(contact => {
        // Use *9...* hint URI for presence lookup
        const uri = `sip:*9${contact.extension}*@${state.config?.domain || ''}`;
        const presenceState = state.contactPresence.get(uri) || 'offline';
        const statusClass = mapPresenceState(presenceState);

        return `
            <div class="contact-entry" data-id="${contact.id}">
                <div class="contact-status ${statusClass}"></div>
                <div class="contact-info">
                    <div class="contact-name">${escapeHtml(contact.name)}</div>
                    <div class="contact-extension">${escapeHtml(contact.extension)}</div>
                </div>
                <div class="contact-actions">
                    <button class="contact-action-btn call" data-extension="${escapeHtml(contact.extension)}">Call</button>
                    <button class="contact-action-btn edit" data-id="${contact.id}">Edit</button>
                    <button class="contact-action-btn delete" data-id="${contact.id}">Delete</button>
                </div>
            </div>
        `;
    }).join('');

    // Attach event listeners
    attachContactEventListeners();
}

function attachContactEventListeners() {
    // Call buttons
    document.querySelectorAll('.contact-action-btn.call').forEach(btn => {
        btn.addEventListener('click', () => {
            const extension = btn.dataset.extension;
            dialContact(extension);
        });
    });

    // Edit buttons
    document.querySelectorAll('.contact-action-btn.edit').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.dataset.id;
            showEditContactModal(id);
        });
    });

    // Delete buttons
    document.querySelectorAll('.contact-action-btn.delete').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.dataset.id;
            const contact = state.contacts.find(c => c.id === id);
            if (contact && confirm(`Delete contact "${contact.name}"?`)) {
                deleteContact(id);
            }
        });
    });
}

function showAddContactModal() {
    const modal = document.getElementById('contact-modal');
    const title = document.getElementById('contact-modal-title');
    const form = document.getElementById('contact-form');

    title.textContent = 'Add Contact';
    form.reset();
    document.getElementById('contact-id').value = '';
    modal.style.display = 'flex';
}

function showEditContactModal(id) {
    const contact = state.contacts.find(c => c.id === id);
    if (!contact) return;

    const modal = document.getElementById('contact-modal');
    const title = document.getElementById('contact-modal-title');

    title.textContent = 'Edit Contact';
    document.getElementById('contact-id').value = contact.id;
    document.getElementById('contact-name').value = contact.name;
    document.getElementById('contact-extension').value = contact.extension;
    modal.style.display = 'flex';
}

async function subscribeToPresence(uri) {
    try {
        const result = await window.pulse.subscribePresence(uri);
        if (result.success) {
            console.log(`[Presence] Subscribed to ${uri}`);
        } else {
            console.warn(`[Presence] Subscription failed for ${uri}`);
        }
    } catch (err) {
        console.warn(`[Presence] Error subscribing to ${uri}:`, err);
    }
}

function updateContactPresence(uri, presenceState) {
    state.contactPresence.set(uri, presenceState);
    renderContacts();
}

function mapPresenceState(state) {
    // Map SIP presence states to UI classes
    if (typeof state === 'object' && state.state) {
        state = state.state;
    }

    const stateStr = String(state).toLowerCase();

    if (stateStr.includes('open') || stateStr.includes('available')) return 'available';
    if (stateStr.includes('busy') || stateStr.includes('phone')) return 'busy';
    if (stateStr.includes('ring')) return 'ringing';
    return 'offline';
}

function dialContact(extension) {
    elements.phoneInput.value = extension;
    makeCall();
}

async function getDomain() {
    if (state.config && state.config.domain) {
        return state.config.domain;
    }

    try {
        const config = await window.pulse.getConfig();
        state.config = config;
        return config.domain;
    } catch (err) {
        console.warn('[Contacts] Failed to get domain:', err);
        return '';
    }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// ============================================================================
// Initialization
// ============================================================================

async function init() {
    console.log('Pulse Client initializing...');

    try {
        const status = await window.pulse.getStatus();
        if (status.connected) {
            updateRegistrationUI(status.registered, status.extension);
            state.isMuted = status.muted;
            updateMuteUI();
        }
    } catch (err) {
        console.log('Initial status fetch failed (expected if stack not ready)');
    }

    // Try to initialize terminal
    initTerminal();

    // Load call log from disk
    try {
        const savedLog = await window.pulse.loadCallLog();
        if (savedLog && savedLog.length > 0) {
            state.callLog = savedLog;
            renderCallLog();
            console.log(`[CallLog] Loaded ${savedLog.length} entries from disk`);
        }
    } catch (err) {
        console.warn('[CallLog] Failed to load from disk:', err);
    }

    // Load contacts from disk
    await loadContacts();

    // Load extension profiles
    await loadProfiles();

    // Listen for console link events
    window.pulse.onConsoleLink(handleConsoleLink);

    // Profile dropdown change
    document.getElementById('profile-dropdown').addEventListener('change', (e) => {
        if (e.target.value) switchProfile(e.target.value);
    });

    // Listen for profile refresh from console
    window.pulse.onProfilesRefresh(async () => {
        await loadProfiles();
        console.log('[Profiles] Refreshed from console');
    });

    console.log('Pulse Client initialized');
}

// Run on DOM ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

// ============================================================================
// EXTENSION PROFILES
// ============================================================================

async function loadProfiles() {
    const profiles = await window.pulse.loadProfiles();
    const activeId = await window.pulse.getActiveProfileId();
    state.profiles = profiles;
    state.activeProfileId = activeId;
    renderProfileDropdown();
}

function renderProfileDropdown() {
    const dropdown = document.getElementById('profile-dropdown');
    dropdown.innerHTML = `<option value="">No Extension Selected</option>` +
        state.profiles.map(p =>
            `<option value="${p.id}" ${p.id === state.activeProfileId ? 'selected' : ''}>${p.name} (${p.extension})</option>`
        ).join('');
}

async function switchProfile(profileId) {
    const profile = state.profiles.find(p => p.id === profileId);
    if (!profile) return;

    await window.pulse.setActiveProfile(profileId);
    state.activeProfileId = profileId;

    await window.pulse.configure({
        domain: profile.domain,
        extension: profile.extension,
        password: profile.password
    });
    await window.pulse.register();

    renderProfileDropdown();
}

async function handleConsoleLink(profileData) {
    let existing = state.profiles.find(p =>
        p.domain === profileData.domain && p.extension === profileData.extension
    );

    if (existing) {
        await switchProfile(existing.id);
    } else {
        const newProfile = {
            id: Date.now().toString(),
            name: `Console ${profileData.extension}`,
            domain: profileData.domain,
            extension: profileData.extension,
            password: '',
            createdAt: Date.now()
        };
        await window.pulse.saveProfile(newProfile);
        await loadProfiles();
        await switchProfile(newProfile.id);
    }
}
