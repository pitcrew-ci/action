# Changelog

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
