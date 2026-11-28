/* Include headers needed for sysconf, file reading, and time calculation. */
#include <stdio.h>
#include <unistd.h>

#include "sysinfo.h"

long get_ticks_per_sec(void) {
    /* Query the kernel tick rate and fall back to 100 Hz if unavailable. */
    long ticks = sysconf(_SC_CLK_TCK);
    if (ticks <= 0) {
        return 100;
    }
    return ticks;
}

time_t ticks_to_epoch(unsigned long long t) {
    /* Read system uptime in seconds from /proc/uptime to compute process start epoch. */
    FILE *fp = fopen("/proc/uptime", "r");
    if (fp == NULL) {
        return 0;
    }

    double uptime = 0.0;
    int ok = fscanf(fp, "%lf", &uptime);
    fclose(fp);
    if (ok != 1) {
        return 0;
    }

    /* Subtract process age (uptime - start_seconds) from current wall-clock time. */
    long tps = get_ticks_per_sec();
    double age = uptime - ((double)t / (double)tps);
    return time(NULL) - (time_t)age;
}

unsigned long get_total_mem_kb(void) {
    /* Open /proc/meminfo and search for the MemTotal line in kilobytes. */
    FILE *fp = fopen("/proc/meminfo", "r");
    if (fp == NULL) {
        return 0;
    }

    char line[256];
    unsigned long mem_kb = 0;
    while (fgets(line, sizeof(line), fp) != NULL) {
        if (sscanf(line, "MemTotal: %lu", &mem_kb) == 1) {
            break;
        }
    }

    fclose(fp);
    return mem_kb;
}
