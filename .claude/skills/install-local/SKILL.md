---
name: install-local
description: Build Biu from this repo and overwrite the locally installed Windows Biu app with the new build, keeping settings and login. Use whenever the user wants to try current code in their installed Biu - e.g. "覆盖本地", "装到本地", "更新本地的 Biu", "打包覆盖安装", "install to local", "update my installed app" - even if they don't say "build" or "install".
---

# Install local

Builds the repo and replaces the files of the Biu installed on this Windows machine. Only the program files are replaced; user data in `%APPDATA%` stays, so settings, local music dirs and login survive.

## Run

```powershell
powershell -ExecutionPolicy Bypass -File .claude/skills/install-local/scripts/install-local.ps1
```

Run it with the PowerShell tool and a long timeout (600000 ms): `pnpm build` packages every Windows target (x64 + arm64, nsis + portable, maximum compression) and takes a few minutes.

Flags:
- `-DryRun` - resolve Node, install dir and artifact, print the plan, change nothing. Use it first if anything about the machine is unclear.
- `-SkipBuild` - reuse the existing `dist\artifacts\win-unpacked` (e.g. build already done, only the copy failed).
- `-NoLaunch` - don't restart Biu afterwards.

## What it does

1. Uses the Node version pinned in `package.json` `engines.node` (pnpm refuses other versions). It prepends the nvm-windows dir for that version to `PATH` for the script's process only, so the user's global `nvm use` stays untouched.
2. `pnpm install --config.confirmModulesPurge=false` - repairs a broken `node_modules` without the TTY prompt that otherwise aborts.
3. `pnpm build`, then checks `app.asar` is newer than the build start, because `plugins/electron-build.ts` swallows electron-builder errors and exits 0.
4. Finds the install dir from the `Biu` uninstall registry key (default `%LOCALAPPDATA%\Programs\Biu`).
5. Force-stops running Biu, `robocopy`s `win-unpacked` over the install dir, compares `app.asar` hashes, relaunches.

## Tell the user

- Biu gets force-closed if running, so anything unsaved (e.g. current play queue) can be lost. Mention this before running if Biu might be in use.
- `dist\artifacts` installers/portable exes are rewritten too.
- If the script reports Biu isn't installed, they need to run `dist\artifacts\Biu-*-win-setup-x64.exe` once; after that this skill works.
- Report the script's final lines (verified hash, relaunch) or the exact `ERROR:` line.
