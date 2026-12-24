// Blood's detach leaves a zombie on POSIX. Wait outside the caller's
// task scope, which would otherwise join the waiter before Start returns.
#ifdef _WIN32
void looprail_reap(unsigned pid) { (void)pid; }
#else
#include <errno.h>
#include <pthread.h>
#include <stdint.h>
#include <sys/wait.h>

static void *reap(void *arg) {
    while (waitpid((pid_t)(uintptr_t)arg, NULL, 0) < 0 && errno == EINTR) {}
    return NULL;
}

void looprail_reap(unsigned pid) {
    if (!pid) return;
    pthread_t thread;
    void *arg = (void *)(uintptr_t)pid;
    if (pthread_create(&thread, NULL, reap, arg) == 0)
        pthread_detach(thread);
    else
        reap(arg);
}
#endif
