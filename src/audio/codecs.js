/**
 * Audio Codecs - u-law (G.711) and RTP Packet Creation
 * 
 * Pure functions for audio encoding/decoding and RTP packet assembly.
 */

// u-law encoding table constants
const ULAW_BIAS = 0x84;
const ULAW_CLIP = 32635;

// u-law decoding table
const ULAW_TABLE = new Int16Array([
    -32124, -31100, -30076, -29052, -28028, -27004, -25980, -24956,
    -23932, -22908, -21884, -20860, -19836, -18812, -17788, -16764,
    -15996, -15484, -14972, -14460, -13948, -13436, -12924, -12412,
    -11900, -11388, -10876, -10364, -9852, -9340, -8828, -8316,
    -7932, -7676, -7420, -7164, -6908, -6652, -6396, -6140,
    -5884, -5628, -5372, -5116, -4860, -4604, -4348, -4092,
    -3900, -3772, -3644, -3516, -3388, -3260, -3132, -3004,
    -2876, -2748, -2620, -2492, -2364, -2236, -2108, -1980,
    -1884, -1820, -1756, -1692, -1628, -1564, -1500, -1436,
    -1372, -1308, -1244, -1180, -1116, -1052, -988, -924,
    -876, -844, -812, -780, -748, -716, -684, -652,
    -620, -588, -556, -524, -492, -460, -428, -396,
    -372, -356, -340, -324, -308, -292, -276, -260,
    -244, -228, -212, -196, -180, -164, -148, -132,
    -120, -112, -104, -96, -88, -80, -72, -64,
    -56, -48, -40, -32, -24, -16, -8, 0,
    32124, 31100, 30076, 29052, 28028, 27004, 25980, 24956,
    23932, 22908, 21884, 20860, 19836, 18812, 17788, 16764,
    15996, 15484, 14972, 14460, 13948, 13436, 12924, 12412,
    11900, 11388, 10876, 10364, 9852, 9340, 8828, 8316,
    7932, 7676, 7420, 7164, 6908, 6652, 6396, 6140,
    5884, 5628, 5372, 5116, 4860, 4604, 4348, 4092,
    3900, 3772, 3644, 3516, 3388, 3260, 3132, 3004,
    2876, 2748, 2620, 2492, 2364, 2236, 2108, 1980,
    1884, 1820, 1756, 1692, 1628, 1564, 1500, 1436,
    1372, 1308, 1244, 1180, 1116, 1052, 988, 924,
    876, 844, 812, 780, 748, 716, 684, 652,
    620, 588, 556, 524, 492, 460, 428, 396,
    372, 356, 340, 324, 308, 292, 276, 260,
    244, 228, 212, 196, 180, 164, 148, 132,
    120, 112, 104, 96, 88, 80, 72, 64,
    56, 48, 40, 32, 24, 16, 8, 0
]);

/**
 * Convert a single 16-bit linear PCM sample to u-law
 * @param {number} sample - 16-bit signed PCM sample
 * @returns {number} u-law encoded byte
 */
function linearToUlaw(sample) {
    let sign = (sample >> 8) & 0x80;
    if (sign !== 0) sample = -sample;
    if (sample > ULAW_CLIP) sample = ULAW_CLIP;
    sample = sample + ULAW_BIAS;

    let exponent = 7;
    for (let expMask = 0x4000; (sample & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) { }

    let mantissa = (sample >> (exponent + 3)) & 0x0F;
    let ulawByte = ~(sign | (exponent << 4) | mantissa);

    return ulawByte & 0xFF;
}

/**
 * Convert a single u-law byte to 16-bit linear PCM
 * @param {number} ulawByte - u-law encoded byte
 * @returns {number} 16-bit signed PCM sample
 */
function ulawToLinear(ulawByte) {
    return ULAW_TABLE[ulawByte];
}

/**
 * Convert 16-bit PCM buffer to u-law (G.711)
 * @param {Buffer} pcmBuffer - Buffer of 16-bit LE PCM samples
 * @returns {Buffer} u-law encoded buffer (half the size)
 */
function pcmToUlaw(pcmBuffer) {
    const samples = pcmBuffer.length / 2;
    const ulawBuffer = Buffer.alloc(samples);

    for (let i = 0; i < samples; i++) {
        const pcm = pcmBuffer.readInt16LE(i * 2);
        ulawBuffer[i] = linearToUlaw(pcm);
    }

    return ulawBuffer;
}

/**
 * Convert u-law buffer to 16-bit PCM
 * @param {Buffer} ulawBuffer - u-law encoded buffer
 * @returns {Buffer} 16-bit LE PCM buffer (double the size)
 */
function ulawToPcm(ulawBuffer) {
    const pcmBuffer = Buffer.alloc(ulawBuffer.length * 2);

    for (let i = 0; i < ulawBuffer.length; i++) {
        const pcm = ulawToLinear(ulawBuffer[i]);
        pcmBuffer.writeInt16LE(pcm, i * 2);
    }

    return pcmBuffer;
}

/**
 * Create an RTP packet from audio payload
 * @param {Buffer} payload - Audio payload (u-law encoded)
 * @param {Object} rtpState - RTP state object (mutated: sequence and timestamp incremented)
 * @param {number} rtpState.sequence - Current sequence number
 * @param {number} rtpState.timestamp - Current timestamp
 * @param {number} rtpState.ssrc - Synchronization source identifier
 * @returns {Buffer} Complete RTP packet (12-byte header + payload)
 */
function createRtpPacket(payload, rtpState) {
    // RTP Header: 12 bytes
    const header = Buffer.alloc(12);

    // V=2, P=0, X=0, CC=0
    header[0] = 0x80;
    // M=0, PT=0 (PCMU)
    header[1] = 0x00;
    // Sequence number (big-endian)
    header.writeUInt16BE(rtpState.sequence & 0xFFFF, 2);
    rtpState.sequence++;
    // Timestamp (big-endian)
    header.writeUInt32BE(rtpState.timestamp >>> 0, 4);
    rtpState.timestamp += 160; // 20ms at 8kHz
    // SSRC (big-endian)
    header.writeUInt32BE(rtpState.ssrc >>> 0, 8);

    return Buffer.concat([header, payload]);
}

module.exports = {
    pcmToUlaw,
    ulawToPcm,
    linearToUlaw,
    ulawToLinear,
    createRtpPacket
};
