/* Prevent duplicate inclusion of alert evaluation declarations. */
#ifndef ALERTS_H
#define ALERTS_H

#include "detector.h"
#include "snapshot.h"
#include "sysstats.h"

/* Hold thresholds and watched process names configured by the user. */
typedef struct {
    double cpu_limit;
    unsigned long mem_limit_mb;
    int burst_limit;
    double fault_limit;
    char watch[8][64];
    int watch_count;
} AlertConfig;

/* Return 1 if name matches any watched -w entry, else 0. */
int is_watched_process(const char *name, const AlertConfig *cfg);

/* Evaluate process and system alert rules with episode tracking, grouping, and cooldown. */
void check_alerts(const Event *events, int n_events, const Process *list,
                  const double *cpu, const double *fault_rate, int n,
                  const SystemStats *sys, const AlertConfig *cfg);

#endif
