<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/brand/banner-dark.svg">
  <img src=".github/brand/banner.svg" alt="PitCrew action" width="100%">
</picture>

# PitCrew Action

This GitHub Action installs the `pit` CLI and runs PitCrew commands on a GitHub Actions runner.

## Usage

### Install only

This workflow installs `pit` and adds it to `PATH`.

```yaml
steps:
  - uses: pitcrew-ci/action@v0
  - run: pit version
```

### Run undercut with the fast profile

This workflow installs `pit` and applies the `fast` undercut profile.

```yaml
steps:
  - uses: pitcrew-ci/action@v0
    with:
      undercut: fast
      tmpfs: |
        /var/lib/postgresql:2g
      hygiene: true
```

### Start PostgreSQL in the background

```yaml
steps:
  - uses: pitcrew-ci/action@v0
    with:
      start: postgres:19
  - uses: actions/checkout@v7
  - run: npm ci
  - run: pit garage start --wait
  - run: npm test
    env:
      DATABASE_URL: postgres://postgres:postgres@localhost:5432/postgres
```

- `start` runs the database with the CI settings of `pit garage preset`. The
  image pull and the server start run during the next steps. Use it in place
  of a `services:` entry, and make the action the first step.
- The step `pit garage start --wait` is necessary. It waits until the
  database is healthy, and it fails the job when the database does not start.
- To set the user, the password or the port, do not use `start`. Run
  `pit garage start postgres:19 --db-user app --password secret --host-port 6432`
  in a step after the action.
