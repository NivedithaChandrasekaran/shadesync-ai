"""Linux worker boundary. Start with a pre-bound listening socket."""

import errno
from ctypes import CDLL, c_char_p, c_int, c_uint, c_void_p


def isolate():
    lib = CDLL("libseccomp.so.2")
    lib.seccomp_init.restype = c_void_p
    lib.seccomp_syscall_resolve_name.argtypes = [c_char_p]
    lib.seccomp_rule_add.argtypes = [c_void_p, c_uint, c_int, c_uint]
    lib.seccomp_load.argtypes = [c_void_p]
    lib.seccomp_release.argtypes = [c_void_p]
    ctx = lib.seccomp_init(0x7FFF0000)
    if not ctx:
        raise RuntimeError("Cannot initialize offline mode")
    try:
        for name in [b"socket", b"connect", b"io_uring_setup"]:
            nr = lib.seccomp_syscall_resolve_name(name)
            if nr < 0 or lib.seccomp_rule_add(ctx, 0x50000 | errno.EPERM, nr, 0):
                raise RuntimeError("Cannot enforce offline mode")
        if lib.seccomp_load(ctx):
            raise RuntimeError("Offline mode required")
    finally:
        lib.seccomp_release(ctx)
