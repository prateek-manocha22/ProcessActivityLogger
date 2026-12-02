<h1 align="center">Process Activity Logger</h1>

<p align="center">
  <b>A Linux process monitor written in C, with a terminal viewer and live web dashboards.</b><br>
  See what starts, what stops and what slows your system down, recorded with the time and explained in plain words.
</p>

<p align="center">
  Operating Systems mini project &nbsp;|&nbsp; Written in C &nbsp;|&nbsp; Runs on Linux
</p>

---

## Contents

1. [About the project](#1-about-the-project)
2. [Quick start (copy and paste)](#2-quick-start-copy-and-paste)
3. [The problem statement](#3-the-problem-statement)
4. [Features](#4-features)
5. [Extra features beyond the problem statement](#5-extra-features-beyond-the-problem-statement)
6. [System design](#6-system-design)
7. [Tech stack](#7-tech-stack)
8. [Project structure](#8-project-structure)
9. [The dashboards](#9-the-dashboards)
10. [Alerts reference](#10-alerts-reference)
11. [One-time setup](#11-one-time-setup)
12. [Demo and test commands](#12-demo-and-test-commands)
13. [What we learnt (OS topics)](#13-what-we-learnt-os-topics)
14. [Problems we hit and how we fixed them](#14-problems-we-hit-and-how-we-fixed-them)
15. [Known limitations](#15-known-limitations)
16. [Troubleshooting](#16-troubleshooting)
17. [Working as a team](#17-working-as-a-team)
18. [Team and acknowledgements](#18-team-and-acknowledgements)

---

## 1. About the project

A Linux computer runs hundreds of programs (processes) at any moment. New ones start, old ones finish, and some change what they are doing. Normally nobody records this, so when something strange happens you cannot look back and see what happened.

**Process Activity Logger** checks the system every second, notices what changed, and writes it into a timestamped log. It also keeps live copies of the process list and the system health, and raises an alert when something looks wrong (a zombie, a runaway program, a memory hog, a burst of new processes).

Everything is read straight from the Linux kernel through the `/proc` filesystem. There are no external libraries in the C code.

You can look at the result in two ways:

* In the terminal, with the `viewer` program
* In the browser, with five dashboards (Live Processes, Event Log, Notifications, Kernel & System, Performance)

<!-- Add screenshots here after the frontend is finished:
![Home](docs/screenshots/home.png)
![Live Processes](docs/screenshots/live.png)
![Notifications](docs/screenshots/notifications.png)
![Performance](docs/screenshots/performance.png)
-->

---

## 2. Quick start (copy and paste)

> The logger reads `/proc`, which only exists on Linux. On a Mac we run it inside a small Linux virtual machine (Multipass, VM name `osdev`). First time? Do the [one-time setup](#11-one-time-setup).

Open **three Terminal tabs** on your Mac. In each one, run the first two lines.

**Tab 1: the logger**

```bash
multipass shell osdev
cd ProcessActivityLogger
make
./build/logger -c 60 -m 200 -b 30
```

**Tab 2: the web server**

```bash
multipass shell osdev
cd ProcessActivityLogger
make serve
```

**Browser:** open

```
http://192.168.252.2:8000/web/index.html
```

If it does not open, run `multipass list` on your Mac and use the IPv4 address it shows. Then click **Start Engine**, or open any dashboard from the three-line menu at the top right.

**Tab 3: make some activity**

```bash
multipass shell osdev
cd ProcessActivityLogger

sleep 30 &                       # a quiet process: STARTED, then TERMINATED after 30 s
./build/tests/cpu_burner &       # uses a whole CPU: HIGH_CPU alert, CPU_BOUND label
./build/tests/mem_hog &          # holds about 300 MB of RAM: HIGH_MEMORY alert
./build/tests/io_burner &        # writes to disk: IO_BOUND label
./build/tests/make_zombie &      # creates a zombie for 60 s: ZOMBIE alert
./build/tests/burst_spawner      # starts about 47 processes at once: FORK_STORM alert
```

**Look at the results in the terminal**

```bash
./build/viewer alerts
./build/viewer events --kind USER --last 15
./build/viewer live --sort cpu --top 10
./build/viewer system
```

**Stop everything**

```bash
# Tab 1 and Tab 2: press Ctrl+C
pkill cpu_burner; pkill mem_hog; pkill io_burner; pkill yes      # Tab 3, if still running
exit                                                              # leave the VM
```

What the logger options mean:

| Option | Meaning | Default |
|---|---|---|
| `-i N` | check every N seconds | 1 |
| `-c N` | HIGH_CPU alert above N percent | 80 |
| `-m N` | HIGH_MEMORY alert above N MB | 500 |
| `-b N` | FORK_STORM alert when N processes start in one check | 30 |
| `-f N` | THRASHING alert above N major page faults per second | 200 |
| `-w NAME` | mark processes called NAME as watched (up to 8, repeatable) | none |
| `-s` | log every state change (very noisy) | off |
| `-h` | help | |

The demo uses `-c 60 -m 200 -b 30` so the test programs trigger their alerts easily.

If your copy has the helper script `run.sh`, then `./run.sh start`, `./run.sh demo` and `./run.sh stop` do the same steps from the Mac.

---

## 3. The problem statement

> A Linux system continuously creates and terminates processes, but users may not have an easy way to track these activities. Develop a Linux-based application that periodically monitors running processes and maintains a log containing the process ID, process name, process state, start/termination information, and timestamp. The system should allow users to view the recorded process activities.
>
> **Expected outcome:** A process monitoring and logging application that helps users understand the Linux process lifecycle.

How each requirement is met:

| Requirement | How we do it |
|---|---|
| Periodically monitor running processes | The logger takes a snapshot of `/proc` every second |
| Process ID, name, state | Read from `/proc/<pid>/stat` |
| Start and termination information | Compare two snapshots: a new process is STARTED, a missing one is TERMINATED (with its lifetime) |
| Timestamp | Every event and alert is written with a local date and time |
| Let users view the recorded activity | A terminal viewer and five web dashboards |
| Help users understand the process lifecycle | Lifecycle view, parent and child tree, plain-word states, zombie and orphan alerts |

---

## 4. Features

**Monitoring**

* Reads every process from `/proc` once per second (changeable with `-i`)
* Records PID, parent PID, name, state, owner, threads, priority, nice value, CPU %, memory (RSS), start time and disk read and write speed
* Detects STARTED, TERMINATED and STATE_CHANGED events, and records how long a process lived
* Labels each process as a user process, a system service or a kernel thread

**Alerts**

* ZOMBIE, HIGH_CPU, HIGH_MEMORY, FORK_STORM, THRASHING, MEMORY_PRESSURE and CPU_PRESSURE (see [Alerts reference](#10-alerts-reference))
* Alerts are grouped and rate limited, so one burst gives one card with a count, not 40 messages

**Viewing**

* Terminal viewer with filters for events, alerts, live processes and system health
* Five web dashboards with search, sorting, filters, a tree view, charts and a notification centre
* Light and dark theme, and a home page with a menu to every dashboard

---

## 5. Extra features beyond the problem statement

Status: **Done** means it is in the code and tested. **In progress** means a teammate is finishing it. **Future** means it is an idea we have not built.

### 5.1 Monitoring and data

| Feature | Status |
|---|---|
| Richer data than required: parent, owner, threads, priority, nice, CPU %, memory, start time | Done |
| CPU % from two snapshots (CPU time is read twice, like an odometer, and the difference gives the speed) | Done |
| Process lifetime recorded on every TERMINATED event | Done |
| Kind of process: USER, SYSTEM or KERNEL (kernel threads are the children of `kthreadd`, PID 2) | Done |
| Workload label per process: CPU_BOUND, IO_BOUND, ACTIVE or IDLE (changes only after 3 checks in a row, so it does not flicker) | Done |
| Disk read and write speed per process | Done |
| Whole-system health samples: CPU %, memory, swap, load average, pressure, process counts | Done |
| History of the last 600 system samples, used by the charts | Done |
| Pressure data (PSI): how long programs were stalled waiting for CPU, memory or disk | Done |
| Watchlist: mark processes by name with `-w` | Done |
| Start times based on the uptime clock, so they do not jump when the clock is corrected | Done |
| Quiet event log: state changes are only logged for Zombie and Stopped (use `-s` for everything) | Done |
| Start-up baseline: processes that already existed are not logged as STARTED | Done |

### 5.2 Alerts and notifications

| Feature | Status |
|---|---|
| Notification centre with severity (WARNING, CRITICAL) and a category | Done |
| Zombie and orphan story: zombie detection with its parent named in the message | Done |
| High CPU, high memory, fork storm (a burst of new processes) | Done |
| Thrashing (major page faults and swapping) | Done |
| Memory pressure and CPU pressure alerts | Done |
| Alert grouping with a count, 60 second cool-down and once-per-episode rules | Done |
| Unread count on the bell and a toast for new critical alerts | Done |
| Notifications as a grid of cards with a detail pop-up | In progress |

### 5.3 Dashboards

| Feature | Status |
|---|---|
| Five dashboards: Live Processes, Event Log, Notifications, Kernel & System, Performance | Done |
| Scope buttons: My Processes, System Services, Kernel Threads, All | Done |
| Flat view and tree view (parent and child) | Done |
| Friendly app names, for example `sshd` becomes SSH Server (60+ names and prefix rules) | Done |
| Lifecycle view: one row per process life, from start to end | Done |
| Calm updates: Pause button, scroll position kept, no flicker | Done |
| Performance page with pressure gauges, CPU, memory and swap charts, top 10 lists | Done |
| Home page with the logo, a Start Engine button, a three-line menu and a light and dark theme | Done |
| The new theme applied to all five dashboards | In progress |
| Process states written as full words (Running, Sleeping, Disk wait, Zombie ...) | In progress |
| Identical rows grouped into one ("Sleep x40") | In progress |
| Time range buttons on the charts (1 min, 5 min, 10 min, All) | In progress |
| Direct links to each dashboard (`dashboard.html#performance`) | In progress |

### 5.4 Tools and engineering

| Feature | Status |
|---|---|
| Terminal viewer (`events`, `alerts`, `live`, `system`) with filters | Done |
| Five test programs that create real zombies, CPU load, memory load, disk load and fork storms | Done |
| Safe file writing: data is written to a temporary file and then renamed, so a reader never sees half a file | Done |
| Log files are rotated when they pass 5 MB | Done |
| Clean shutdown on Ctrl+C | Done |
| Errors are handled everywhere (a process can disappear while we read it) | Done |
| Makefile with `make`, `make run`, `make serve`, `make clean` | Done |
| Frontend handoff guide and sample data so a teammate can work without Linux | Done |

### 5.5 Ideas for the future

These came up while planning and are **not built yet**:

* File contention: warn when two processes have the same file open for writing (reading `/proc/<pid>/fd`)
* Exit codes of finished processes and real-time events from the kernel instead of polling (netlink process connector)
* Orphan alert: a process that has been adopted by process 1
* A central dashboard that collects data from many machines (an agent on each one)
* A macOS version (different system calls, since macOS has no `/proc`)
* Run the logger as a `systemd` service so it starts at boot
* Export the log as CSV or JSON from the dashboard
* A process detail page with its parent, children and history
* A settings page in the browser to change the alert limits
* Show the machine name in the dashboard header
* A "most active programs" report
* Password protection and HTTPS for the web server

---

## 6. System design

### 6.1 Big picture

```
                    Linux kernel
   (/proc/<pid>/stat, statm, io   /proc/stat, meminfo, loadavg,
    vmstat, uptime, pressure/*)
                        |
                        v
        +------------------------------------+
        |        build/logger  (C)           |
        |                                    |
        |  snapshot --> detector --> alerts  |
        |      |           |          |      |
        |  sysinfo     workload    logwriter |
        |  sysstats                          |
        |              main loop             |
        +----------------+-------------------+
                         |
                         v
     logs/live.csv   logs/events.csv   logs/alerts.csv   logs/system.csv
            |                                   |
            v                                   v
   build/viewer (terminal)        python3 -m http.server 8000
                                                |
                                                v
                                web dashboards in the browser
```

The C program does all the operating system work. The web side only reads the CSV files and draws them. Python is used only as a file server and holds no logic.

### 6.2 The monitor loop

1. Take a baseline snapshot of all processes and write `live.csv`. Nothing is logged yet.
2. Wait for the interval (1 second by default).
3. Take a new snapshot and measure how many real seconds passed.
4. Compute CPU % for every process from the change in CPU time.
5. Compare the old and the new snapshot to find STARTED, TERMINATED and STATE_CHANGED events.
6. Write the events to `events.csv`.
7. Check the alert rules and write alerts to `alerts.csv`.
8. Collect system health and write `system.csv`; work out the workload labels.
9. Rewrite `live.csv`. The new snapshot becomes the old one. Go back to step 2.

Ctrl+C sets a flag, the loop ends cleanly and the memory is freed.

### 6.3 The modules

| File | Job |
|---|---|
| `logger/snapshot.c` | Reads `/proc` and returns every process as a `Process` record |
| `logger/sysinfo.c` | Clock helpers: ticks per second, uptime, start time to real time, total memory |
| `logger/detector.c` | Compares two snapshots, produces events, computes CPU % |
| `logger/logwriter.c` | Writes the CSV files safely, with timestamps and log rotation |
| `logger/alerts.c` | Decides which differences deserve an alert, with cool-downs |
| `logger/sysstats.c` | Whole-system numbers: CPU, memory, swap, load, pressure, process counts |
| `logger/workload.c` | Labels processes CPU_BOUND, IO_BOUND, ACTIVE or IDLE |
| `logger/main.c` | Options, signal handling and the monitor loop |
| `cli/viewer.c` | The terminal viewer |
| `tests/*.c` | Test programs that create the situations we want to detect |

### 6.4 Why we made these choices

* **Two snapshots.** One snapshot cannot show change. Comparing two gives events, and the change in CPU time between them gives CPU %.
* **Identity is PID plus start time.** Linux reuses PID numbers, so a PID alone is not unique. It is like order number 17 at lunch and order number 17 at dinner.
* **Polling.** Checking every second is simple and works on any Linux. Its weak spot is that a process that starts and ends between two checks is never seen.
* **Handle the race.** A process can end between the moment we list `/proc` and the moment we open its file. Then `fopen` fails. That is normal, so the code skips it quietly.
* **Atomic writes.** `live.csv` and `system.csv` are written to a temporary file and renamed, so the browser never reads a half-written file.
* **CSV files instead of a database.** No extra library is needed in C, and any tool can read them.
* **A Linux VM instead of Docker.** We tried Docker first, but a container only shows its own processes and added setup problems. A real Linux VM shows a full system and is simpler to explain.

### 6.5 Data files

All files are in `logs/` and are created by the logger.

| File | When it is written | Columns |
|---|---|---|
| `live.csv` | Rewritten every check | `pid,ppid,name,user,state,cpu_percent,rss_kb,threads,priority,nice,start_time,kind,workload,io_read_kbps,io_write_kbps` |
| `events.csv` | One line added per event | `timestamp,event,pid,ppid,name,state,old_state,user,kind,threads,rss_kb,start_time,lifetime_sec,watched` |
| `alerts.csv` | One line added per alert | `timestamp,severity,category,pid,name,count,message` |
| `system.csv` | Rewritten every check (last 600 samples) | `timestamp,cpu_percent,mem_total_mb,mem_used_mb,mem_available_mb,cached_mb,swap_total_mb,swap_used_mb,load1,psi_cpu,psi_mem,psi_mem_full,psi_io,procs,running,sleeping,zombies,threads` |

Rules for the data: timestamps look like `2026-12-01 14:32:08` in local time, fields never contain commas, and `-1` in a `psi_*` column means "not available".

How a process is classified (`kind`): `KERNEL` if its PID or its parent's PID is 2, `USER` if its owner ID is 1000 or higher, otherwise `SYSTEM`.

### 6.6 The web side

* `index.html`: the home page (logo, Start Engine, menu, project description)
* `dashboard.html`: the five dashboards, switched with tabs or with the menu (`#live`, `#events`, `#notifications`, `#system`, `#performance`)
* `theme.css` and `theme.js`: the shared look (dark and light), the theme button and the menu
* `app.js`, `charts.js`, `names.js`: the dashboard logic, the charts drawn as plain SVG, and the friendly name table
* The page reads the CSV files with `fetch` every 2 seconds and only redraws when the data changed
* The green or red status dot compares the age of `live.csv` with the server clock

---

## 7. Tech stack

* Core language: C (`gcc -std=gnu11 -Wall -Wextra -g`), standard library and Linux system calls only
* Data source: the Linux `/proc` filesystem
* Storage: CSV files in `logs/`
* Terminal viewer: C
* Web dashboard: plain HTML, CSS and JavaScript, with charts drawn as SVG (no libraries, works offline)
* File server: `python3 -m http.server 8000`
* Build tool: `make`
* Environment: Ubuntu 24.04 Linux in a Multipass VM named `osdev` (on Windows use WSL2, on Linux run natively)
* Version control: Git and GitHub
* Editor: Antigravity and VS Code

---

## 8. Project structure

```
ProcessActivityLogger/
  Makefile                 build rules: make, make run, make serve, make clean
  README.md                this file
  logger/
    main.c                 options, signals, the monitor loop
    snapshot.c / .h        read all processes from /proc
    sysinfo.c / .h         clock and memory helpers
    detector.c / .h        events and CPU %
    logwriter.c / .h       safe CSV writing and rotation
    alerts.c / .h          alert rules
    sysstats.c / .h        system health and pressure
    workload.c / .h        CPU_BOUND / IO_BOUND labels
  cli/
    viewer.c               terminal viewer
  tests/
    make_zombie.c          makes a zombie
    cpu_burner.c           uses a CPU for about 20 s
    mem_hog.c              holds about 300 MB for about 30 s
    io_burner.c            writes to disk for about 20 s
    burst_spawner.c        starts about 47 short processes
  web/
    index.html             home page
    dashboard.html         the five dashboards
    style.css, app.js, charts.js, names.js
    theme.css, theme.js    shared theme and menu
    assets/logo.png
  logs/                    CSV files created while the logger runs
  docs/
    FRONTEND_HANDOFF.md    guide for the frontend work
    sample-logs/           real sample data for working without Linux
  build/                   compiled programs (created by make, not in Git)
```

---

## 9. The dashboards

| Dashboard | What it shows | Good to know |
|---|---|---|
| **Live Processes** | Every process right now: name, PID, parent, owner, state, workload, CPU %, memory, threads, priority, nice, start time | Scope buttons (My Processes, System Services, Kernel Threads, All), search, sorting, flat and tree view |
| **Event Log** | What started, ended or changed, with times and lifetimes | Lifecycle view (one row per process) and Raw view; filters; click a PID to see its whole life |
| **Notifications** | Only important alerts (WARNING and CRITICAL) | Never shows simple "a process started" messages |
| **Kernel & System** | What the kernel and the system services are doing in the background | Explains kernel threads and groups them into families |
| **Performance** | CPU, memory, swap, load, and the pressure gauges, with history charts | A quiet system shows 0% pressure, and that is correct |

Words used in the tables:

* **Workload**: what a process is doing. CPU_BOUND uses 50% CPU or more. IO_BOUND waits on the disk or moves 1 MB per second or more. ACTIVE does moderate work. IDLE uses under 1% CPU and no disk
* **Mem MB**: the real RAM a process holds right now (RSS)
* **Pri**: the priority the scheduler uses, which is 20 plus the nice value for normal processes
* **Nice**: politeness from -20 to 19. A higher number means "after you"
* **Thrd**: the number of threads inside the process

---

## 10. Alerts reference

| Category | Severity | Fires when | Meaning | Test with |
|---|---|---|---|---|
| ZOMBIE | Warning | A process has state Z | It finished, but its parent has not collected the result | `make_zombie` |
| HIGH_CPU | Warning | CPU is at or above the `-c` limit for 2 checks in a row | A program is hogging the CPU | `cpu_burner` |
| HIGH_MEMORY | Warning | Memory (RSS) is at or above the `-m` limit | A program holds a lot of RAM | `mem_hog` |
| FORK_STORM | Critical | `-b` or more new processes start in one check (kernel threads excluded) | A runaway script or a fork bomb | `burst_spawner` |
| THRASHING | Warning, or Critical for the whole system | A process makes many major page faults (above `-f` per second), or the system swaps 100 or more pages per second | The machine spends more time moving memory to and from the disk than doing work | `stress-ng --vm` |
| MEMORY_PRESSURE | Warning at 10%, Critical at 30% | Programs are stalled waiting for memory | RAM is running short | `stress-ng --vm` |
| CPU_PRESSURE | Warning at 50% | Programs are stalled waiting for a CPU turn | More programs want the CPU than there are CPUs | `stress-ng --cpu 4` |

Rules that keep the alerts calm:

* The same category and name is not alerted again within 60 seconds
* Several alerts of the same kind in one check are merged into one card with a count
* HIGH_CPU and HIGH_MEMORY fire once per episode, and again only after the value has dropped below the limit

---

## 11. One-time setup

### On a Mac (Apple Silicon or Intel)

```bash
# 1. Install Multipass
brew install --cask multipass

# 2. Create the Linux machine
multipass launch 24.04 --name osdev --cpus 2 --memory 2G --disk 10G

# 3. Get the project on your Mac and go into the folder
git clone https://github.com/prateek-manocha22/ProcessActivityLogger.git
cd ProcessActivityLogger

# 4. Share the folder with the VM
multipass mount "$(pwd)" osdev:/home/ubuntu/ProcessActivityLogger

# 5. Install the compiler inside the VM
multipass exec osdev -- bash -c "sudo apt update && sudo apt install -y build-essential"

# 6. Check it
multipass exec osdev -- bash -c "cd ~/ProcessActivityLogger && make && ls build"
```

Use `git` on your Mac, and run, build and test inside the VM. The two share the same folder.

### On Windows

Install WSL2 with Ubuntu, clone the repository inside Ubuntu, run `sudo apt install -y build-essential`, then follow the same Quick start. `http://localhost:8000/web/index.html` works from the Windows browser.

### On Linux

Install `build-essential`, then follow the Quick start. Use `http://localhost:8000/web/index.html`.

### Optional: stress tests

These put load on the whole machine so the Performance page has something to show. Install once:

```bash
sudo apt install -y stress-ng
sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
```

The swap file is a safety net so the memory test cannot crash the VM.

---

## 12. Demo and test commands

### 12.1 The demo programs

Run these in Tab 3 with the logger started as `./build/logger -c 60 -m 200 -b 30`. Wait about 3 seconds after each one: the workload label needs 3 checks and the CPU alert needs 2.

| Command | What you should see | What it teaches |
|---|---|---|
| `sleep 30 &` | STARTED, then TERMINATED after 30 s with its lifetime | The basic life of a process |
| `./build/tests/cpu_burner &` | CPU_BOUND label and a HIGH_CPU alert | Using a lot of CPU time |
| `./build/tests/mem_hog &` | A HIGH_MEMORY alert (about 301 MB) | Memory use is separate from CPU use |
| `./build/tests/io_burner &` | IO_BOUND label | Waiting on the disk instead of using the CPU |
| `./build/tests/make_zombie &` | A process in state Zombie, a ZOMBIE alert, and it disappears after 60 s | Zombies and adoption by process 1 |
| `./build/tests/burst_spawner` | A critical FORK_STORM alert | A burst of new processes |

Check the zombie yourself:

```bash
ps -eo pid,ppid,stat,comm | grep make_zombie
```

### 12.2 Real processes of your own

```bash
yes > /dev/null &                          # uses a whole CPU; stop it with: pkill yes
nice -n 15 yes > /dev/null &               # the same, but polite: Nice 15, Pri 35
python3 -c "b = b'x'*(250*1024*1024); import time; time.sleep(40)" &    # holds about 250 MB
dd if=/dev/zero of=/tmp/big.dat bs=1M count=500 oflag=dsync; rm /tmp/big.dat    # disk work
find / -type f > /dev/null 2>&1 &          # walks the whole disk
nano /tmp/notes.txt                        # a real interactive program
```

### 12.3 Signals

```bash
yes > /dev/null &
kill -STOP $!        # pause it: the state becomes Stopped
kill -CONT $!        # resume it
kill $!              # end it: a TERMINATED event appears
```

### 12.4 Stress tests (the whole system)

Run one at a time and watch the Performance page:

```bash
stress-ng --cpu 4 --timeout 30s                                   # CPU pressure rises
stress-ng --iomix 2 --timeout 30s                                 # disk pressure may rise
stress-ng --vm 1 --vm-bytes 80% --vm-keep --timeout 30s          # swap and memory pressure rise
```

The memory test can make the VM slow for about 30 seconds. If it freezes, run `multipass restart osdev` on your Mac.

### 12.5 Explore /proc by hand

```bash
ls /proc | head
sleep 300 &
cat /proc/$!/status | head -8
echo "my shell PID: $$"                   # equals the PPid of sleep: bash is the parent
cat /proc/$!/stat
cat /proc/pressure/cpu
ps -ef --forest | tail -15                # the parent and child tree
```

---

## 13. What we learnt (OS topics)

This section is our own learning from building the project.

### Processes

* **Program and process.** A program is a file on disk (a recipe in a book). A process is that program running right now (the dish being cooked). One program can run as many processes, each with its own PID.
* **Parent and child.** Every process has a parent (PPID). A new process is created in two steps: `fork` copies the parent, then `exec` loads a new program into the copy. Everything leads back to PID 1 (`systemd`), so the processes form a tree.
* **Kernel threads.** Processes started by the kernel itself, like `ksoftirqd` and `rcu_preempt`. Their parent is process 2 (`kthreadd`). They are the manager's own helpers and use no memory of their own.
* **Threads.** Workers inside one process that share its memory, like waiters in one restaurant.

### Process states

* **R, Running:** using the CPU or waiting in line for its turn
* **S, Sleeping:** waiting for something (a timer, a key press). Most processes are here most of the time
* **D, Disk wait (uninterruptible sleep):** waiting for the disk or network and cannot be interrupted. Even `kill -9` does nothing until the wait ends
* **I, Idle:** a kernel worker with nothing to do
* **T, Stopped:** paused, for example with Ctrl+Z
* **Z, Zombie:** finished, but the parent has not collected the result yet

### Zombies and orphans

* A **zombie** has already finished, but its parent has not called `wait()` to read its exit note. It uses no CPU and no memory, only a small entry in the kernel's process table. You cannot `kill` it, because it is already dead. It goes away when the parent calls `wait()` or when the parent ends. If zombies pile up they use up PID numbers.
* An **orphan** is a running process whose parent ended first. It is not left alone: process 1 adopts it.
* In our test, `make_zombie` created a child that ended instantly. The parent slept for 60 seconds without collecting it. When the parent ended, process 1 adopted the zombie and cleaned it up, and both rows ended at the same second.

### The kernel and /proc

* The **kernel** is the manager of the computer: it decides who gets the CPU, who gets memory and who can touch the disk. The operating system also includes the shell, the system tools and the libraries that run on top of the kernel.
* Normal programs cannot look into the kernel's private notes. **/proc** is the notice board the kernel puts outside its office, with one page for every process. It looks like a folder with files, but nothing is stored on disk: when you read a file, the kernel writes the answer at that moment.
* `ps`, `top` and our logger are all just readers of that notice board.
* Useful files: `/proc/<pid>/stat` (one line of numbers), `/proc/<pid>/status` (readable version), `/proc/<pid>/statm` (memory), `/proc/<pid>/io` (disk), `/proc/stat`, `/proc/meminfo`, `/proc/loadavg`, `/proc/pressure/*`.
* In `stat`, field 1 is the PID, field 2 the name in brackets, field 3 the state, field 4 the parent PID, and field 22 the start time.

### CPU, scheduling and priority

* The CPU runs one process at a time on each core and switches between them very fast. The part of the kernel that chooses who runs next is the **scheduler**.
* The kernel keeps a counter of CPU time per process, in ticks: `utime` (time running its own code) plus `stime` (time the kernel worked for it).
* **CPU % is a speed, not a reading.** The counter is the odometer. We read it twice and divide the difference by the seconds that passed. That is why the logger needs two snapshots.
* **Nice** goes from -20 to 19. A higher number means the process is more polite and lets others go first. **Priority** is the number the scheduler actually uses (20 plus nice for normal processes).

### Memory

* **RSS** is the real RAM a process holds right now. The kernel reports it in pages (usually 4 KB each), so we multiply by the page size.
* A process feels like it has lots of private memory, but real RAM is handed out only when it is used.
* **Swap** is disk space used as extra memory. A **major page fault** means the kernel had to fetch data from the disk instead of RAM. Many major faults plus heavy swapping is **thrashing**.
* CPU use and memory use are different: `cpu_burner` uses a whole CPU but almost no RAM, and `mem_hog` is the opposite.

### CPU-bound and I/O-bound

* A **CPU-bound** process spends its time computing and wants the CPU all the time.
* An **I/O-bound** process spends its time waiting for the disk or network. It has low CPU use, often shows state D, and moves a lot of data.

### Pressure

* **Pressure (PSI)** measures how long programs were stalled **waiting**, not how busy the machine is. Waiting for a CPU, for memory or for the disk are measured separately.
* One busy program on 2 CPUs never waits, so CPU pressure stays 0. Four busy programs on 2 CPUs make some wait, so pressure rises.
* A quiet machine shows 0% pressure. That is correct, not a bug.

### Reliability

* **Race condition.** Many things happen at once and the system can change under your feet. A process can end between the moment we list `/proc` and the moment we open its file, so reading it fails. That is a normal event, and our code must handle it quietly. (There is a smaller race too: we read a process's files a few microseconds apart, so the numbers can be slightly out of step.)
* **PID reuse.** Linux hands an old PID to a new process after the old one ends. So the identity of a process is its PID plus its start time.
* **Polling.** Checking again and again is simple, but a process that starts and ends between two checks is never seen. A real tool could use kernel notifications instead.

### Signals

* A **signal** is a message sent to a process. `SIGSTOP` pauses it, `SIGCONT` resumes it, `SIGTERM` asks it to end politely, and `SIGKILL` ends it by force.

### Systems and tools

* **Two kernels, two process lists.** A Linux VM inside a Mac has its own kernel and its own PIDs. Our tracker sees only the kernel it runs on. A PID like 598 on the Mac and PID 598 in Linux are unrelated. From the Mac, the whole VM is just one program.
* **Docker, in short.** An image is a blueprint and a container is a running copy of it, like a class and an object. A container only sees its own processes, which is why we chose a VM for this project.
* **Git and GitHub.** `git` manages the code and its history. `gh` (GitHub CLI) talks to GitHub itself, such as logging in. Run git commands on the Mac, not inside the VM.
* **Make.** A Makefile saves us from typing long compiler commands: we just run `make`.
* **C practice.** Reading folders and files (`opendir`, `readdir`, `fopen`, `fgets`), parsing text (`sscanf`, `strrchr`), checking every return value, and freeing memory.
* **Working with AI tools.** We wrote clear prompts for Antigravity, batched many tasks into one prompt, and checked the results against real commands like `ps`.

---

## 14. Problems we hit and how we fixed them

| Problem | Cause | Fix |
|---|---|---|
| `git push` failed with an authentication error | We ran git inside the Docker container, which has no GitHub login | Run git on the Mac, and log in with `gh auth login` |
| `docker compose exec` stopped working | A Docker Desktop problem plus extra complexity | Dropped Docker and used a Multipass VM |
| `zsh: exec format error: ./build/logger` | We ran a Linux program on the Mac | Run `make` and the logger only inside the VM |
| The VM folder was empty after mounting | The project was in a protected Mac folder, and the mount was set up too early | Mount again after the VM is running, and allow Multipass in Full Disk Access |
| Start times jumped by minutes | They were calculated from the boot time, which depends on the wall clock that gets corrected | Use the uptime clock instead, which only moves forward |
| 600 alerts and a flooded dashboard | The `-w sleep` watch option created an alert for every `sleep`, and 40 sleeps made 40 alerts | `-w` now only marks a process, alerts are grouped with a count, and state changes are logged only for Zombie and Stopped |
| The dashboard looked like it showed the Mac's processes | It opens in a Mac browser, but it monitors the Linux VM | Added a note in the dashboard header |
| Pressure showed 0% | Nothing was waiting on an idle machine | That is correct. Use the stress tests to see it move |

---

## 15. Known limitations

* **Polling misses very short processes.** A process that starts and ends between two checks is never seen.
* **Linux only.** The logger needs `/proc`. On macOS or Windows it runs inside a Linux VM or WSL2 and sees only that Linux system.
* **No exit codes.** With polling we cannot know how a process ended, only that it is gone.
* **The browser cannot start the logger.** A web page is not allowed to run programs, so Start Engine only opens the dashboard.
* **The web server has no password.** Anyone on the same network can see every process. Do not put it on the open internet.
* **The VM address is private.** It only works from the host computer.
* **CSV files, not a database.** Simple, but not built for very long histories. Files are rotated at 5 MB.
* **Some fields need rights.** Disk numbers of other users' processes can be unreadable for a normal user, and are shown as 0.

---

## 16. Troubleshooting

| What you see | What to do |
|---|---|
| `exec format error` | You ran it on the Mac. Open a VM tab with `multipass shell osdev` |
| The VM tab will not open | `multipass list`. If it says Stopped, run `multipass start osdev` |
| The shared folder is empty inside the VM | `multipass umount osdev`, then run the mount command again |
| The page does not open | Run `multipass list` and use the IP it shows. Check that `make serve` is running |
| The dot says "Logger is not running" | Start the logger in Tab 1, then check that `ls -l logs` shows `live.csv` updating |
| The page looks old or blank | Hard refresh with Cmd + Shift + R |
| Port 8000 is busy | `pkill -f http.server`, then `make serve` again |
| Alerts do not appear | Start the logger with the demo limits: `./build/logger -c 60 -m 200 -b 30` |
| Pressure is always 0% | It is real on a quiet system. Run a stress test |
| After Start Engine, I cannot find the way back | Use the browser Back button or open `index.html` again. The dashboard page gets the menu and a Home link when the frontend redesign is merged |
| `git push` asks for a password | Run git on the Mac, not inside the VM, and use `gh auth login` |

---

## 17. Working as a team

* Use **Git on the Mac**, build and run **inside the VM**
* Work on a branch, not directly on `main`: `git checkout -b my-branch`
* Push the branch and open a pull request, then someone else reviews and merges it
* Do not edit a file that a teammate is working on without telling them
* The frontend work has its own guide with the setup, rules and checklist: [docs/FRONTEND_HANDOFF.md](docs/FRONTEND_HANDOFF.md)
* Real sample data for working without Linux is in `docs/sample-logs/`

Adding a teammate on GitHub: open the repository, then **Settings**, **Collaborators**, **Add people**, enter their GitHub username, and they accept the invitation.

---

## 18. Team and acknowledgements

| Name | Role |
|---|---|
| Prateek Manocha | Core logger in C, system design |
| (add name) | (add role) |
| (add name) | (add role) |

* Course: Operating Systems
* Guide: (add your teacher's name)
* Built with the help of AI tools (Claude and Antigravity) for explanations and code generation. We tested every feature against real Linux commands such as `ps`, `top` and `/proc`.
