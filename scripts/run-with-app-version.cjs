/* eslint-disable no-console */

const { spawnSync } = require('child_process');
const { resolveAppVersionInfo } = require('./app-version.cjs');

function quoteArg(arg) {
    if (/^[A-Za-z0-9_./:=,-]+$/.test(arg)) {
        return arg;
    }
    if (process.platform === 'win32') {
        return `"${arg.replace(/"/g, '""')}"`;
    }
    return `'${arg.replace(/'/g, '\'\\\'\'')}'`;
}

function parseArgs(argv) {
    let desktop = false;
    let shellCommand = '';
    const commandArgs = [];

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--') {
            commandArgs.push(...argv.slice(i + 1));
            break;
        }
        if (arg === '--desktop') {
            desktop = true;
            continue;
        }
        if (arg === '--cmd') {
            shellCommand = argv[i + 1] || '';
            i += 1;
            continue;
        }
        commandArgs.push(arg);
    }

    return { desktop, shellCommand, commandArgs };
}

function main() {
    const { desktop, shellCommand, commandArgs } = parseArgs(process.argv.slice(2));
    if (!shellCommand && commandArgs.length === 0) {
        console.error('Usage: node ./scripts/run-with-app-version.cjs [--desktop] (--cmd "<command>" | -- <command> [args...])');
        process.exit(1);
    }

    const versionInfo = resolveAppVersionInfo();
    const env = {
        ...process.env,
        APP_VERSION: versionInfo.version,
    };
    if (desktop) {
        env.DESKTOP = '1';
    }

    console.log(`[app-version] branch=${versionInfo.branch || 'unknown'} version=${versionInfo.version}`);

    let commandLine;
    if (shellCommand) {
        const trailingArgs = commandArgs.map(quoteArg).join(' ');
        commandLine = trailingArgs ? `${shellCommand} ${trailingArgs}` : shellCommand;
    } else {
        commandLine = commandArgs.map(quoteArg).join(' ');
    }

    const result = spawnSync(commandLine, {
        stdio: 'inherit',
        env,
        shell: true,
    });

    if (result.error) {
        console.error(result.error);
        process.exit(1);
    }

    process.exit(typeof result.status === 'number' ? result.status : 1);
}

main();
