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

### Use the Go test cache and pull service images early

```yaml
steps:
  - uses: actions/checkout@v6
  - uses: actions/setup-go@v6
  - uses: pitcrew-ci/action@v0
    with:
      stable-mtime: blob
      prepull: |
        postgres:17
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
    runs-on: ubuntu-24.04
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
| `version` | `0.4.0` | Version of `pit` to install without a leading `v`. |
| `undercut` | `""` | Undercut profile to apply (`fast`, `durable`, or empty to skip). |
| `nosync` | `skip` | Mode for nosync during undercut (`skip`, `count`, or `off`). |
| `tmpfs` | `""` | Multi-line list of `DIR:SIZE` entries for `--tmpfs`. |
| `hygiene` | `false` | Pass `--hygiene` to `pit undercut`. |
| `stable-mtime` | `""` | Run `pit undercut stable-mtime --time MODE` in the workspace (`blob`, `fixed`, or empty to skip). Needs pit 0.4.0 or later. |
| `prepull` | `""` | Multi-line list of container images. The action runs `pit garage prepull` with them. Needs pit 0.4.0 or later. |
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
| `results-artifact` | Name of the uploaded results artifact. The post step sets it. |

The post step runs at the end of the job. Later steps of the same job cannot read its outputs. The post step writes the artifact name to the job log. Set `results-name` when you need a stable name, for example to download the artifact in a later job.

## Alpine and other musl containers

The action runs in a container job on Alpine with these limits.

- On an x64 runner, the action works in `container: alpine:3.22`. The runner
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
    runs-on: ubuntu-24.04-arm
    container: alpine:3.22
    steps:
      - name: Install pit
        run: |
          apk add --no-cache curl
          version=0.4.0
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
