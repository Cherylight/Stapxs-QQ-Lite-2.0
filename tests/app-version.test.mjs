import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import {
    APP_BASE_VERSION,
    APP_VERSION,
    formatDisplayVersion,
    normalizeTagVersion,
    resolveRuntimeVersion,
} from '../src/renderer/src/function/utils/appVersion.ts'

const require = createRequire(import.meta.url)
const {
    formatLocalBuildVersion,
    detectGitBranch,
    formatReleaseTag,
    resolveAppVersionInfo,
    resolveAppVersion,
} = require('../scripts/app-version.cjs')
const { renameBuildArtifacts } = require('../scripts/rename-build-artifacts.cjs')

test('formatLocalBuildVersion formats <baseVersion>-yyyyMMdd-HHmmss accurately across timezones including midnight', () => {
    const sampleDate = new Date('2026-12-07T05:30:09.000Z')
    assert.equal(formatLocalBuildVersion('3.5.2', sampleDate, 'Asia/Shanghai', {}), '3.5.2-20261207-133009')
    assert.equal(formatLocalBuildVersion('v3.6.0', sampleDate, 'UTC', {}), '3.6.0-20261207-053009')

    // Midnight in Asia/Shanghai (16:00:00Z) must render 000000, never 240000.
    const midnightShanghai = new Date('2026-12-07T16:00:05.000Z')
    assert.equal(formatLocalBuildVersion('3.5.2', midnightShanghai, 'Asia/Shanghai', {}), '3.5.2-20261208-000005')

    // GitHub Actions without explicit TZ defaults to Asia/Shanghai.
    assert.equal(
        formatLocalBuildVersion('3.5.2', sampleDate, undefined, { GITHUB_ACTIONS: 'true' }),
        '3.5.2-20261207-133009',
    )
})

test('resolveAppVersion generates <baseVersion>-yyyyMMdd-HHmmss on local branch and preserves semver on other branches', () => {
    const fixedDate = new Date('2026-12-07T05:30:09.000Z')

    const localInfo = resolveAppVersionInfo({
        env: { TZ: 'Asia/Shanghai' },
        now: fixedDate,
        execGit: () => 'local',
        baseVersion: '3.5.2',
    })
    assert.equal(localInfo.isLocal, true)
    assert.equal(localInfo.branch, 'local')
    assert.equal(localInfo.version, '3.5.2-20261207-133009')
    assert.equal(localInfo.tagName, 'v3.5.2-20261207-133009')
    assert.equal(localInfo.baseVersion, '3.5.2')

    const nextInfo = resolveAppVersionInfo({
        env: { TZ: 'Asia/Shanghai' },
        now: fixedDate,
        execGit: () => 'next',
        baseVersion: '3.5.2',
    })
    assert.equal(nextInfo.isLocal, false)
    assert.equal(nextInfo.branch, 'next')
    assert.equal(nextInfo.version, '3.5.2')
    assert.equal(nextInfo.tagName, 'v3.5.2')

    const devInfo = resolveAppVersionInfo({
        env: { TZ: 'Asia/Shanghai' },
        now: fixedDate,
        execGit: () => 'dev',
        baseVersion: '3.5.2',
    })
    assert.equal(devInfo.version, '3.5.2')
    assert.equal(devInfo.tagName, 'v3.5.2')
})

test('detectGitBranch falls back cleanly for detached HEAD in CI and supports BUILD_BRANCH override', () => {
    assert.equal(
        detectGitBranch({
            env: { BUILD_BRANCH: 'local' },
            execGit: () => 'next',
        }),
        'local',
    )
    assert.equal(
        detectGitBranch({
            env: { GITHUB_REF_NAME: 'local' },
            execGit: () => 'HEAD',
        }),
        'local',
    )
    assert.equal(
        detectGitBranch({
            env: { GITHUB_REF: 'refs/heads/local' },
            execGit: () => {
                throw new Error('git unavailable')
            },
        }),
        'local',
    )
    assert.equal(
        detectGitBranch({
            env: { GITHUB_HEAD_REF: 'local' },
            execGit: () => 'HEAD',
        }),
        'local',
    )
})

test('explicit APP_VERSION locks a single timestamp across multi-step builds', () => {
    const locked = resolveAppVersion({
        env: { APP_VERSION: '3.5.2-20261207-133009', BUILD_BRANCH: 'local' },
        now: new Date('2026-12-07T06:00:00.000Z'),
        baseVersion: '3.5.2',
    })
    assert.equal(locked, '3.5.2-20261207-133009')
    assert.equal(formatReleaseTag(locked), 'v3.5.2-20261207-133009')
    assert.equal(formatReleaseTag('3.5.2'), 'v3.5.2')
})

