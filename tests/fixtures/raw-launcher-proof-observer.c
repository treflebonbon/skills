// Test-only observer for the raw launcher proof. Bun cannot flock, setsid,
// inspect signal dispositions, or use pidfds, so the Bun supervisor calls this.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

#define RESULT "/result"
#define MARKER RESULT "/target.json"
#define INHERITED RESULT "/inherited.json"
#define EXIT_TARGET 37

static void die(const char *what) {
  perror(what);
  exit(90);
}

static void need(int ok, const char *what) {
  if (!ok) {
    fprintf(stderr, "observer: %s\n", what);
    exit(91);
  }
}

static int pidfd_open_(pid_t pid) {
  int fd = (int)syscall(SYS_pidfd_open, pid, 0);
  if (fd < 0) die("pidfd_open");
  return fd;
}

static void identity(FILE *out, int fd) {
  struct stat s;
  if (fstat(fd, &s) < 0) die("fstat");
  fprintf(out, "[%llu,%llu]", (unsigned long long)s.st_dev, (unsigned long long)s.st_ino);
}

static void touch(const char *path) {
  int fd = open(path, O_WRONLY | O_CREAT, 0644);
  if (fd < 0) die("touch");
  close(fd);
}

static void write_tty_identity(const char *path) {
  FILE *out = fopen(path, "w");
  if (!out) die("fopen");
  fputs("{\"tty\":[", out);
  identity(out, 0);
  fputc(',', out);
  identity(out, 1);
  fputs("]}\n", out);
  fclose(out);
}

// Hold the lock on the supervisor's open file description (inherited as fd 3).
static void lock(int fd) {
  if (flock(fd, LOCK_EX | LOCK_NB) < 0) die("flock");
}

static int is_blocked(int number) {
  sigset_t mask;
  if (sigprocmask(SIG_BLOCK, NULL, &mask) < 0) die("sigprocmask");
  return sigismember(&mask, number);
}

static int is_ignored(int number) {
  struct sigaction action;
  if (sigaction(number, NULL, &action) < 0) die("sigaction");
  return action.sa_handler == SIG_IGN;
}

int main(int argc, char **argv) {
  need(argc >= 2, "mode required");
  const char *mode = argv[1];

  if (!strcmp(mode, "lock")) {
    need(argc == 3, "lock <fd>");
    lock(atoi(argv[2]));
    return 0;
  }

  if (!strcmp(mode, "inherit")) {
    // Record the tty identity this process hands down, then pass the signal state on.
    need(argc >= 3, "inherit <command...>");
    write_tty_identity(INHERITED);
    if (signal(SIGUSR1, SIG_IGN) == SIG_ERR) die("signal");
    sigset_t mask;
    sigemptyset(&mask);
    sigaddset(&mask, SIGUSR2);
    if (sigprocmask(SIG_BLOCK, &mask, NULL) < 0) die("sigprocmask");
    execv(argv[2], argv + 2);
    die("execv");
  }

  if (!strcmp(mode, "descendant")) {
    if (setsid() < 0) die("setsid");
    if (signal(SIGTERM, SIG_IGN) == SIG_ERR) die("signal");
    touch(RESULT "/ready");
    for (;;) pause();
  }

  if (!strcmp(mode, "target")) {
    need(argc == 4, "target <lock fd> <argument>");
    int lock_fd = atoi(argv[2]);
    touch(MARKER);
    lock(lock_fd);
    // A fresh open file description must be refused: the supervisor still holds the lock.
    char proc[64];
    snprintf(proc, sizeof proc, "/proc/self/fd/%d", lock_fd);
    int other = open(proc, O_RDONLY);
    if (other < 0) die("reopen lock");
    int held = flock(other, LOCK_EX | LOCK_NB) < 0 && errno == EWOULDBLOCK;
    close(other);
    need(isatty(0) && isatty(1), "stdin and stdout must be ttys");
    const char *env = getenv("RAW_LAUNCHER_PROOF_ENV");
    need(env != NULL, "RAW_LAUNCHER_PROOF_ENV is missing");
    FILE *out = fopen(MARKER, "w");
    if (!out) die("fopen");
    fprintf(out, "{\"pid\":%ld,\"argument\":\"%s\",\"environment\":\"%s\",\"tty\":[",
            (long)getpid(), argv[3], env);
    identity(out, 0);
    fputc(',', out);
    identity(out, 1);
    fputs("],\"lock\":", out);
    identity(out, lock_fd);
    fprintf(out, ",\"lockHeld\":%s,\"signalIgnore\":%s,\"signalBlock\":%s}\n",
            held ? "true" : "false", is_ignored(SIGUSR1) ? "true" : "false",
            is_blocked(SIGUSR2) ? "true" : "false");
    fclose(out);
    return EXIT_TARGET;
  }

  if (!strcmp(mode, "kill-wait")) {
    // SIGKILL only the launcher, then time how long the detached descendant survives.
    need(argc == 4, "kill-wait <launcher pid> <descendant pid>");
    int launcher = pidfd_open_((pid_t)atol(argv[2]));
    int descendant = pidfd_open_((pid_t)atol(argv[3]));
    struct pollfd watch = {.fd = descendant, .events = POLLIN};
    need(poll(&watch, 1, 0) == 0, "descendant is not running");
    struct timespec before, after;
    clock_gettime(CLOCK_MONOTONIC, &before);
    if (syscall(SYS_pidfd_send_signal, launcher, SIGKILL, NULL, 0) < 0) die("pidfd_send_signal");
    int ready = poll(&watch, 1, 5000);
    clock_gettime(CLOCK_MONOTONIC, &after);
    need(ready == 1 && (watch.revents & POLLIN), "detached preparation is still alive");
    double ms = (after.tv_sec - before.tv_sec) * 1e3 + (after.tv_nsec - before.tv_nsec) / 1e6;
    printf("{\"elapsedMilliseconds\":%.3f}\n", ms);
    return 0;
  }

  need(0, "unknown mode");
  return 2;
}
