/* Include headers for string comparison and snapshot access. */
#include <stdio.h>
#include <string.h>

#include "workload.h"

/* Remember current and pending workload labels per process to prevent flicker. */
typedef struct {
    int active;
    int pid;
    unsigned long long start_ticks;
    char current[16];
    char pending[16];
    int streak;
} WorkloadState;

/* Find a process in list by its unique (pid, start_ticks) identity. */
static int find_proc_idx(const Process *list, int n, int pid, unsigned long long start_ticks) {
    if (list == NULL || n <= 0) {
        return -1;
    }
    for (int i = 0; i < n; i++) {
        if (list[i].pid == pid && list[i].start_ticks == start_ticks) {
            return i;
        }
    }
    return -1;
}

/* Remove entries from the hysteresis table once a process exits. */
static void prune_workload_table(WorkloadState table[], const Process *list, int n) {
    for (int i = 0; i < MAX_PROCS; i++) {
        if (!table[i].active) {
            continue;
        }
        if (find_proc_idx(list, n, table[i].pid, table[i].start_ticks) < 0) {
            table[i].active = 0;
        }
    }
}

/* Update the stabilized label for one process, requiring 3 identical cycles to switch. */
static const char *stabilize_label(WorkloadState table[], int pid, unsigned long long start_ticks, const char *candidate) {
    int free_idx = -1;
    for (int i = 0; i < MAX_PROCS; i++) {
        if (!table[i].active) {
            if (free_idx < 0) {
                free_idx = i;
            }
            continue;
        }
        if (table[i].pid == pid && table[i].start_ticks == start_ticks) {
            if (strcmp(table[i].current, candidate) == 0) {
                snprintf(table[i].pending, sizeof(table[i].pending), "%s", candidate);
                table[i].streak = 0;
            } else {
                if (strcmp(table[i].pending, candidate) == 0) {
                    table[i].streak++;
                } else {
                    snprintf(table[i].pending, sizeof(table[i].pending), "%s", candidate);
                    table[i].streak = 1;
                }
                if (table[i].streak >= 3) {
                    snprintf(table[i].current, sizeof(table[i].current), "%s", candidate);
                    table[i].streak = 0;
                }
            }
            return table[i].current;
        }
    }

    if (free_idx >= 0) {
        table[free_idx].active = 1;
        table[free_idx].pid = pid;
        table[free_idx].start_ticks = start_ticks;
        snprintf(table[free_idx].current, sizeof(table[free_idx].current), "%s", candidate);
        snprintf(table[free_idx].pending, sizeof(table[free_idx].pending), "%s", candidate);
        table[free_idx].streak = 0;
        return table[free_idx].current;
    }

    return candidate;
}

void compute_workloads(const Process *old_list, int old_n,
                       const Process *new_list, int new_n,
                       const double *cpu, double elapsed_sec,
                       WorkloadInfo *out) {
    static WorkloadState table[MAX_PROCS];

    if (new_list == NULL || out == NULL || new_n <= 0) {
        return;
    }

    prune_workload_table(table, new_list, new_n);

    for (int i = 0; i < new_n; i++) {
        const Process *p = &new_list[i];
        out[i].io_read_kbps = 0.0;
        out[i].io_write_kbps = 0.0;

        /* Kernel threads do not perform user-space I/O accounting and get "-". */
        if (strcmp(process_kind(p), "KERNEL") == 0) {
            snprintf(out[i].label, sizeof(out[i].label), "-");
            continue;
        }

        unsigned long long delta_r = 0;
        unsigned long long delta_w = 0;
        int old_idx = find_proc_idx(old_list, old_n, p->pid, p->start_ticks);
        if (old_idx >= 0 && elapsed_sec > 0.0) {
            if (p->io_read_bytes >= old_list[old_idx].io_read_bytes) {
                delta_r = p->io_read_bytes - old_list[old_idx].io_read_bytes;
                out[i].io_read_kbps = ((double)delta_r / 1024.0) / elapsed_sec;
            }
            if (p->io_write_bytes >= old_list[old_idx].io_write_bytes) {
                delta_w = p->io_write_bytes - old_list[old_idx].io_write_bytes;
                out[i].io_write_kbps = ((double)delta_w / 1024.0) / elapsed_sec;
            }
        }

        double proc_cpu = (cpu != NULL) ? cpu[i] : 0.0;
        double total_io_kbps = out[i].io_read_kbps + out[i].io_write_kbps;

        /* Classify candidate workload based on CPU%, D-state/I/O throughput, or idleness. */
        const char *candidate = "ACTIVE";
        if (proc_cpu >= 50.0) {
            candidate = "CPU_BOUND";
        } else if (p->state == 'D' || total_io_kbps >= 1024.0) {
            candidate = "IO_BOUND";
        } else if (proc_cpu < 1.0 && delta_r == 0 && delta_w == 0) {
            candidate = "IDLE";
        }

        const char *stable = stabilize_label(table, p->pid, p->start_ticks, candidate);
        snprintf(out[i].label, sizeof(out[i].label), "%s", stable);
    }
}
