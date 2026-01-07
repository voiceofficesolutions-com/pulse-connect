/**
 * Audio Manager - Call Audio Pipeline with Resampling
 * 
 * Handles real-time audio for active calls using naudiodon (PortAudio)
 * and RTP packet processing. Uses configurable native rate and resamples to/from 8kHz.
 */

const portAudio = require('naudiodon');
const { pcmToUlaw, ulawToPcm, createRtpPacket } = require('./codecs');

// Track active call audio resources
const activeCallAudio = new Map();

// Mute state (shared across calls)
let isMuted = false;

// Network sample rate for SIP/RTP (always 8kHz for G.711)
const NETWORK_SAMPLE_RATE = 8000;

/**
 * Downsample from native rate to 8kHz (simple decimation with averaging)
 * @param {Buffer} pcmNative - 16-bit LE PCM at native rate
 * @param {number} nativeRate - Native sample rate
 * @returns {Buffer} 16-bit LE PCM at 8kHz
 */
function downsampleTo8k(pcmNative, nativeRate) {
    if (nativeRate === NETWORK_SAMPLE_RATE) return pcmNative; // No resampling needed

    const ratio = nativeRate / NETWORK_SAMPLE_RATE;
    const samplesNative = pcmNative.length / 2;
    const samples8k = Math.floor(samplesNative / ratio);
    const pcm8k = Buffer.alloc(samples8k * 2);

    for (let i = 0; i < samples8k; i++) {
        // Average 'ratio' samples for anti-aliasing
        let sum = 0;
        const count = Math.min(Math.ceil(ratio), samplesNative - Math.floor(i * ratio));
        for (let j = 0; j < count; j++) {
            const idx = Math.floor(i * ratio + j) * 2;
            if (idx + 1 < pcmNative.length) {
                sum += pcmNative.readInt16LE(idx);
            }
        }
        pcm8k.writeInt16LE(Math.round(sum / count), i * 2);
    }

    return pcm8k;
}

/**
 * Upsample from 8kHz to native rate (linear interpolation)
 * @param {Buffer} pcm8k - 16-bit LE PCM at 8kHz
 * @param {number} nativeRate - Native sample rate
 * @returns {Buffer} 16-bit LE PCM at native rate
 */
function upsampleFrom8k(pcm8k, nativeRate) {
    if (nativeRate === NETWORK_SAMPLE_RATE) return pcm8k; // No resampling needed

    const ratio = nativeRate / NETWORK_SAMPLE_RATE;
    const samples8k = pcm8k.length / 2;
    const samplesNative = Math.floor(samples8k * ratio);
    const pcmNative = Buffer.alloc(samplesNative * 2);

    for (let i = 0; i < samples8k; i++) {
        const sample = pcm8k.readInt16LE(i * 2);
        const nextSample = (i + 1 < samples8k) ? pcm8k.readInt16LE((i + 1) * 2) : sample;

        // Linear interpolation between samples
        const outSamples = Math.min(Math.ceil(ratio), samplesNative - Math.floor(i * ratio));
        for (let j = 0; j < outSamples; j++) {
            const t = j / ratio;
            const interpolated = Math.round(sample * (1 - t) + nextSample * t);
            const outIdx = Math.floor(i * ratio + j) * 2;
            if (outIdx + 1 < pcmNative.length) {
                pcmNative.writeInt16LE(interpolated, outIdx);
            }
        }
    }

    return pcmNative;
}

/**
 * Set up real-time audio for an active call
 * @param {dgram.Socket} rtpSocket - The RTP UDP socket
 * @param {string} remoteIp - Remote RTP IP
 * @param {number} remotePort - Remote RTP port
 * @param {Object} rtpState - RTP state (sequence, timestamp, ssrc)
 * @param {Object} [audioConfig] - Audio configuration
 * @param {number} [audioConfig.inputDevice=-1] - Microphone device ID (-1 = default)
 * @param {number} [audioConfig.outputDevice=-1] - Speaker device ID (-1 = default)
 * @param {number} [audioConfig.nativeSampleRate=48000] - Hardware sample rate
 * @returns {Function} Cleanup function
 */
