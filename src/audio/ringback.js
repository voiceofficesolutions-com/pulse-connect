/**
 * Ringback Tone Generator
 * 
 * Generates standard US ringback tone (440+480 Hz, 2s on, 4s off)
 * while waiting for call to be answered.
 */

const portAudio = require('naudiodon');

// Module state
let ringbackSpeaker = null;
let ringbackInterval = null;
let ringbackActive = false;

/**
 * Start playing ringback tone
 * @returns {Function} Cleanup function (same as stopRingback)
 */
function startRingback() {
    if (ringbackActive) return () => { };

    try {
        // Create speaker for ringback
        ringbackSpeaker = portAudio.AudioIO({
            outOptions: {
                channelCount: 1,
                sampleFormat: portAudio.SampleFormat16Bit,
                sampleRate: 8000,
                deviceId: -1,
                closeOnError: false
            }
        });
        ringbackSpeaker.start();
        ringbackActive = true;

        console.log('[Audio] Ringback started');

        // Generate ringback tone buffer (440+480 Hz mixed)
        const sampleRate = 8000;
        const toneOnMs = 2000;  // 2 seconds on
        const toneOffMs = 4000; // 4 seconds off

        // Pre-generate 2 seconds of tone
        const toneSamples = Math.floor(sampleRate * toneOnMs / 1000);
        const toneBuffer = Buffer.alloc(toneSamples * 2); // 16-bit samples

        for (let i = 0; i < toneSamples; i++) {
            const t = i / sampleRate;
            // Mix 440Hz and 480Hz (standard US ringback)
            const sample = Math.floor(
                (Math.sin(2 * Math.PI * 440 * t) + Math.sin(2 * Math.PI * 480 * t)) * 8000
            );
            toneBuffer.writeInt16LE(sample, i * 2);
        }

        // Generate silence buffer for off period
        const silenceSamples = Math.floor(sampleRate * toneOffMs / 1000);
        const silenceBuffer = Buffer.alloc(silenceSamples * 2, 0);

        // Play the cycle
        let inTonePhase = true;
        let offset = 0;
        const chunkSize = 320; // 20ms at 8kHz

        ringbackInterval = setInterval(() => {
            if (!ringbackActive || !ringbackSpeaker) return;

            const currentBuffer = inTonePhase ? toneBuffer : silenceBuffer;
            const chunk = currentBuffer.subarray(offset, offset + chunkSize);

            if (chunk.length > 0) {
                try {
                    ringbackSpeaker.write(chunk);
                } catch (e) {
                    // Speaker may be closed
                }
            }

            offset += chunkSize;
            if (offset >= currentBuffer.length) {
                offset = 0;
                inTonePhase = !inTonePhase;
            }
        }, 20);

    } catch (err) {
        console.error('[Audio] Failed to start ringback:', err.message);
    }

    return stopRingback;
}

/**
 * Stop playing ringback tone
 */
function stopRingback() {
    if (!ringbackActive) return;

    console.log('[Audio] Ringback stopped');
    ringbackActive = false;

    if (ringbackInterval) {
        clearInterval(ringbackInterval);
        ringbackInterval = null;
    }

    if (ringbackSpeaker) {
        try {
            ringbackSpeaker.quit();
        } catch (e) {
            // Ignore
        }
        ringbackSpeaker = null;
    }
}

module.exports = {
    startRingback,
    stopRingback
};
