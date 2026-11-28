/* Prevent duplicate inclusion of workload classification declarations. */
#ifndef WORKLOAD_H
#define WORKLOAD_H

#include "snapshot.h"

/* Hold per-process I/O rates and stabilized workload label for one cycle. */
typedef struct {
    double io_read_kbps;
    double io_write_kbps;
    char label[16];
} WorkloadInfo;

/* Compute I/O throughput and hysteresis-smoothed workload labels for each process. */
void compute_workloads(const Process *old_list, int old_n,
                       const Process *new_list, int new_n,
                       const double *cpu, double elapsed_sec,
                       WorkloadInfo *out);

#endif