- The post step removes the container that `start` started.
- `start` supports PostgreSQL only. In our measurement, MySQL showed no clear
  gain on x64 and was slower on arm. For MySQL, use the
  [recipe](https://pitcrew-ci.dev/recipes/service-containers-in-step/).
- For CI only. The data is not durable. Needs pit 0.4.6 or later.

### Use the Go test cache and pull service images early

```yaml
steps:
  - uses: actions/checkout@v7
  - uses: actions/setup-go@v7
  - uses: pitcrew-ci/action@v0
    with:
      stable-mtime: blob
      prepull: |
        postgres:19
        redis:8
  - run: go test ./...
  - run: docker compose up -d --wait
```

- `stable-mtime` sets a stable modification time on each file in the
  workspace. `go test` then uses its cache after a new checkout. The gain
  needs a `GOCACHE` that persists between jobs, for example the cache of
  `actions/setup-go` or `actions/cache`.
- Put the action after `actions/checkout` and before any step that changes
  tracked files, for example code generation. The step `actions/setup-go`
  changes no tracked file, so it can stay between the two.
- The mode `blob` makes the time from the git blob id of each file. When the
  workspace is empty, pit prints a skip line.
- The mode `fixed` gives each file the same time. `go test` can then report an
  old result when a test data file changes and keeps its size.
- `prepull` starts the pull of each image in the background. The job goes
  on. A later `docker compose up` or `docker run` waits for the same layers.
  A failed pull does not fail the job, also with `strict: true`. If pit finds
  no `docker` program, `strict: true` fails the job. To see the result of each
  image, run `pit garage prepull --wait` in a later step.
- A `services:` entry gets no gain from `prepull`. The runner pulls those
  images before the first step.
- The two inputs need pit 0.4.0 or later. With an older `version`, the
  action stops with an input error.

### Skip sync calls in containers and test programs (seccomp)

Use this only on throwaway CI machines.

```yaml
steps:
  - uses: pitcrew-ci/action@v0
    with:
      undercut: fast
      seccomp: file
  # A later step: the variables are set from here on.
  - run: docker run --rm --security-opt "seccomp=$PIT_SECCOMP_PROFILE" postgres:19
  - run: go test -exec "pit undercut exec --seccomp --" ./...
```

- With `seccomp: file`, the action runs `pit undercut ... --seccomp file`.
  pit writes a Docker seccomp profile. In the profile, `fsync`, `fdatasync`,
  `syncfs`, `sync`, `sync_file_range` and `msync` return 0 with no work.
- pit writes `PIT_SECCOMP` and `PIT_SECCOMP_PROFILE` to `GITHUB_ENV`. Only
  the later steps of the job get the two variables. The output
  `seccomp-profile` holds the same path. It is empty when pit did not write
  the profile, for example when Docker does not answer.
- The action does not run `pit undercut exec --seccomp`. Run it in a later
  step around the test command only. It needs `PIT_SECCOMP=skip` from the
  action step.
- Only a container that a later step starts gets the profile. A `services:`
  container or a `container:` job starts before the first step, so it cannot
  use the profile.
- Without root, `pit undercut exec --seccomp` uses the mode `no_new_privs`.
  In this mode, `sudo` and other set-user-ID programs fail in the command
  tree. Run `sudo -E pit undercut exec --seccomp -- COMMAND` to keep `sudo`.
- Data that a sync call must write to the disk is not safe on a crash. Use
  the input only on throwaway CI machines.
- The input needs pit 0.4.1 or later, an `undercut` profile and `nosync: skip`.
  Else the action stops with an input error.

Measurements (from the pit 0.4.1 release notes):

- Containers on `ubuntu-24.04` and `ubuntu-24.04-arm` with Docker 28.0.4,
  bench runs 47286913485, 47293266165 and 47308322077: postgres with
  pgbench gave +37 % tps on x64 and +84 % on arm. sqlite3 on musl took 81 %
  less time on x64 and 90 % less on arm.
- `pit undercut exec --seccomp`, bench run 47412630087 (n = 15). The run
  measured a Go prototype of the same filter, not pit. `go test` with 2,000
  `fsync` calls took 122 ms in place of 425 ms on `ubuntu-24.04` (-71 %),
  and 151 ms in place of 1081 ms on `ubuntu-24.04-arm` (-86 %). `go build`
  and `npm ci` changed by -2.9 % to +0.8 %. The run cannot tell this change
  from noise.

### Quiet npm output and no audit request (npm-env)

```yaml
steps:
  - uses: pitcrew-ci/action@v0
    with:
      undercut: fast
      npm-env: quiet
  # A later step: the variables are set from here on.
  - run: npm ci
```

- With `npm-env: quiet`, the action runs `pit undercut ... --npm-env quiet`.
  pit sets `NPM_CONFIG_AUDIT`, `NPM_CONFIG_FUND`,
  `NPM_CONFIG_UPDATE_NOTIFIER` and `NPM_CONFIG_PROGRESS` to `false`. It
  writes them to `GITHUB_ENV`, so only the later steps of the job get them.
  Then `npm ci` and `npm install` send no audit request and print no audit
  summary, no funding line and no progress bar.
- The input needs pit 0.4.2 or later and an `undercut` profile. Else the
  action stops with an input error. The action runs `pit undercut` only when
  `undercut` is set. pit applies the `fast` profile when it gets no profile,
  so the action does not run it with no profile. The input works with the
  `fast` and the `durable` profile, and with each `nosync` mode.
- A variable that the job sets already keeps its value. pit ignores the
  letter case of the name, and an empty value counts as not set. This is
  not an error, also with `strict: true`.
- An environment variable is stronger than the `.npmrc` file of the project.
  A project with `audit=true` in `.npmrc` loses that setting. Keep
  `npm-env: off` for such a project. A direct `npm audit` command still runs.
- The post step runs `pit undercut --revert`, as before. In the same job,
  pit 0.4.2 clears each npm variable that it set and that still has the value
  `false`. It writes an empty value to `GITHUB_ENV`, and npm ignores an empty
  value. The post step runs after the last step, so no step of your job sees
  the change. The action needs no other change for the revert. A value that a
  later job sets stays.
- pit 0.4.3 also writes a random `PIT_NPM_ENV_TOKEN` to `GITHUB_ENV`. The
  revert acts only on the entries that have the token of the current job.
  Matrix legs on one persistent runner do not revert the variables of each
  other. Do not set or change `PIT_NPM_ENV_TOKEN` in your job. If it is
  missing in the post step, pit keeps the variables as they are.

Measurements (from the pit 0.4.2 release notes):

- Bench run 47377255656 on `ubuntu-24.04` (n = 15). The cold `npm ci` took
  78 % less time for helmet and 28 % less time for nest. The warm `npm ci`
  took 13.6 % less time for helmet and 6.6 % less time for nest. pnpm and
  yarn are not measured.
- Diagnosis run 47391874365: the audit report has the same content. The
  order of the entries can differ.

### Collect telemetry and upload results

This workflow collects runner telemetry and uploads the OTLP results file as an artifact.

```yaml
steps:
  - uses: pitcrew-ci/action@v0
    with:
      undercut: fast
      telemetry: true
      upload-results: true
```

### Export results to an OTLP endpoint from secrets

This workflow runs a follow-up step that exports the results file to a secret OTLP endpoint.

```yaml
jobs:
  test:
    runs-on: ubuntu-26.04
    env:
      PIT_OTLP_ENDPOINT: ${{ secrets.PIT_OTLP_ENDPOINT }}
    steps:
      - uses: pitcrew-ci/action@v0
        with:
          undercut: fast
          telemetry: true

      - name: Run build
        run: npm test

      - name: Summarize PitCrew results
        if: always()
        run: pit summary

      - name: Export PitCrew results
        if: always() && env.PIT_OTLP_ENDPOINT != ''
        env:
          OTEL_EXPORTER_OTLP_ENDPOINT: ${{ secrets.PIT_OTLP_ENDPOINT }}
          OTEL_EXPORTER_OTLP_HEADERS: ${{ secrets.PIT_OTLP_HEADERS }}
        run: pit export --endpoint
```

Run `pit summary` before `pit export`. The summary command converts the sync records into metrics and writes them to the results file. The export command only reads the results file. Without the summary step, the export holds no sync metrics. The post step of the action runs `pit summary` again. Set `summary: false` if you do not want the second summary.

## Inputs

| Name | Default | Description |
| --- | --- | --- |
| `version` | `0.4.6` | Version of `pit` to install without a leading `v`. |
| `undercut` | `""` | Undercut profile to apply (`fast`, `durable`, or empty to skip). |
| `nosync` | `skip` | Mode for nosync during undercut (`skip`, `count`, or `off`). |
| `tmpfs` | `""` | Multi-line list of `DIR:SIZE` entries for `--tmpfs`. |
| `hygiene` | `false` | Pass `--hygiene` to `pit undercut`. |
| `stable-mtime` | `""` | Run `pit undercut stable-mtime --time MODE` in the workspace (`blob`, `fixed`, or empty to skip). Needs pit 0.4.0 or later. |
| `prepull` | `""` | Multi-line list of container images. The action runs `pit garage prepull` with them. Needs pit 0.4.0 or later. |
| `start` | `""` | PostgreSQL image to start in the background, for example `postgres:19`. The action runs `pit garage start` with it. Run `pit garage start --wait` before the tests. Needs pit 0.4.6 or later. |
| `seccomp` | `off` | Mode of the no-sync seccomp filter (`off` or `file`). With `file`, the action passes `--seccomp file` to `pit undercut`, and later steps get `PIT_SECCOMP` and `PIT_SECCOMP_PROFILE`. Needs pit 0.4.1 or later, an `undercut` profile and `nosync: skip`. Throwaway CI machines only. |
| `npm-env` | `off` | Mode of the npm quiet variables (`off` or `quiet`). With `quiet`, the action passes `--npm-env quiet` to `pit undercut`, and later steps get `NPM_CONFIG_AUDIT`, `NPM_CONFIG_FUND`, `NPM_CONFIG_UPDATE_NOTIFIER` and `NPM_CONFIG_PROGRESS` set to `false`. A variable that the job sets already keeps its value. Needs pit 0.4.2 or later and an `undercut` profile. |
| `telemetry` | `false` | Run `pit telemetry` after `pit undercut`. With `strict: true`, the action also passes `--strict`. |
| `summary` | `true` | Run `pit summary` during the post step. |
| `upload-results` | `false` | Upload the results file as an artifact. The default name is `pitcrew-results-<job>-<attempt>-<6 random hex>`. |
| `allow-fork` | `false` | Pass `--allow-fork` to `pit undercut`. |
| `results-name` | `""` | Name of the results artifact. This replaces the default name. Use a unique name when the action runs twice in one run. |
| `strict` | `false` | Fail the job when install, commands, summary, or upload fail. |

## Outputs

| Name | Description |
| --- | --- |
| `pit-path` | Full path to the installed `pit` binary. |
| `results-file` | Path to the `results.otlp.jsonl` file inside `PIT_DIR`. |
| `seccomp-profile` | Path to the seccomp profile file for `docker run --security-opt seccomp=PATH`. Empty when `seccomp` is `off` or when pit did not write the profile. |
| `results-artifact` | Name of the uploaded results artifact. The post step sets it. |

The post step runs at the end of the job. Later steps of the same job cannot read its outputs. The post step writes the artifact name to the job log. Set `results-name` when you need a stable name, for example to download the artifact in a later job.

## Alpine and other musl containers

The action runs in a container job on Alpine with these limits.

- On an x64 runner, the action works in `container: alpine:3.25`. The runner
  supplies a Node.js for Alpine. The action installs the musl build of
  libnosync. This is tested in CI (job `alpine-x64`).
- On an arm64 runner, the runner refuses every JavaScript action in an Alpine
  container. The error is "JavaScript Actions in Alpine containers are only
  supported on x64 Linux runners". `actions/checkout` fails in the same way,
  so this limit is not specific to this action.
- On x64, the host `docker` program prints "cannot be preloaded" lines. The
  runner passes `LD_PRELOAD` to `docker exec` on the host. The host ignores
  the missing file. The lines are harmless.

The workaround for arm64 (and for any container without Node.js): do not use
`uses` steps. Install pit with `curl` and check it with `checksums.txt`.

```yaml
jobs:
  build:
    runs-on: ubuntu-26.04-arm
    container: alpine:3.25
    steps:
      - name: Install pit
        run: |
          apk add --no-cache curl
          version=0.4.6
          base="https://github.com/pitcrew-ci/pit/releases/download/v${version}"
          file="pit_${version}_linux_arm64.tar.gz"
          curl -fsSLO "$base/$file"
          curl -fsSLO "$base/checksums.txt"
          grep " $file\$" checksums.txt | sha256sum -c -
          tar -xzf "$file" pit
          install -m 0755 pit /usr/local/bin/pit
      - name: Undercut
        run: pit undercut --nosync skip
```

pit writes `LD_PRELOAD` to `GITHUB_ENV`, so the next steps get it. A
container job on a GitHub-hosted runner has `RUNNER_ENVIRONMENT=github-hosted`
and `GITHUB_ACTIONS=true`, so pit does not treat it as a persistent runner.
The mode `skip` works without `PIT_RUNNER_EPHEMERAL` (tested in CI). A
self-hosted runner needs `PIT_RUNNER_EPHEMERAL=1` when the runner ends with the job. The job
checks out the code with `git clone` (install `git`) because `actions/checkout`
does not run on arm64 Alpine.

## Safety rules

- This action does not fail your job unless you set `strict: true`.
- When `undercut` is set, the post step runs `pit undercut --revert` to undo the host changes. A revert failure is a warning, or a job failure with `strict: true`.
- This action validates inputs before any download and fails immediately on an invalid input value.
- This action verifies the SHA-256 checksum of every downloaded archive against `checksums.txt` before extraction.
- On a checksum mismatch, this action rejects the download and extracts no files.
- On an unsupported platform or architecture, this action writes a warning annotation and lets the job continue.
- If the main step fails before `pit` installs, the post step exits quietly with no error.
- On a pull request from a fork, pit uses the `durable` profile in place of `fast`, unless you set `allow-fork: true`.
- `seccomp: file` makes sync calls return 0 with no work in the containers and programs that use the profile or the filter. Use it only on throwaway CI machines. There is no revert.
- `npm-env: quiet` replaces the `audit` setting of the `.npmrc` file of the project for the later steps. The post step clears the variables that pit set. Use `off` when the project needs the audit request.
- `stable-mtime` changes the modification time of the files in the workspace. It changes no file content. There is no revert.
- This action accepts only a strict version such as `0.1.0` in `version`. It rejects any other text before a download.

## Release

1. Push a tag `vX.Y.Z` (for example `v1.0.0`). The release workflow moves the major tag (`v1`) and creates the GitHub Release for the tag.
2. To list the action in the GitHub Marketplace, open the new release in the GitHub web interface and choose "Edit". Select "Publish this Action to the GitHub Marketplace". Accept the terms and save. The API and the `gh` command cannot do this step.
3. The Marketplace needs `name`, `description` and `branding` in `action.yml`. The file has them.

## Credits

- Built for the [PitCrew CLI](https://github.com/pitcrew-ci/pit) by `pitcrew-ci`.
- Uses the GitHub Actions Toolkit (`@actions/core`, `@actions/tool-cache`, `@actions/exec`, `@actions/artifact`).
- Licensed under the Apache License 2.0. See [LICENSE](LICENSE).
