/* eslint-disable no-console */

const fs = require('fs');
const path = require('path');
const { readPackageVersion, resolveAppVersion } = require('./app-version.cjs');

function renameBuildArtifacts(targetDir, options = {}) {
    const {
        baseVersion = readPackageVersion(),
        targetVersion = resolveAppVersion(),
    } = options;

    if (!targetDir || !fs.existsSync(targetDir)) {
        return [];
    }

    if (!baseVersion || !targetVersion || baseVersion === targetVersion) {
        return [];
    }

    const renamed = [];
    for (const entry of fs.readdirSync(targetDir, { withFileTypes: true })) {
        if (!entry.isFile()) {
            continue;
        }
        const currentName = entry.name;
        if (!currentName.includes(baseVersion) || currentName.includes(targetVersion)) {
            continue;
        }
        const nextName = currentName.replace(baseVersion, targetVersion);
        if (nextName === currentName) {
            continue;
        }
        const fromPath = path.join(targetDir, currentName);
        const toPath = path.join(targetDir, nextName);
        fs.renameSync(fromPath, toPath);
        renamed.push({ from: currentName, to: nextName });
    }

    return renamed;
}

if (require.main === module) {
    const targetDir = process.argv[2] ? path.resolve(process.cwd(), process.argv[2]) : '';
    if (!targetDir) {
        console.error('Usage: node ./scripts/rename-build-artifacts.cjs <directory>');
        process.exit(1);
    }
    const renamed = renameBuildArtifacts(targetDir);
    for (const item of renamed) {
        console.log(`[artifact-version] ${item.from} -> ${item.to}`);
    }
}

module.exports = {
    renameBuildArtifacts,
};
