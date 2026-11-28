/* Include headers for formatting, time tracking, string matching, and alert logging. */
#include <stdio.h>
#include <string.h>
#include <time.h>

#include "alerts.h"
#include "logwriter.h"

#define MAX_TRACKED 256
#define COOLDOWN_SECONDS 60

/* Track per-process sustained resource or zombie state across cycles. */
typedef struct {
    int active;
    int pid;
    unsigned long long start_ticks;
    int streak;
    int alerted;
} EpisodeKey;

/* Group alerts sharing (category, name) within a single monitoring cycle. */
typedef struct {
    char severity[16];
    char category[32];
    int pid;
    char name[64];
    int count;
    char message[256];
} PendingAlert;

/* Remember the last timestamp an alert of (category, name) was logged. */
typedef struct {
    int used;
    char category[32];
    char name[64];
    time_t last_time;
} CooldownEntry;

/* Find a process identity in list to prune dead episode keys. */
static int proc_exists(const Process *list, int n, int pid, unsigned long long start_ticks) {
    for (int i = 0; i < n; i++) {
        if (list[i].pid == pid && list[i].start_ticks == start_ticks) {
            return 1;
        }
    }
    return 0;
}

/* Remove episode entries belonging to processes that have already exited. */
static void prune_episodes(EpisodeKey keys[], const Process *list, int n) {
    for (int i = 0; i < MAX_TRACKED; i++) {
        if (keys[i].active && !proc_exists(list, n, keys[i].pid, keys[i].start_ticks)) {
            keys[i].active = 0;
        }
    }
}

/* Look up or insert an episode entry for (pid, start_ticks). */
static EpisodeKey *get_or_add_episode(EpisodeKey keys[], int pid, unsigned long long start_ticks) {
    int free_idx = -1;
    for (int i = 0; i < MAX_TRACKED; i++) {
        if (!keys[i].active) {
            if (free_idx < 0) {
                free_idx = i;
            }
            continue;
        }
        if (keys[i].pid == pid && keys[i].start_ticks == start_ticks) {
            return &keys[i];
        }
    }

    if (free_idx >= 0) {
        keys[free_idx].active = 1;
        keys[free_idx].pid = pid;
        keys[free_idx].start_ticks = start_ticks;
        keys[free_idx].streak = 0;
        keys[free_idx].alerted = 0;
        return &keys[free_idx];
    }
    return NULL;
}

/* Remove an episode entry when a metric returns below the threshold. */
static void clear_episode(EpisodeKey keys[], int pid, unsigned long long start_ticks) {
    for (int i = 0; i < MAX_TRACKED; i++) {
        if (keys[i].active && keys[i].pid == pid && keys[i].start_ticks == start_ticks) {
            keys[i].active = 0;
            return;
        }
    }
}

/* Add or group an alert for this cycle into pending by (category, name). */
static void queue_alert(PendingAlert pending[], int *pending_n, const char *severity,
                        const char *category, int pid, const char *name, const char *message) {
    for (int i = 0; i < *pending_n; i++) {
        if (strcmp(pending[i].category, category) == 0 && strcmp(pending[i].name, name) == 0) {
            pending[i].count++;
            if (strcmp(severity, "CRITICAL") == 0) {
                snprintf(pending[i].severity, sizeof(pending[i].severity), "CRITICAL");
            }
            return;
        }
    }

    if (*pending_n >= MAX_TRACKED) {
        return;
    }

    PendingAlert *slot = &pending[*pending_n];
    snprintf(slot->severity, sizeof(slot->severity), "%s", severity);
    snprintf(slot->category, sizeof(slot->category), "%s", category);
    slot->pid = pid;
    snprintf(slot->name, sizeof(slot->name), "%s", name);
    slot->count = 1;
    snprintf(slot->message, sizeof(slot->message), "%s", message);
    (*pending_n)++;
}

/* Check cooldown and record timestamp if this (category, name) may alert now. */
static int allow_after_cooldown(CooldownEntry table[], const char *category, const char *name, time_t now) {
    int free_idx = -1;
    int oldest_idx = 0;

    for (int i = 0; i < MAX_TRACKED; i++) {
        if (!table[i].used) {
            if (free_idx < 0) {
                free_idx = i;
            }
            continue;
        }
        if (table[i].last_time < table[oldest_idx].last_time) {
            oldest_idx = i;
        }
        if (strcmp(table[i].category, category) == 0 && strcmp(table[i].name, name) == 0) {
            if ((now - table[i].last_time) < COOLDOWN_SECONDS) {
                return 0;
            }
            table[i].last_time = now;
            return 1;
        }
    }

    int target = (free_idx >= 0) ? free_idx : oldest_idx;
    table[target].used = 1;
    snprintf(table[target].category, sizeof(table[target].category), "%s", category);
    snprintf(table[target].name, sizeof(table[target].name), "%s", name);
    table[target].last_time = now;
    return 1;
}

