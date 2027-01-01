# Changelog

## 0.4.7

### Features

- New input `start`: starts a PostgreSQL container with the CI settings of
  pit in the background, for example `start: postgres:19`. Run
  `pit garage start --wait` in a step before the tests. The post step removes
  the container. The input supports PostgreSQL only.

### Changes

- The default pit version is 0.4.6, which adds `pit garage start`.

## 0.4.6

### Changes

- The default pit version is 0.4.5. pit 0.4.5 adds
  `pit garage preset --password` for the postgres preset. Its seccomp docs
  and help use `sudo --preserve-env=LIST`, because sudo-rs on Ubuntu 26.04
  ignores `sudo -E`.

## 0.4.5

### Changes

- Marketplace branding: the `tool` icon and the `orange` colour.

## 0.4.4

### Changes

- The default pit version is 0.4.4. pit 0.4.4 adds a Homebrew cask and has
  no change on runners.
- The action name in `action.yml` is now `PitCrew CI`. The name `PitCrew`
  matches another GitHub account, and the GitHub Marketplace refuses such a
  name. `uses: pitcrew-ci/action@v0` does not change.

## 0.4.3

### Changes

- The default pit version is 0.4.3. The action checks each download
  against `checksums.txt` of the pit release, as before.

### Fixes (in pit 0.4.3)

- With `npm-env: quiet`, pit also writes a random `PIT_NPM_ENV_TOKEN` to
  `GITHUB_ENV`. The revert in the post step acts only on the entries with the
  token of the current job. Matrix legs on one persistent runner no longer
  revert the variables of each other. The post step passes its environment to
  pit, so it needs no change.
- A refused seccomp filter now reports the state of `NO_NEW_PRIVS` in the
  result.

### Tests

- The CI job `e2e-npm-env` checks that `PIT_NPM_ENV_TOKEN` is set in later
  steps. The new job `e2e-npm-env-post` reads the log of the post step. It
  checks that the revert cleared the npm variables that pit set, and that
  no entry was dropped because of a token.

## 0.4.2

### Changes

- The default pit version is 0.4.2. The action checks each download
  against `checksums.txt` of the pit release, as before.

### Features

- New input `npm-env` (`off` or `quiet`, default `off`). With `quiet`, the
  action runs `pit undercut ... --npm-env quiet` in its main step. pit sets
  `NPM_CONFIG_AUDIT`, `NPM_CONFIG_FUND`, `NPM_CONFIG_UPDATE_NOTIFIER` and
  `NPM_CONFIG_PROGRESS` to `false` through `GITHUB_ENV`, so the later steps
  of the job get them. A variable that the job sets already keeps its value.
- The input needs pit 0.4.2 or later and an `undercut` profile. Else the
  action stops with an input error. The input has no other condition: it
  works with each `nosync` mode.
- The post step is unchanged. It runs `pit undercut --revert`. pit 0.4.2
  clears each npm variable that it set in the same job and that still has
  the value `false`. It writes an empty value, and npm ignores an empty
  value. The post step runs after the last step of the job, so the revert is
  not visible to your steps.

### Limits

- An environment variable is stronger than the `.npmrc` file of the project.
  A project with `audit=true` in `.npmrc` loses that setting. Keep `npm-env`
  `off` for such a project. A direct `npm audit` still runs.

### Measurements

These numbers come from the pit 0.4.2 release notes.

- Bench run 47377255656 on `ubuntu-24.04` (n = 15). The cold `npm ci` took
  78 % less time for helmet and 28 % less time for nest. The warm `npm ci`
  took 13.6 % less time for helmet and 6.6 % less time for nest. pnpm and
  yarn are not measured.
- Diagnosis run 47391874365: the audit report has the same content. The
  order of the entries can differ.

### Tests

- New e2e job `e2e-npm-env` on `ubuntu-24.04`. A later step checks that the
  four variables are `false`. In a second case, the job sets
  `NPM_CONFIG_AUDIT` to `true`, and a later step checks that it stays `true`.

## 0.4.1

### Changes

- The default pit version is 0.4.1. The action checks each download
  against `checksums.txt` of the pit release, as before.

### Features

- New input `seccomp` (`off` or `file`, default `off`). With `file`, the
  action runs `pit undercut ... --seccomp file` in its main step. pit writes
  a Docker seccomp profile. In the profile, `fsync`, `fdatasync`, `syncfs`,
  `sync`, `sync_file_range` and `msync` return 0 with no work. pit writes
  `PIT_SECCOMP` and `PIT_SECCOMP_PROFILE` to `GITHUB_ENV`, so the later steps
  of the job get them.
- New output `seccomp-profile`: the path of the profile file. It is empty
  when the action did not apply the profile.
- The action does not run `pit undercut exec --seccomp`. A later step runs
  it around the test command.
- The input needs pit 0.4.1 or later, an `undercut` profile and
  `nosync: skip`. Else the action stops with an input error.

### Limits

- Only a container that a later step starts gets the profile. A `services:`
  container starts before the first step, so it cannot use the profile.
- Without root, `pit undercut exec --seccomp` uses the mode `no_new_privs`.
  In this mode, `sudo` fails in the command tree.
- Data that a sync call must write to the disk is not safe on a crash. Use
  the input only on throwaway CI machines.

### Measurements

These numbers come from the pit 0.4.1 release notes.

- Containers on `ubuntu-24.04` and `ubuntu-24.04-arm` with Docker 28.0.4
  (bench runs 47286913485, 47293266165 and 47308322077): postgres with
  pgbench gave +37 % tps on x64 and +84 % on arm. sqlite3 on musl took 81 %
  less time on x64 and 90 % less on arm.
- The exec filter (bench run 47412630087, n = 15). The run measured a Go
  prototype of the same filter, not pit. `go test` with 2,000 `fsync` calls
  took 122 ms in place of 425 ms on `ubuntu-24.04` (-71 %), and 151 ms in
  place of 1081 ms on `ubuntu-24.04-arm` (-86 %).

### Tests

- New e2e job `e2e-seccomp` on `ubuntu-24.04` and `ubuntu-24.04-arm`. A
  later step runs a probe in an `alpine` container with the profile, and
  `fsync` returns 0. Without the profile, it returns `EBADF`. Another step
  runs the probe with `pit undercut exec --seccomp` and checks the
  `applied` line.