test('renderer appVersion helpers format semver and local build versions safely', () => {
    assert.match(APP_BASE_VERSION, /^\d+\.\d+\.\d+/)
    assert.equal(APP_VERSION, APP_BASE_VERSION)
    assert.equal(resolveRuntimeVersion('3.5.2-20261207-133009', '3.5.2'), '3.5.2-20261207-133009')
    assert.equal(resolveRuntimeVersion('   ', '3.5.2'), '3.5.2')
    assert.equal(resolveRuntimeVersion(undefined, '3.5.2'), '3.5.2')

    assert.equal(formatDisplayVersion('3.5.2'), 'v3.5.2')
    assert.equal(formatDisplayVersion('3.5.2-20261207-133009'), 'v3.5.2-20261207-133009')

    assert.equal(normalizeTagVersion('v3.5.2'), '3.5.2')
    assert.equal(normalizeTagVersion('v3.5.2-20261207-133009'), '3.5.2-20261207-133009')
})

test('renameBuildArtifacts replaces base semver with local version idempotently without touching non-local builds', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ssqq-artifact-test-'))
    try {
        const files = [
            'Stapxs QQ Lite_3.5.2_x64-setup.exe',
            'stapxs-qq-lite_3.5.2_amd64.deb',
            'stapxs-qq-lite_3.5.2_amd64.AppImage',
        ]
        for (const file of files) {
            fs.writeFileSync(path.join(tempDir, file), 'stub')
        }

        // Same version -> no-op
        assert.deepEqual(
            renameBuildArtifacts(tempDir, { baseVersion: '3.5.2', targetVersion: '3.5.2' }),
            [],
        )

        // Local version -> renames all matching artifacts
        const renamed = renameBuildArtifacts(tempDir, {
            baseVersion: '3.5.2',
            targetVersion: '3.5.2-20261207-133009',
        })
        assert.equal(renamed.length, 3)
        const resultNames = fs.readdirSync(tempDir).sort()
        assert.deepEqual(resultNames, [
            'Stapxs QQ Lite_3.5.2-20261207-133009_x64-setup.exe',
            'stapxs-qq-lite_3.5.2-20261207-133009_amd64.AppImage',
            'stapxs-qq-lite_3.5.2-20261207-133009_amd64.deb',
        ])

        // Second pass must be idempotent
        assert.deepEqual(
            renameBuildArtifacts(tempDir, {
                baseVersion: '3.5.2',
                targetVersion: '3.5.2-20261207-133009',
            }),
            [],
        )
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true })
    }
})

test('CLI scripts output expected version format and propagate APP_VERSION in run-with-app-version', () => {
    const escapedBase = APP_BASE_VERSION.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const versionPattern = new RegExp(`^${escapedBase}-\\d{8}-\\d{6}$`)
    const runnerPattern = new RegExp(`^1\\|${escapedBase}-\\d{8}-\\d{6}$`)

    const cliVersion = execFileSync(process.execPath, ['./scripts/app-version.cjs'], {
        env: { ...process.env, APP_VERSION: '', VITE_APP_VERSION: '', BUILD_BRANCH: 'local', TZ: 'Asia/Shanghai' },
        encoding: 'utf8',
    }).trim()
    assert.match(cliVersion, versionPattern)

    const cliTag = execFileSync(process.execPath, ['./scripts/app-version.cjs', '--tag'], {
        env: { ...process.env, APP_VERSION: cliVersion, BUILD_BRANCH: 'local' },
        encoding: 'utf8',
    }).trim()
    assert.equal(cliTag, `v${cliVersion}`)

    const runnerOutput = execFileSync(
        process.execPath,
        [
            './scripts/run-with-app-version.cjs',
            '--desktop',
            '--',
            process.execPath,
            '-e',
            'console.log(process.env.DESKTOP + "|" + process.env.APP_VERSION)',
        ],
        {
            env: { ...process.env, APP_VERSION: '', VITE_APP_VERSION: '', BUILD_BRANCH: 'local', TZ: 'Asia/Shanghai' },
            encoding: 'utf8',
        },
    )
    const lines = runnerOutput.trim().split(/\r?\n/)
    assert.match(lines[lines.length - 1], runnerPattern)
})
