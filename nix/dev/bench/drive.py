"""Drives one interactive looprail session and prints one JSON object.

    python3 -I drive.py std OUT BIN DIR LOOPRAIL   answers every question of a --std run
    python3 -I drive.py mcp OUT BIN PROJECT        initialize, then 20 tools/list
    python3 -I drive.py web OUT BIN DIR LOOPRAIL   a --web run's page, then SIGINT
    python3 -I drive.py counters                   whether the kernel gives a counter
    python3 -I drive.py pin CPU CMD [ARG...]       CMD on CPU alone, and all it starts

It reads nothing of the binary but what its protocol says, so it drives any
implementation. The object holds the counted instructions of the binary and
everything it started (null when the kernel gives no counter), its peak RSS in
bytes, its wall time in seconds, the bytes it wrote that the driver read, and
each mode's latencies in seconds. It exits 1, saying why on stderr, when the
session does not complete. It writes the bytes it read into OUT, for
looprail-dev bench to count once it has taken out what depends on the
machine, such as the paths.
"""

import ctypes
import errno
import json
import os
import re
import signal
import struct
import subprocess
import sys
import threading
import time
import urllib.request
from collections.abc import Callable
from typing import IO

SYS_PERF_EVENT_OPEN = {"x86_64": 298, "aarch64": 241}
# perf_event_attr, its first version of 64 bytes: a hardware counter of
# instructions, off until the child execs, inherited by everything it starts,
# user space only, which perf_event_paranoid 2 allows.
# The flags are hyperfine 2.0's: disabled, inherit, exclude_kernel,
# exclude_hv and enable_on_exec.
PERF_FLAGS = (1 << 0) | (1 << 1) | (1 << 5) | (1 << 6) | (1 << 12)
PERF_TYPE_HARDWARE, PERF_COUNT_HW_INSTRUCTIONS = 0, 1
PERF_TYPE_SOFTWARE, PERF_COUNT_SW_TASK_CLOCK = 1, 1


def perf_attr(kind: int, config: int) -> bytes:
    return struct.pack("IIQQQQQIIQ", kind, 64, config, 0, 0, 0, PERF_FLAGS, 0, 0, 0)


PERF_ATTR = perf_attr(PERF_TYPE_HARDWARE, PERF_COUNT_HW_INSTRUCTIONS)
PERF_FLAG_FD_CLOEXEC = 8
URL = re.compile(r"(http://127\.0\.0\.1:\d+/\S*)")
LIST_CALLS = 20
WARM_GETS = 10
TIMEOUT = 120.0


class Failed(Exception):
    pass


def open_counter(attr_bytes: bytes = PERF_ATTR) -> tuple[int | None, str]:
    """The counter's fd, or None and the name of the error the kernel gave."""
    number = SYS_PERF_EVENT_OPEN.get(os.uname().machine)
    if number is None:
        return None, f"no perf_event_open on {os.uname().machine}"
    libc = ctypes.CDLL(None, use_errno=True)
    attr = ctypes.create_string_buffer(attr_bytes, len(attr_bytes))
    fd = libc.syscall(number, attr, 0, -1, -1, PERF_FLAG_FD_CLOEXEC)
    if fd >= 0:
        return fd, ""
    err = ctypes.get_errno()
    return None, errno.errorcode.get(err, str(err))


def instruction_counter() -> int | None:
    return open_counter()[0]


def read_text(path: str) -> str | None:
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return None


def status_lines(names: list[str]) -> dict[str, str]:
    """Lines of /proc/self/status, such as Seccomp: 2 for a seccomp filter."""
    found: dict[str, str] = {}
    for line in (read_text("/proc/self/status") or "").splitlines():
        key, _, value = line.partition(":")
        if key in names:
            found[key] = value.strip()
    return found


