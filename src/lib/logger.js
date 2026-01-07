/**
 * Logger Utilities
 * 
 * Simple prefixed console logger for main process modules.
 */

/**
 * Create a prefixed logger
 * @param {string} prefix - Log prefix (e.g., 'Corvus', 'SSH')
 * @returns {Object} Logger with info, warn, error, debug methods
 */
function createMainLogger(prefix) {
    return {
        info: (msg, ...args) => console.log(`[${prefix}]`, msg, ...args),
        warn: (msg, ...args) => console.warn(`[${prefix}]`, msg, ...args),
        error: (msg, ...args) => console.error(`[${prefix}]`, msg, ...args),
        debug: (msg, ...args) => {
            if (process.argv.includes('--dev')) {
                console.debug(`[${prefix}]`, msg, ...args);
            }
        }
    };
}

module.exports = {
    createMainLogger
};
