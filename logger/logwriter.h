/* Prevent duplicate inclusion of CSV logging declarations. */
#ifndef LOGWRITER_H
#define LOGWRITER_H

#include <time.h>

#include "detector.h"
#include "snapshot.h"
#include "sysstats.h"
#include "workload.h"

/* Append one lifecycle event row to logs/events.csv (with 5 MB rotation). */
void log_event(const Event *e, time_t now, int watched);

/* Atomically write the current process snapshot and workload labels to logs/live.csv. */
void write_live(const Process *list, const double *cpu, const WorkloadInfo *wl, int n);

/* Append one grouped alert row to logs/alerts.csv (with 5 MB rotation). */
void log_alert(const char *severity, const char *category, int pid,
               const char *name, int count, const char *message, time_t now);

/* Atomically write the 600-sample system stats ring buffer to logs/system.csv. */
void write_system(const SystemStats *samples, int count);

#endif
