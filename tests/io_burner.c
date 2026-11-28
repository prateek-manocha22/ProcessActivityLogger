/* Include headers for POSIX file I/O, fsync, malloc, timing, and unlink. */
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#define BLOCK_SIZE (4 * 1024 * 1024)

int main(void) {
    const char *path = "/tmp/io_burner.dat";

    /* Allocate and fill a 4 MB buffer so every write sends real data to disk. */
    unsigned char *buf = malloc(BLOCK_SIZE);
    if (buf == NULL) {
        fprintf(stderr, "Error: malloc failed for 4 MB block\n");
        return 1;
    }
    memset(buf, 0x5A, BLOCK_SIZE);

    int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0644);
    if (fd < 0) {
        perror("open");
        free(buf);
        return 1;
    }

    struct timespec start;
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &start);

    /* Write and fsync 4 MB blocks for ~20 seconds, rewinding periodically to limit file size. */
    int blocks_written = 0;
    while (1) {
        if (blocks_written > 0 && (blocks_written % 16) == 0) {
            lseek(fd, 0, SEEK_SET);
        }

        ssize_t n = write(fd, buf, BLOCK_SIZE);
        if (n < 0) {
            perror("write");
            break;
        }
        if (fsync(fd) != 0) {
            perror("fsync");
            break;
        }
        blocks_written++;

        clock_gettime(CLOCK_MONOTONIC, &now);
        if ((now.tv_sec - start.tv_sec) >= 20) {
            break;
        }
    }

    /* Close and delete the temporary file cleanly on exit. */
    close(fd);
    unlink(path);
    free(buf);

    printf("io_burner finished (%d blocks written)\n", blocks_written);
    return 0;
}
