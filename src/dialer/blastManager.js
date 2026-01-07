/**
 * Blast Manager - Auto-Dialer Worker Management
 * 
 * Manages worker threads for parallel auto-dialing campaigns.
 */

const { Worker } = require('worker_threads');
const path = require('path');
const fs = require('fs');

// Track active dialer workers
const dialerWorkers = new Map();

/**
 * Start a blast campaign
 * @param {Object} options - Blast options
 * @param {string} options.file - Path to CSV file with phone numbers
 * @param {number} options.concurrency - Number of parallel workers
 * @param {Object} config - SIP configuration
 * @param {Object} [corvus] - Optional Corvus console for broadcasting status
 */
async function handleBlastStart({ file, concurrency }, config, corvus) {
    console.log(`[Blast] Starting with ${concurrency} workers`);

    // Read numbers from CSV
    let numbers;
    try {
        const content = fs.readFileSync(file, 'utf8');
        numbers = content.split('\n')
            .map(line => line.trim())
            .filter(line => line && !line.startsWith('#'));
    } catch (err) {
        console.error('[Blast] Failed to read numbers file:', err);
        return;
    }

    // Split numbers across workers
    const batchSize = Math.ceil(numbers.length / concurrency);

    for (let i = 0; i < concurrency; i++) {
        const batch = numbers.slice(i * batchSize, (i + 1) * batchSize);
        if (batch.length === 0) break;

        const worker = new Worker(path.join(__dirname, '../workers/dialer.worker.js'), {
            workerData: {
                workerId: i,
                domain: config.sip.domain,
                server: config.sip.server,
                extension: `worker${i}`,
                password: config.sip.password,
                concurrency: 1
            }
        });

        worker.on('message', (msg) => {
            console.log(`[Worker ${i}]`, msg.type, msg);

            if (msg.type === 'READY') {
                worker.postMessage({ type: 'DIAL_BATCH', numbers: batch });
            }

            // Forward worker events to Corvus
            if (corvus) {
                switch (msg.type) {
                    case 'AMD_RESULT':
                        corvus.broadcast(`\x1b[33mAMD\x1b[0m ${msg.number}: ${msg.result.result} (${msg.result.reason})`);
                        break;
                    case 'HUMAN_DETECTED':
                        corvus.broadcast(`\x1b[32mHUMAN\x1b[0m Live answer on ${msg.callId}`);
                        break;
                    case 'CALL_COMPLETE':
                        corvus.broadcast(`\x1b[90mDone\x1b[0m ${msg.number}: ${msg.result.amd?.result || 'N/A'}`);
                        break;
                }
            }
        });

        worker.on('error', (err) => {
            console.error(`[Worker ${i}] Error:`, err);
        });

        worker.on('exit', (code) => {
            console.log(`[Worker ${i}] Exited with code ${code}`);
            dialerWorkers.delete(i);
        });

        dialerWorkers.set(i, worker);
    }
}

/**
 * Stop all blast workers
 */
function handleBlastStop() {
    console.log('[Blast] Stopping all workers');
    for (const [id, worker] of dialerWorkers) {
        worker.postMessage({ type: 'STOP' });
    }
}

/**
 * Get active worker count
 * @returns {number}
 */
function getActiveWorkerCount() {
    return dialerWorkers.size;
}

/**
 * Get dialer workers map
 * @returns {Map}
 */
function getDialerWorkers() {
    return dialerWorkers;
}

module.exports = {
    handleBlastStart,
    handleBlastStop,
    getActiveWorkerCount,
    getDialerWorkers
};