function setupCallAudio(rtpSocket, remoteIp, remotePort, rtpState, audioConfig = {}) {
    const inputDeviceId = audioConfig.inputDevice ?? -1;
    const outputDeviceId = audioConfig.outputDevice ?? -1;
    const nativeSampleRate = audioConfig.nativeSampleRate ?? 48000;

    console.log(`[Audio] Setting up audio to ${remoteIp}:${remotePort}`);
    console.log(`[Audio] Devices: mic=${inputDeviceId}, spk=${outputDeviceId}`);
    console.log(`[Audio] Sample rate: ${nativeSampleRate}Hz native, ${NETWORK_SAMPLE_RATE}Hz network`);

    let micInput = null;
    let speaker = null;
    let isActive = true;

    try {
        // Speaker output for incoming audio at native rate
        speaker = portAudio.AudioIO({
            outOptions: {
                channelCount: 1,
                sampleFormat: portAudio.SampleFormat16Bit,
                sampleRate: nativeSampleRate,
                deviceId: outputDeviceId,
                closeOnError: false
            }
        });
        speaker.start();
        console.log(`[Audio] Speaker initialized at ${nativeSampleRate}Hz`);

        // Microphone input at native rate
        micInput = portAudio.AudioIO({
            inOptions: {
                channelCount: 1,
                sampleFormat: portAudio.SampleFormat16Bit,
                sampleRate: nativeSampleRate,
                deviceId: inputDeviceId,
                closeOnError: false
            }
        });

        // Microphone -> Downsample -> u-law -> RTP
        micInput.on('data', (pcmBufferNative) => {
            if (!isActive || isMuted || rtpSocket.closed) return;

            try {
                // Downsample to 8kHz
                const pcm8k = downsampleTo8k(pcmBufferNative, nativeSampleRate);

                // Convert PCM to u-law
                const ulawBuffer = pcmToUlaw(pcm8k);

                // Create RTP packet
                const rtpPacket = createRtpPacket(ulawBuffer, rtpState);

                // Send via RTP
                rtpSocket.send(rtpPacket, remotePort, remoteIp);
            } catch (err) {
                // Silently ignore send errors during call
            }
        });
        micInput.start();
        console.log(`[Audio] Microphone initialized at ${nativeSampleRate}Hz`);

        // RTP -> u-law -> PCM -> Upsample -> Speaker
        const rtpListener = (msg, rinfo) => {
            if (!isActive) return;

            try {
                // Parse RTP packet (skip 12-byte header)
                if (msg.length > 12) {
                    const ulawPayload = msg.slice(12);

                    // Convert u-law to 8kHz PCM
                    const pcm8k = ulawToPcm(ulawPayload);

                    // Upsample to native rate
                    const pcmNative = upsampleFrom8k(pcm8k, nativeSampleRate);

                    // Play through speaker
                    if (speaker && speaker.writable) {
                        speaker.write(pcmNative);
                    }
                }
            } catch (err) {
                // Silently ignore receive errors
            }
        };

        rtpSocket.on('message', rtpListener);
        console.log('[Audio] RTP listener attached');

        // Return cleanup function
        return () => {
            console.log('[Audio] Cleaning up audio resources');
            isActive = false;

            rtpSocket.removeListener('message', rtpListener);

            if (micInput) {
                try { micInput.quit(); } catch (e) { }
            }
            if (speaker) {
                try { speaker.quit(); } catch (e) { }
            }
        };

    } catch (err) {
        console.error('[Audio] Failed to initialize audio:', err);
        return () => { }; // No-op cleanup
    }
}

/**
 * Initialize audio pipeline (called at startup)
 */
function initializeAudioPipeline() {
    console.log('[Main] Audio pipeline ready (per-call audio via naudiodon with resampling)');
}

/**
 * Toggle mute state
 * @returns {boolean} New mute state
 */
function toggleMute() {
    isMuted = !isMuted;
    console.log(`[Audio] Mute ${isMuted ? 'enabled' : 'disabled'}`);
    return isMuted;
}

/**
 * Get current mute state
 * @returns {boolean} Current mute state
 */
function getMuted() {
    return isMuted;
}

/**
 * Set mute state
 * @param {boolean} muted - New mute state
 */
function setMuted(muted) {
    isMuted = muted;
}

module.exports = {
    activeCallAudio,
    setupCallAudio,
    initializeAudioPipeline,
    toggleMute,
    getMuted,
    setMuted
};