/* Find the most common process name among non-kernel STARTED events in this cycle. */
static void find_top_started_name(const Event *events, int n_events, char *out_name, size_t size) {
    const char *names[256];
    int counts[256];
    int unique = 0;

    for (int i = 0; i < n_events; i++) {
        if (events[i].type != EV_STARTED || strcmp(process_kind(&events[i].proc), "KERNEL") == 0) {
            continue;
        }
        int found = -1;
        for (int j = 0; j < unique; j++) {
            if (strcmp(names[j], events[i].proc.name) == 0) {
                found = j;
                break;
            }
        }
        if (found >= 0) {
            counts[found]++;
        } else if (unique < 256) {
            names[unique] = events[i].proc.name;
            counts[unique] = 1;
            unique++;
        }
    }

    if (unique == 0) {
        snprintf(out_name, size, "system");
        return;
    }

    int best = 0;
    for (int i = 1; i < unique; i++) {
        if (counts[i] > counts[best]) {
            best = i;
        }
    }
    snprintf(out_name, size, "%s", names[best]);
}

int is_watched_process(const char *name, const AlertConfig *cfg) {
    if (name == NULL || cfg == NULL) {
        return 0;
    }

    int limit = (cfg->watch_count > 8) ? 8 : cfg->watch_count;
    for (int i = 0; i < limit; i++) {
        if (strcmp(name, cfg->watch[i]) == 0) {
            return 1;
        }
    }
    return 0;
}

