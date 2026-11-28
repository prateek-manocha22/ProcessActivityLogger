/* Include headers for reading /proc files and aggregating process counts. */
#include <stdio.h>
#include <string.h>

#include "sysstats.h"

/* Read overall busy and total CPU ticks from the first line of /proc/stat. */
static double read_system_cpu_percent(void) {
    static int has_prev = 0;
    static unsigned long long prev_busy = 0;
    static unsigned long long prev_total = 0;

    FILE *fp = fopen("/proc/stat", "r");
    if (fp == NULL) {
        return 0.0;
    }

    char line[512];
    if (fgets(line, sizeof(line), fp) == NULL) {
        fclose(fp);
        return 0.0;
    }
    fclose(fp);

    unsigned long long user = 0, nice_v = 0, sys = 0, idle = 0;
    unsigned long long iowait = 0, irq = 0, softirq = 0, steal = 0;
    int matched = sscanf(line, "cpu %llu %llu %llu %llu %llu %llu %llu %llu",
                         &user, &nice_v, &sys, &idle, &iowait, &irq, &softirq, &steal);
    if (matched < 4) {
        return 0.0;
    }

    unsigned long long total = user + nice_v + sys + idle + iowait + irq + softirq + steal;
    unsigned long long busy = total - idle - iowait;

    double pct = 0.0;
    if (has_prev && total > prev_total && busy >= prev_busy) {
        pct = ((double)(busy - prev_busy) / (double)(total - prev_total)) * 100.0;
    }

    prev_busy = busy;
    prev_total = total;
    has_prev = 1;
    return pct;
}

/* Parse memory, cache, and swap totals from /proc/meminfo into MB fields. */
static void read_system_mem(SystemStats *out) {
    FILE *fp = fopen("/proc/meminfo", "r");
    if (fp == NULL) {
        return;
    }

    unsigned long mem_total_kb = 0;
    unsigned long mem_avail_kb = 0;
    unsigned long cached_kb = 0;
    unsigned long swap_total_kb = 0;
    unsigned long swap_free_kb = 0;

    char line[256];
    while (fgets(line, sizeof(line), fp) != NULL) {
        unsigned long val = 0;
        if (sscanf(line, "MemTotal: %lu", &val) == 1) {
            mem_total_kb = val;
        } else if (sscanf(line, "MemAvailable: %lu", &val) == 1) {
            mem_avail_kb = val;
        } else if (sscanf(line, "Cached: %lu", &val) == 1) {
            cached_kb = val;
        } else if (sscanf(line, "SwapTotal: %lu", &val) == 1) {
            swap_total_kb = val;
        } else if (sscanf(line, "SwapFree: %lu", &val) == 1) {
            swap_free_kb = val;
        }
    }
    fclose(fp);

    unsigned long mem_used_kb = (mem_total_kb >= mem_avail_kb) ? (mem_total_kb - mem_avail_kb) : 0;
    unsigned long swap_used_kb = (swap_total_kb >= swap_free_kb) ? (swap_total_kb - swap_free_kb) : 0;

    out->mem_total_mb = mem_total_kb / 1024UL;
    out->mem_used_mb = mem_used_kb / 1024UL;
    out->mem_available_mb = mem_avail_kb / 1024UL;
    out->cached_mb = cached_kb / 1024UL;
    out->swap_total_mb = swap_total_kb / 1024UL;
    out->swap_used_mb = swap_used_kb / 1024UL;
}

/* Read the 1-minute load average from /proc/loadavg. */
static double read_load1(void) {
    FILE *fp = fopen("/proc/loadavg", "r");
    if (fp == NULL) {
        return 0.0;
    }

    double load1 = 0.0;
    if (fscanf(fp, "%lf", &load1) != 1) {
        load1 = 0.0;
    }
    fclose(fp);
    return load1;
}

/* Read PSI avg10 values from a /proc/pressure/ file, returning -1 if missing. */
static void read_psi_file(const char *path, double *some_out, double *full_out) {
    if (some_out != NULL) {
        *some_out = -1.0;
    }
    if (full_out != NULL) {
        *full_out = -1.0;
    }

    FILE *fp = fopen(path, "r");
    if (fp == NULL) {
        return;
    }

    char line[256];
    while (fgets(line, sizeof(line), fp) != NULL) {
        double val = -1.0;
        if (some_out != NULL && sscanf(line, "some avg10=%lf", &val) == 1) {
            *some_out = val;
        } else if (full_out != NULL && sscanf(line, "full avg10=%lf", &val) == 1) {
            *full_out = val;
        }
    }
    fclose(fp);
}

/* Read cumulative swap-in + swap-out page counts from /proc/vmstat and compute rate/sec. */
static double read_swap_io_rate(double elapsed_sec) {
    static int has_prev = 0;
    static unsigned long long prev_swap_pages = 0;

    FILE *fp = fopen("/proc/vmstat", "r");
    if (fp == NULL) {
        return 0.0;
    }

    unsigned long long pswpin = 0;
    unsigned long long pswpout = 0;
    char line[256];
    while (fgets(line, sizeof(line), fp) != NULL) {
        unsigned long long val = 0;
        if (sscanf(line, "pswpin %llu", &val) == 1) {
            pswpin = val;
        } else if (sscanf(line, "pswpout %llu", &val) == 1) {
            pswpout = val;
        }
    }
    fclose(fp);

    unsigned long long total_pages = pswpin + pswpout;
    double rate = 0.0;
    if (has_prev && elapsed_sec > 0.0 && total_pages >= prev_swap_pages) {
        rate = (double)(total_pages - prev_swap_pages) / elapsed_sec;
    }

    prev_swap_pages = total_pages;
    has_prev = 1;
    return rate;
}

void collect_system_stats(const Process *list, int n, double elapsed_sec, SystemStats *out) {
    if (out == NULL) {
        return;
    }

    memset(out, 0, sizeof(*out));
    out->timestamp = time(NULL);
    out->cpu_percent = read_system_cpu_percent();
    read_system_mem(out);
    out->load1 = read_load1();
    read_psi_file("/proc/pressure/cpu", &out->psi_cpu, NULL);
    read_psi_file("/proc/pressure/memory", &out->psi_mem, &out->psi_mem_full);
    read_psi_file("/proc/pressure/io", &out->psi_io, NULL);
    out->swap_pages_per_sec = read_swap_io_rate(elapsed_sec);

    /* Summarize process states and thread counts from the current snapshot. */
    if (list != NULL && n > 0) {
        out->procs = n;
        for (int i = 0; i < n; i++) {
            if (list[i].state == 'R') {
                out->running++;
            } else if (list[i].state == 'S') {
                out->sleeping++;
            } else if (list[i].state == 'Z') {
                out->zombies++;
            }
            out->threads += list[i].threads;
        }
    }
}
