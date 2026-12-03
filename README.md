# PitCrew Action

This GitHub Action installs the `pit` CLI and runs PitCrew commands on a GitHub Actions runner.

## Usage

### Install only

This workflow installs `pit` and adds it to `PATH`.

```yaml
steps:
  - uses: pitcrew-ci/pitcrew-action@v1
  - run: pit --version
```

### Run undercut with the fast profile

This workflow installs `pit` and applies the `fast` undercut profile.

```yaml
steps:
  - uses: pitcrew-ci/pitcrew-action@v1
    with:
      undercut: fast
      tmpfs: |
        /var/lib/postgresql:2g
      hygiene: true
```

### Collect telemetry and upload results

This workflow collects runner telemetry and uploads the OTLP results file as an artifact.

```yaml
steps:
  - uses: pitcrew-ci/pitcrew-action@v1
    with:
      undercut: fast
      telemetry: true
      upload-results: true
```

### Export results to an OTLP endpoint from secrets

This workflow runs a follow-up step that exports the results file to a secret OTLP endpoint.

```yaml
steps:
  - id: pitcrew
    uses: pitcrew-ci/pitcrew-action@v1
    with:
      undercut: fast
      telemetry: true

  - name: Run build
    run: npm test

  - name: Export PitCrew results
    if: always() && secrets.PIT_OTLP_ENDPOINT != ''
    env:
      PIT_OTLP_ENDPOINT: ${{ secrets.PIT_OTLP_ENDPOINT }}
    run: pit export --endpoint "$PIT_OTLP_ENDPOINT"
```

## Inputs

| Name | Default | Description |
| --- | --- | --- |
| `version` | `0.1.0` | Version of `pit` to install without a leading `v`. |
| `undercut` | `""` | Undercut profile to apply (`fast`, `durable`, or empty to skip). |
| `nosync` | `skip` | Mode for nosync during undercut (`skip`, `count`, or `off`). |
| `tmpfs` | `""` | Multi-line list of `DIR:SIZE` entries for `--tmpfs`. |
| `hygiene` | `false` | Pass `--hygiene` to `pit undercut`. |
| `telemetry` | `false` | Run `pit telemetry` after `pit undercut`. |
| `summary` | `true` | Run `pit summary` during the post step. |
| `upload-results` | `false` | Upload the results file as artifact `pitcrew-results-<job>-<attempt>`. |
| `allow-fork` | `false` | Pass `--allow-fork` to `pit undercut`. |
| `strict` | `false` | Fail the job when install, commands, summary, or upload fail. |

## Outputs

| Name | Description |
| --- | --- |
| `pit-path` | Full path to the installed `pit` binary. |
| `results-file` | Path to the `results.otlp.jsonl` file inside `PIT_DIR`. |

## Safety rules

- This action does not fail your job unless you set `strict: true`.
- This action validates inputs before any download and fails immediately on an invalid input value.
- This action verifies the SHA-256 checksum of every downloaded archive against `checksums.txt` before extraction.
- On a checksum mismatch, this action rejects the download and extracts no files.
- On an unsupported platform or architecture, this action writes a warning annotation and lets the job continue.
- If the main step fails before `pit` installs, the post step exits quietly with no error.
- Undercut does not run on fork pull requests unless you set `allow-fork: true`.

## Credits

- Built for the [PitCrew CLI](https://github.com/pitcrew-ci/pit) by `pitcrew-ci`.
- Uses the GitHub Actions Toolkit (`@actions/core`, `@actions/tool-cache`, `@actions/exec`, `@actions/artifact`).
- Licensed under the Apache License 2.0. See [LICENSE](LICENSE).