void check_alerts(const Event *events, int n_events, const Process *list,
                  const double *cpu, const double *fault_rate, int n,
                  const SystemStats *sys, const AlertConfig *cfg) {
    static EpisodeKey zombie_keys[MAX_TRACKED];
    static EpisodeKey cpu_keys[MAX_TRACKED];
    static EpisodeKey mem_keys[MAX_TRACKED];
    static CooldownEntry cooldown[MAX_TRACKED];

    if (cfg == NULL) {
        return;
    }

    PendingAlert pending[MAX_TRACKED];
    int pending_n = 0;
    char msg[256];

    /* Check for fork storms among newly started non-kernel processes. */
    if (events != NULL && n_events > 0 && cfg->burst_limit > 0) {
        int started_non_kernel = 0;
        for (int i = 0; i < n_events; i++) {
            if (events[i].type == EV_STARTED &&
                strcmp(process_kind(&events[i].proc), "KERNEL") != 0) {
                started_non_kernel++;
            }
        }
        if (started_non_kernel >= cfg->burst_limit) {
            char top_name[64];
            find_top_started_name(events, n_events, top_name, sizeof(top_name));
            snprintf(msg, sizeof(msg),
                     "Possible fork storm: %d processes started (most common: %s)",
                     started_non_kernel, top_name);
            queue_alert(pending, &pending_n, "CRITICAL", "FORK_STORM", 0, top_name, msg);
        }
    }

    /* Check per-process zombie, CPU (2-cycle streak), memory, and major fault alerts. */
    if (list != NULL && n > 0) {
        prune_episodes(zombie_keys, list, n);
        prune_episodes(cpu_keys, list, n);
        prune_episodes(mem_keys, list, n);

        for (int i = 0; i < n; i++) {
            const Process *p = &list[i];

            if (p->state == 'Z') {
                EpisodeKey *zk = get_or_add_episode(zombie_keys, p->pid, p->start_ticks);
                if (zk != NULL && !zk->alerted) {
                    snprintf(msg, sizeof(msg),
                             "Zombie: %s (PID %d) has finished but its parent (PID %d) has not collected it",
                             p->name, p->pid, p->ppid);
                    queue_alert(pending, &pending_n, "WARNING", "ZOMBIE", p->pid, p->name, msg);
                    zk->alerted = 1;
                }
            } else {
                clear_episode(zombie_keys, p->pid, p->start_ticks);
            }

            if (cpu != NULL) {
                if (cpu[i] >= cfg->cpu_limit) {
                    EpisodeKey *ck = get_or_add_episode(cpu_keys, p->pid, p->start_ticks);
                    if (ck != NULL) {
                        ck->streak++;
                        if (ck->streak >= 2 && !ck->alerted) {
                            snprintf(msg, sizeof(msg),
                                     "High CPU: %s (PID %d) used %.1f%% CPU for 2 cycles (limit %.1f%%)",
                                     p->name, p->pid, cpu[i], cfg->cpu_limit);
                            queue_alert(pending, &pending_n, "WARNING", "HIGH_CPU", p->pid, p->name, msg);
                            ck->alerted = 1;
                        }
                    }
                } else {
                    clear_episode(cpu_keys, p->pid, p->start_ticks);
                }
            }

            unsigned long rss_mb = p->rss_kb / 1024UL;
            if (rss_mb >= cfg->mem_limit_mb) {
                EpisodeKey *mk = get_or_add_episode(mem_keys, p->pid, p->start_ticks);
                if (mk != NULL && !mk->alerted) {
                    snprintf(msg, sizeof(msg),
                             "High memory: %s (PID %d) using %lu MB RSS (limit %lu MB)",
                             p->name, p->pid, rss_mb, cfg->mem_limit_mb);
                    queue_alert(pending, &pending_n, "WARNING", "HIGH_MEMORY", p->pid, p->name, msg);
                    mk->alerted = 1;
                }
            } else {
                clear_episode(mem_keys, p->pid, p->start_ticks);
            }

            if (fault_rate != NULL && cfg->fault_limit > 0.0 && fault_rate[i] >= cfg->fault_limit) {
                snprintf(msg, sizeof(msg),
                         "Process thrashing: %s (PID %d) had %.1f major faults/sec (limit %.1f)",
                         p->name, p->pid, fault_rate[i], cfg->fault_limit);
                queue_alert(pending, &pending_n, "WARNING", "THRASHING", p->pid, p->name, msg);
            }
        }
    }

    /* Check system-wide swap thrashing, memory pressure, and CPU pressure. */
    if (sys != NULL) {
        if (sys->swap_pages_per_sec >= 100.0) {
            snprintf(msg, sizeof(msg),
                     "System swap thrashing: %.1f pages/sec swapped (limit 100)",
                     sys->swap_pages_per_sec);
            queue_alert(pending, &pending_n, "CRITICAL", "THRASHING", 0, "system", msg);
        }

        if (sys->psi_mem >= 30.0) {
            snprintf(msg, sizeof(msg),
                     "Critical memory pressure: PSI some avg10=%.2f%%",
                     sys->psi_mem);
            queue_alert(pending, &pending_n, "CRITICAL", "MEMORY_PRESSURE", 0, "system", msg);
        } else if (sys->psi_mem >= 10.0) {
            snprintf(msg, sizeof(msg),
                     "Elevated memory pressure: PSI some avg10=%.2f%%",
                     sys->psi_mem);
            queue_alert(pending, &pending_n, "WARNING", "MEMORY_PRESSURE", 0, "system", msg);
        } else if (sys->psi_mem < 0.0 && sys->mem_total_mb > 0 &&
                   ((double)sys->mem_used_mb / (double)sys->mem_total_mb) >= 0.90) {
            double used_pct = ((double)sys->mem_used_mb / (double)sys->mem_total_mb) * 100.0;
            snprintf(msg, sizeof(msg),
                     "High system memory usage: %.1f%% used (%lu/%lu MB)",
                     used_pct, sys->mem_used_mb, sys->mem_total_mb);
            queue_alert(pending, &pending_n, "WARNING", "MEMORY_PRESSURE", 0, "system", msg);
        }

        if (sys->psi_cpu >= 50.0) {
            snprintf(msg, sizeof(msg),
                     "Elevated CPU pressure: PSI some avg10=%.2f%%",
                     sys->psi_cpu);
            queue_alert(pending, &pending_n, "WARNING", "CPU_PRESSURE", 0, "system", msg);
        }
    }

    /* Write each grouped alert row unless suppressed by the 60-second cooldown. */
    time_t now = time(NULL);
    for (int i = 0; i < pending_n; i++) {
        if (allow_after_cooldown(cooldown, pending[i].category, pending[i].name, now)) {
            log_alert(pending[i].severity, pending[i].category, pending[i].pid,
                      pending[i].name, pending[i].count, pending[i].message, now);
        }
    }
}
