/**
 * Auto-Dialer Worker Thread
 * 
 * Runs in a separate thread with its own pulse-core stack instance.
 * Processes batches of numbers with AMD detection.
 */

const { parentPort, workerData } = require('worker_threads');
const { createSipClient } = require('pulse-core');
const { AMD, AMD_RESULT } = require('./AMD');
const fs = require('fs');
const path = require('path');

// Worker state
let stack = null;
let isRunning = false;
let currentCall = null;
let amdDetector = null;

// Configuration from parent
const config = workerData || {};
const CONCURRENCY = config.concurrency || 1;

// Audio message paths (configurable)
const AUDIO_MESSAGES = {
    human: config.humanMessagePath || path.join(__dirname, '../assets/human_intro.wav'),
    machine: config.machineMessagePath || path.join(__dirname, '../assets/voicemail.wav')
};

/**
 * Initialize the worker's own SIP stack (port 0 for auto-assignment)
 */
async function initialize() {
    try {
        // createSipClient factory handles connection automatically
        stack = await createSipClient({
            domain: config.domain,
            server: config.server,
            extension: config.extension,
            password: config.password,
            logger: createWorkerLogger()
        });

        // No need to call stack.connect() - factory handles it

        if (config.extension && config.password) {
            await stack.register();
        }

        parentPort.postMessage({ type: 'READY', workerId: config.workerId });
    } catch (err) {
        parentPort.postMessage({ type: 'ERROR', error: err.message });
    }
}

/**
 * Process a batch of numbers
 */
async function processBatch(numbers) {
    isRunning = true;
    const results = [];

    for (const number of numbers) {
        if (!isRunning) break;

        parentPort.postMessage({
            type: 'DIALING',
            number,
            remaining: numbers.length - results.length
        });

        try {
            const result = await dialWithAMD(number);
            results.push(result);

            parentPort.postMessage({
                type: 'CALL_COMPLETE',
                number,
                result
            });
        } catch (err) {
            results.push({ number, error: err.message, result: 'ERROR' });
            parentPort.postMessage({
                type: 'CALL_ERROR',
                number,
                error: err.message
            });
        }

        // Brief pause between calls
        await sleep(500);
    }

    parentPort.postMessage({ type: 'BATCH_COMPLETE', results });
    isRunning = false;
}

/**
 * Dial a number and perform AMD detection
 */
async function dialWithAMD(number) {
    return new Promise((resolve, reject) => {
        amdDetector = new AMD();
        let callStartTime = Date.now();
        let amdResult = null;
        let answered = false;

        // Make the call
        stack.call(number, {
            carrierId: config.carrierId,
            callTimeoutMs: 30000,
            onCallEstablished: (dialog) => {
                answered = true;
                currentCall = dialog;
                parentPort.postMessage({
                    type: 'CALL_ANSWERED',
                    number,
                    duration: Date.now() - callStartTime
                });
            }
        }).then((callResult) => {
            currentCall = callResult;

            // Listen for call termination (pulse-core uses 'call-terminated')
            const terminationHandler = (data) => {
                if (data.callId === callResult.callId) {
                    stack.off('call-terminated', terminationHandler);
                    resolve({
                        number,
                        answered,
                        amd: amdResult || { result: 'NOTSURE', reason: 'Call ended before detection' },
                        duration: Date.now() - callStartTime
                    });
                }
            };
            stack.on('call-terminated', terminationHandler);

            // Auto-hangup after timeout
            setTimeout(() => {
                if (currentCall && typeof currentCall.hangup === 'function') {
                    currentCall.hangup().catch(() => { });
                }
            }, 45000); // Max 45 seconds per call

        }).catch(reject);
    });
}

/**
 * Handle AMD result - play appropriate message
 */
async function handleAMDResult(detection, call) {
    if (!call) return;

    parentPort.postMessage({
        type: 'AMD_RESULT',
        number: call.destination || call.callId,
        result: detection
    });

    try {
        if (detection.result === AMD_RESULT.HUMAN) {
            // Human detected - notify parent for potential transfer
            parentPort.postMessage({ type: 'HUMAN_DETECTED', callId: call.callId });

            // Note: Audio playback would require pulse-core to expose playAudio API
            // For now, we just notify and let the call proceed

        } else if (detection.result === AMD_RESULT.MACHINE) {
            // Machine detected - hang up after brief delay
            // Note: Audio playback would require pulse-core to expose playAudio API
            parentPort.postMessage({ type: 'MACHINE_DETECTED', callId: call.callId });

            setTimeout(() => {
                if (call && typeof call.hangup === 'function') {
                    call.hangup().catch(() => { });
                }
            }, 5000); // Brief delay then hangup
        }
    } catch (err) {
        parentPort.postMessage({
            type: 'AMD_ERROR',
            error: err.message
        });
    }
}

/**
 * Stop processing
 */
function stop() {
    isRunning = false;
    if (currentCall && typeof currentCall.hangup === 'function') {
        currentCall.hangup().catch(() => { });
    }
    parentPort.postMessage({ type: 'STOPPED' });
}

/**
 * Create a logger that forwards to parent
 */
function createWorkerLogger() {
    return {
        info: (msg, ...args) => parentPort.postMessage({ type: 'LOG', level: 'info', message: msg, args }),
        warn: (msg, ...args) => parentPort.postMessage({ type: 'LOG', level: 'warn', message: msg, args }),
        error: (msg, ...args) => parentPort.postMessage({ type: 'LOG', level: 'error', message: msg, args }),
        debug: (msg, ...args) => { } // Suppress debug in worker
    };
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// Message handler from parent
parentPort.on('message', async (message) => {
    switch (message.type) {
        case 'DIAL_BATCH':
            await processBatch(message.numbers);
            break;
        case 'STOP':
            stop();
            break;
        case 'SHUTDOWN':
            isRunning = false;
            if (stack) {
                await stack.destroy();
            }
            process.exit(0);
            break;
    }
});

// Initialize on startup
initialize().catch(err => {
    parentPort.postMessage({ type: 'INIT_ERROR', error: err.message });
    process.exit(1);
});
