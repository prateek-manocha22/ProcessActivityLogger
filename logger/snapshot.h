/* Prevent duplicate inclusion of snapshot declarations. */
#ifndef SNAPSHOT_H
#define SNAPSHOT_H

/* Store the key metrics collected for one running Linux process. */
typedef struct {
    int pid;
    int ppid;
    char name[64];
    char state;
    char user[32];
    unsigned int uid;
    int priority;
    int nice;
    int threads;
    unsigned long long start_ticks;
    unsigned long long cpu_ticks;
    unsigned long long majflt;
    unsigned long long io_read_bytes;
    unsigned long long io_write_bytes;
    unsigned long rss_kb;
} Process;

/* Cap the maximum number of processes held in one snapshot array. */
#define MAX_PROCS 4096

/* Classify a process as KERNEL, USER, or SYSTEM from its PID, PPID, and UID. */
const char *process_kind(const Process *p);

/* Read details for one PID from /proc; returns 0 on success, -1 on failure. */
int read_process(int pid, Process *out);

/* Scan /proc for all running processes into list up to max; returns count. */
int take_snapshot(Process list[], int max);

#endif