def counters() -> int:
    """Says whether the kernel gives an instruction counter, and the cheap
    evidence that tells why not: a seccomp filter (Seccomp 2), no new
    privileges, the effective capabilities, the kernel's lockdown, a
    container's marks, and whether a software counter, which needs no PMU,
    opens where the hardware one does not."""
    fd, err = open_counter()
    if fd is not None:
        os.close(fd)
    sw, sw_err = open_counter(perf_attr(PERF_TYPE_SOFTWARE, PERF_COUNT_SW_TASK_CLOCK))
    if sw is not None:
        os.close(sw)
    marks = [p for p in ("/.dockerenv", "/run/.containerenv") if os.path.exists(p)]
    print(
        json.dumps(
            {
                "counter": fd is not None,
                "error": err,
                "software_counter": sw is not None,
                "software_error": sw_err,
                "status": status_lines(["Seccomp", "Seccomp_filters", "NoNewPrivs", "CapEff"]),
                "lockdown": read_text("/sys/kernel/security/lockdown"),
                "paranoid": read_text("/proc/sys/kernel/perf_event_paranoid"),
                "container": os.environ.get("container", "") or ",".join(marks),
            }
        )
    )
    return 0


def median(xs: list[float]) -> float:
    s = sorted(xs)
    return s[len(s) // 2]


def lines_of(stream: IO[str] | None) -> IO[str]:
    if stream is None:
        raise Failed("no pipe")
    return stream


SESSIONS: list["Session"] = []


# What Python, not the harness, puts in its own environment: LC_CTYPE under
# the C locale (PEP 538), and PYTHONNOUSERSITE from Nix's wrapper. The binary
# gets the environment the harness gave, as a command benchmark does: a
# step's sh under LC_CTYPE=C.UTF-8 runs twice the instructions.
PYTHON_ADDS = ("LC_CTYPE", "PYTHONNOUSERSITE")


def child_env() -> dict[str, str]:
    return {k: v for k, v in os.environ.items() if k not in PYTHON_ADDS}


class Session:
    """The binary as a child process, counted from its exec to its exit."""

    def __init__(self, argv: list[str], cwd: str, new_group: bool = False) -> None:
        self.counter = instruction_counter()
        self.start = time.perf_counter()
        self.proc = subprocess.Popen(
            argv,
            cwd=cwd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
            start_new_session=new_group,
            env=child_env(),
        )
        self.out_bytes = 0
        self.captured: list[bytes] = []
        SESSIONS.append(self)
        self.stderr: list[str] = []
        self.url = threading.Event()
        self.drain = threading.Thread(target=self.read_stderr, daemon=True)
        self.drain.start()

    def read_stderr(self) -> None:
        for line in lines_of(self.proc.stderr):
            self.stderr.append(line)
            if URL.search(line):
                self.url.set()
        self.url.set()

    def send(self, message: dict[str, object]) -> None:
        stdin = lines_of(self.proc.stdin)
        stdin.write(json.dumps(message) + "\n")
        stdin.flush()

    def lines(self) -> IO[str]:
        return lines_of(self.proc.stdout)

    def read(self) -> dict[str, object] | None:
        line = self.lines().readline()
        if not line:
            return None
        self.out_bytes += len(line.encode())
        self.captured.append(line.encode())
        return json.loads(line)

    def finish(self) -> dict[str, object]:
        if self.proc.stdin is not None:
            self.proc.stdin.close()
        rest = self.lines().read()
        self.out_bytes += len(rest.encode())
        self.captured.append(rest.encode())
        _, status, usage = os.wait4(self.proc.pid, 0)
        wall = time.perf_counter() - self.start
        self.proc.returncode = os.waitstatus_to_exitcode(status)
        instructions = None
        if self.counter is not None:
            (instructions,) = struct.unpack("Q", os.read(self.counter, 8))
            os.close(self.counter)
        return {
            "exit": self.proc.returncode,
            "instructions": instructions,
            "rss": usage.ru_maxrss * 1024,
            "wall": wall,
            "out_bytes": self.out_bytes,
        }

    def stderr_tail(self) -> str:
        self.drain.join(timeout=5)
        return "".join(self.stderr)[-2000:]

    def printed_url(self) -> str | None:
        self.url.wait(TIMEOUT)
        for line in self.stderr:
            if m := URL.search(line):
                return m.group(1)
        return None


def drive_std(bin_path: str, run_dir: str, looprail: str) -> dict[str, object]:
    s = Session([bin_path, "run", "--std", "--dir", run_dir, looprail], os.getcwd())
    first = None
    sent = None
    rtts: list[float] = []
    done = False
    while (event := s.read()) is not None:
        now = time.perf_counter()
        kind = event.get("event")
        if kind == "question":
            if sent is None:
                first = now - s.start
            else:
                rtts.append(now - sent)
            s.send({"answer": event["id"], "text": "yes"})
            sent = time.perf_counter()
        elif kind == "done":
            if sent is not None:
                rtts.append(now - sent)
            done = True
            break
    result = s.finish()
    if not done or first is None or result["exit"] != 0:
        raise Failed(f"the --std run did not end done: {s.stderr_tail()}")
    rtts.sort()
    return result | {
        "first_question": first,
        "rtt_median": median(rtts),
        "rtt_p90": rtts[int(len(rtts) * 0.9)],
        "questions": len(rtts),
    }


def drive_mcp(bin_path: str, project: str) -> dict[str, object]:
    s = Session([bin_path, "mcp", "--project", project], os.getcwd())

    def call(i: int, method: str, params: dict[str, object]) -> dict[str, object]:
        s.send({"jsonrpc": "2.0", "id": i, "method": method, "params": params})
        while (m := s.read()) is not None:
            if m.get("id") == i:
                if "result" not in m:
                    raise Failed(f"{method}: {m.get('error')}")
                result = m["result"]
                assert isinstance(result, dict)
                return result
        raise Failed(f"{method}: no answer: {s.stderr_tail()}")

    client = {"name": "looprail-bench", "version": "0"}
    call(
        1, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": client}
    )
    init = time.perf_counter() - s.start
    s.send({"jsonrpc": "2.0", "method": "notifications/initialized"})
    lists: list[float] = []
    tools = 0
    for k in range(LIST_CALLS):
        begun = time.perf_counter()
        listed = call(10 + k, "tools/list", {})
        lists.append(time.perf_counter() - begun)
        found = listed.get("tools")
        tools = len(found) if isinstance(found, list) else 0
    result = s.finish()
    if result["exit"] != 0:
        raise Failed(f"mcp exited {result['exit']}: {s.stderr_tail()}")
    return result | {
        "init": init,
        "first_list": lists[0],
        "list_median": median(lists),
        "tools": tools,
    }


def get(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=TIMEOUT) as r:
        return r.read()


def drive_web(bin_path: str, run_dir: str, looprail: str) -> dict[str, object]:
    argv = [bin_path, "run", "--web", "--yes", "--dir", run_dir, looprail]
    s = Session(argv, os.getcwd(), new_group=True)
    url = s.printed_url()
    if url is None:
        os.killpg(s.proc.pid, signal.SIGKILL)
        s.finish()
        raise Failed(f"no URL on stderr: {s.stderr_tail()}")
    printed = time.perf_counter() - s.start
    page = get(url)
    first_page = time.perf_counter() - s.start
    warm: list[float] = []
    for _ in range(WARM_GETS):
        begun = time.perf_counter()
        get(url)
        warm.append(time.perf_counter() - begun)
    os.killpg(s.proc.pid, signal.SIGINT)
    result = s.finish()
    s.captured = [page]
    return result | {
        "exit": 0,
        "url_printed": printed,
        "first_page": first_page,
        "warm_get_median": median(warm),
        "out_bytes": len(page),
    }


def pin(cpu: str, argv: list[str]) -> int:
    """Execs argv on the one CPU cpu, which everything it starts inherits.

    On one CPU a Go binary runs with GOMAXPROCS 1, and its runtime neither
    spins on a lock whose holder another CPU runs nor runs collector and
    scheduler threads beside the program, so its instruction count no longer
    follows how busy the machine's other CPUs are."""
    os.sched_setaffinity(0, {int(cpu)})
    os.execvp(argv[0], argv)


def main(argv: list[str]) -> int:
    modes: dict[str, tuple[int, Callable[..., dict[str, object]]]] = {
        "std": (3, drive_std),
        "mcp": (2, drive_mcp),
        "web": (3, drive_web),
    }
    if argv == ["counters"]:
        return counters()
    if len(argv) >= 3 and argv[0] == "pin":
        return pin(argv[1], argv[2:])
    if not argv or argv[0] not in modes or len(argv) - 2 != modes[argv[0]][0]:
        print(__doc__, file=sys.stderr)
        return 2
    signal.signal(signal.SIGALRM, lambda *_: sys.exit("drive.py: timed out"))
    signal.alarm(int(TIMEOUT))
    try:
        result = modes[argv[0]][1](*argv[2:])
        with open(argv[1], "wb") as out:
            out.write(b"".join(b"".join(s.captured) for s in SESSIONS))
        print(json.dumps(result))
    except (Failed, OSError, ValueError) as e:
        print(f"drive.py {argv[0]}: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
