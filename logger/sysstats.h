/* Prevent duplicate inclusion of system-wide metric collection declarations. */
#ifndef SYSSTATS_H
#define SYSSTATS_H

#include <time.h>

#include "snapshot.h"

/* Retain at most the latest 600 system metric samples in the ring buffer. */
#define MAX_SYS_SAMPLES 600

/* Store one cycle's system-wide CPU, memory, load, PSI, swap, and process totals. */
typedef struct {
    time_t timestamp;
    double cpu_percent;
    unsigned long mem_total_mb;
    unsigned long mem_used_mb;
    unsigned long mem_available_mb;
    unsigned long cached_mb;
    unsigned long swap_total_mb;
    unsigned long swap_used_mb;
    double load1;
    double psi_cpu;
    double psi_mem;
    double psi_mem_full;
    double psi_io;
    double swap_pages_per_sec;
    int procs;
    int running;
    int sleeping;
    int zombies;
    int threads;
} SystemStats;

/* Collect current system-wide metrics using /proc and the latest process snapshot. */
void collect_system_stats(const Process *list, int n, double elapsed_sec, SystemStats *out);

#endif
