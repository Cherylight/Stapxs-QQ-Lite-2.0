/* eslint-disable no-console */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const LOCAL_BRANCH_NAME = 'local';
const DEFAULT_CI_TIMEZONE = 'Asia/Shanghai';

function normalizeBaseVersion(baseVersion) {
    return String(baseVersion || '').trim().replace(/^v(?=\d)/i, '');
}

function pad2(value) {
    return String(value).padStart(2, '0');
}

function readPackageVersion(cwd = rootDir) {
    const packagePath = path.join(cwd, 'package.json');
    const packageInfo = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
    return String(packageInfo.version || '').trim();
}

function formatDateParts(date, timeZone) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
        throw new TypeError('Invalid build date');
    }

    if (timeZone) {
        const formatter = new Intl.DateTimeFormat('en-US', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hourCycle: 'h23',
        });
        const parts = {};
        for (const part of formatter.formatToParts(date)) {
            if (part.type !== 'literal') {
                parts[part.type] = part.value;
            }
        }
        const hour = parts.hour === '24' ? '00' : parts.hour;
        return {
            year: parts.year,
            month: parts.month,
            day: parts.day,
            hour,
            minute: parts.minute,
            second: parts.second,
        };
    }

    return {
        year: String(date.getFullYear()).padStart(4, '0'),
        month: pad2(date.getMonth() + 1),
        day: pad2(date.getDate()),
        hour: pad2(date.getHours()),
        minute: pad2(date.getMinutes()),
        second: pad2(date.getSeconds()),
    };
}

function resolveTimeZone(explicitTimeZone, env = process.env) {
    const candidate = explicitTimeZone || env.BUILD_TIMEZONE || env.TZ;
    if (candidate && String(candidate).trim()) {
        return String(candidate).trim();
    }
    if (env.GITHUB_ACTIONS === 'true') {
        return DEFAULT_CI_TIMEZONE;
    }
    return undefined;
}

function formatLocalBuildVersion(
    baseVersion = readPackageVersion(),
    date = new Date(),
    timeZone,
    env = process.env,
) {
    const normalizedBase = normalizeBaseVersion(baseVersion);
    if (!normalizedBase) {
        throw new TypeError('Invalid base version');
    }
    const effectiveTimeZone = resolveTimeZone(timeZone, env);
    const parts = formatDateParts(date, effectiveTimeZone);
    return `${normalizedBase}-${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}${parts.second}`;
}

function defaultExecGit(args, cwd) {
    return execFileSync('git', args, {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
}

function detectGitBranch(options = {}) {
    const {
        cwd = rootDir,
        env = process.env,
        execGit = defaultExecGit,
    } = options;

    if (env.BUILD_BRANCH && String(env.BUILD_BRANCH).trim()) {
        return String(env.BUILD_BRANCH).trim();
    }

    try {
        const gitBranch = execGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
        if (gitBranch && gitBranch !== 'HEAD') {
            return gitBranch;
        }
    } catch {
        // Ignore git lookup errors (e.g. non-git archive build) and fall back to CI env vars.
    }

    if (env.GITHUB_REF_NAME && String(env.GITHUB_REF_NAME).trim()) {
        return String(env.GITHUB_REF_NAME).trim();
    }

    if (env.GITHUB_HEAD_REF && String(env.GITHUB_HEAD_REF).trim()) {
        return String(env.GITHUB_HEAD_REF).trim();
    }

    if (env.GITHUB_REF && String(env.GITHUB_REF).startsWith('refs/heads/')) {
        return String(env.GITHUB_REF).slice('refs/heads/'.length).trim();
    }

    return '';
}

function isLocalBranch(branch) {
    return branch === LOCAL_BRANCH_NAME;
}

function formatReleaseTag(version) {
    const normalized = String(version || '').trim();
    if (!normalized) {
        return '';
    }
    return /^\d/.test(normalized) ? `v${normalized}` : normalized;
}

function resolveAppVersionInfo(options = {}) {
    const {
        cwd = rootDir,
        env = process.env,
        now = new Date(),
        timeZone,
        execGit = defaultExecGit,
        baseVersion = readPackageVersion(cwd),
    } = options;

    const branch = detectGitBranch({ cwd, env, execGit });
    const explicitVersion = (env.APP_VERSION || env.VITE_APP_VERSION || '').trim();
    const isLocal = isLocalBranch(branch);

    let version;
    if (explicitVersion) {
        version = explicitVersion;
    } else if (isLocal) {
        version = formatLocalBuildVersion(baseVersion, now, timeZone, env);
    } else {
        version = baseVersion;
    }

    return {
        version,
        baseVersion,
        tagName: formatReleaseTag(version),
        branch,
        isLocal,
    };
}

function resolveAppVersion(options = {}) {
    return resolveAppVersionInfo(options).version;
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const info = resolveAppVersionInfo();

    if (args.includes('--json')) {
        console.log(JSON.stringify(info));
    } else if (args.includes('--tag')) {
        console.log(info.tagName);
    } else if (args.includes('--base')) {
        console.log(info.baseVersion);
    } else if (args.includes('--branch')) {
        console.log(info.branch);
    } else {
        console.log(info.version);
    }
}

module.exports = {
    LOCAL_BRANCH_NAME,
    DEFAULT_CI_TIMEZONE,
    normalizeBaseVersion,
    readPackageVersion,
    formatLocalBuildVersion,
    detectGitBranch,
    isLocalBranch,
    formatReleaseTag,
    resolveAppVersionInfo,
    resolveAppVersion,
};
