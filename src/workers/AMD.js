/**
 * Answering Machine Detection (AMD) - Heuristic Classifier
 * 
 * Uses RMS-based voice activity detection and timing heuristics
 * to classify call answers as Human or Machine.
 */

const { EventEmitter } = require('events');

// Classification results
const AMD_RESULT = {
    HUMAN: 'HUMAN',
    MACHINE: 'MACHINE',
    NOTSURE: 'NOTSURE',
    HANGUP: 'HANGUP'
};

// Configuration defaults
const DEFAULT_CONFIG = {
    // Silence/voice thresholds
    silenceThreshold: 256,        // RMS below this = silence
    voiceThreshold: 512,          // RMS above this = voice

    // Timing thresholds (ms)
    initialSilenceMax: 2500,      // Max silence before giving up
    greetingDurationMin: 300,     // Minimum voice for valid greeting
    greetingDurationMax: 1500,    // Human greetings are typically short
    machineGreetingMin: 2500,     // Machine greetings are long

    // Analysis window
    sampleRate: 8000,             // 8kHz PCM
    frameDuration: 20,            // 20ms frames
    maxAnalysisDuration: 5000     // Give up after 5 seconds
};

class AMD extends EventEmitter {
    constructor(config = {}) {
        super();
        this.config = { ...DEFAULT_CONFIG, ...config };
        this.reset();
    }

    reset() {
        this.state = 'INITIAL_SILENCE';
        this.startTime = null;
        this.voiceStart = null;
        this.voiceEnd = null;
        this.totalVoiceDuration = 0;
        this.silenceDuration = 0;
        this.frameCount = 0;
        this.result = null;
        this.rmsHistory = [];
    }

    /**
     * Calculate RMS (Root Mean Square) of PCM audio buffer
     * @param {Buffer} buffer - 16-bit PCM audio
     * @returns {number} RMS value
     */
    calculateRMS(buffer) {
        let sum = 0;
        const samples = buffer.length / 2; // 16-bit = 2 bytes per sample

        for (let i = 0; i < buffer.length; i += 2) {
            const sample = buffer.readInt16LE(i);
            sum += sample * sample;
        }

        return Math.sqrt(sum / samples);
    }

    /**
     * Process an audio frame for AMD analysis
     * @param {Buffer} audioFrame - 20ms of 16-bit PCM @ 8kHz (320 bytes)
     * @returns {object|null} Result object if detection complete, null otherwise
     */
    processFrame(audioFrame) {
        if (this.result) return this.result;

        if (!this.startTime) {
            this.startTime = Date.now();
        }

        this.frameCount++;
        const elapsed = Date.now() - this.startTime;
        const rms = this.calculateRMS(audioFrame);
        this.rmsHistory.push(rms);

        const isVoice = rms > this.config.voiceThreshold;
        const isSilence = rms < this.config.silenceThreshold;

        // State machine
        switch (this.state) {
            case 'INITIAL_SILENCE':
                if (isVoice) {
                    this.state = 'GREETING';
                    this.voiceStart = elapsed;
                    this.silenceDuration = 0;
                } else if (elapsed > this.config.initialSilenceMax) {
                    return this._finalize(AMD_RESULT.HANGUP, 'No voice detected');
                }
                break;

            case 'GREETING':
                if (isVoice) {
                    this.silenceDuration = 0;
                } else if (isSilence) {
                    this.silenceDuration += this.config.frameDuration;

                    // End of greeting detected (300ms silence)
                    if (this.silenceDuration > 300) {
                        this.voiceEnd = elapsed - this.silenceDuration;
                        this.totalVoiceDuration = this.voiceEnd - this.voiceStart;
                        return this._classifyGreeting();
                    }
                }
                break;
        }

        // Timeout check
        if (elapsed > this.config.maxAnalysisDuration) {
            if (this.voiceStart) {
                this.voiceEnd = elapsed;
                this.totalVoiceDuration = this.voiceEnd - this.voiceStart;
                return this._classifyGreeting();
            }
            return this._finalize(AMD_RESULT.NOTSURE, 'Analysis timeout');
        }

        return null;
    }

    _classifyGreeting() {
        const duration = this.totalVoiceDuration;

        // Short greeting = likely human
        if (duration < this.config.greetingDurationMax) {
            return this._finalize(AMD_RESULT.HUMAN, `Short greeting (${duration}ms)`);
        }

        // Long greeting = likely machine
        if (duration >= this.config.machineGreetingMin) {
            return this._finalize(AMD_RESULT.MACHINE, `Long greeting (${duration}ms)`);
        }

        // In between - use RMS variance heuristic
        // Machines tend to have more consistent volume
        const avgRms = this.rmsHistory.reduce((a, b) => a + b, 0) / this.rmsHistory.length;
        const variance = this.rmsHistory.reduce((sum, rms) => sum + Math.pow(rms - avgRms, 2), 0) / this.rmsHistory.length;
        const stdDev = Math.sqrt(variance);
        const coefficientOfVariation = stdDev / avgRms;

        // Low variation = machine (recorded message)
        if (coefficientOfVariation < 0.3) {
            return this._finalize(AMD_RESULT.MACHINE, `Low voice variance (CV=${coefficientOfVariation.toFixed(2)})`);
        }

        // Higher variation = human
        return this._finalize(AMD_RESULT.HUMAN, `High voice variance (CV=${coefficientOfVariation.toFixed(2)})`);
    }

    _finalize(result, reason) {
        this.result = {
            result,
            reason,
            duration: Date.now() - this.startTime,
            greetingDuration: this.totalVoiceDuration,
            frames: this.frameCount
        };
        this.emit('result', this.result);
        return this.result;
    }

    /**
     * Convenience method to analyze a complete audio buffer
     * @param {Buffer} audioBuffer - Complete audio to analyze
     * @returns {object} AMD result
     */
    analyze(audioBuffer) {
        this.reset();
        const frameSize = (this.config.sampleRate * this.config.frameDuration / 1000) * 2; // 16-bit

        for (let offset = 0; offset < audioBuffer.length; offset += frameSize) {
            const frame = audioBuffer.slice(offset, offset + frameSize);
            if (frame.length < frameSize) break;

            const result = this.processFrame(frame);
            if (result) return result;
        }

        return this._finalize(AMD_RESULT.NOTSURE, 'Incomplete audio');
    }
}

module.exports = { AMD, AMD_RESULT };
