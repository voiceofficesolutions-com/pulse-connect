/**
 * Webpack Configuration for Pulse Client
 * 
 * Handles Electron's multi-target builds and native module externalization.
 */

const path = require('path');

// Native modules that must NOT be bundled
const nativeExternals = [
    'pulse-core',
    'naudiodon',
    '@discordjs/opus',
    'ssh2'
];

// Common settings
const commonConfig = {
    mode: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    devtool: 'source-map',
    resolve: {
        extensions: ['.js', '.json']
    },
    module: {
        rules: [
            {
                test: /\.node$/,
                use: 'node-loader'
            }
        ]
    }
};

// Main Process Configuration
const mainConfig = {
    ...commonConfig,
    target: 'electron-main',
    entry: {
        main: './src/main.js'
    },
    output: {
        path: path.resolve(__dirname, 'dist'),
        filename: '[name].js'
    },
    externals: [
        // Externalize all native modules
        ...nativeExternals.reduce((acc, mod) => {
            acc[mod] = `commonjs ${mod}`;
            return acc;
        }, {}),
        // Externalize electron
        { electron: 'commonjs electron' }
    ],
    node: {
        __dirname: false,
        __filename: false
    }
};

// Preload Script Configuration
const preloadConfig = {
    ...commonConfig,
    target: 'electron-preload',
    entry: {
        preload: './src/preload.js'
    },
    output: {
        path: path.resolve(__dirname, 'dist'),
        filename: '[name].js'
    },
    externals: {
        electron: 'commonjs electron'
    }
};

// Renderer Configuration (Optional - for bundling renderer JS)
const rendererConfig = {
    ...commonConfig,
    target: 'web',
    entry: {
        renderer: './src/renderer/renderer.js'
    },
    output: {
        path: path.resolve(__dirname, 'dist/renderer'),
        filename: '[name].js'
    },
    // No externals needed - renderer is pure browser code
    resolve: {
        ...commonConfig.resolve,
        alias: {
            // Ensure xterm is resolved correctly
            'xterm': path.resolve(__dirname, 'node_modules/xterm')
        }
    }
};

// Worker Thread Configuration
const workerConfig = {
    ...commonConfig,
    target: 'node',
    entry: {
        'dialer.worker': './src/workers/dialer.worker.js'
    },
    output: {
        path: path.resolve(__dirname, 'dist/workers'),
        filename: '[name].js'
    },
    externals: [
        ...nativeExternals.reduce((acc, mod) => {
            acc[mod] = `commonjs ${mod}`;
            return acc;
        }, {})
    ],
    node: {
        __dirname: false,
        __filename: false
    }
};

// Export based on environment
module.exports = (env) => {
    if (env && env.target) {
        switch (env.target) {
            case 'main':
                return mainConfig;
            case 'preload':
                return preloadConfig;
            case 'renderer':
                return rendererConfig;
            case 'worker':
                return workerConfig;
        }
    }

    // Default: build all
    return [mainConfig, preloadConfig, workerConfig];
};
