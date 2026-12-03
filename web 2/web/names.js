/* Friendly display names and plain-language descriptions for common Linux processes. */

const NAMES_TABLE = {
  systemd:              { title: "System Manager",           description: "The init process (PID 1). Starts, monitors, and stops all system services." },
  "systemd-journald":   { title: "Journal Daemon",           description: "Collects and stores log messages from the kernel, services, and apps." },
  "systemd-logind":     { title: "Login Manager",            description: "Tracks user sessions and manages seat, screen, and power state." },
  "systemd-resolved":   { title: "DNS Resolver",             description: "Answers DNS queries for apps and caches results to speed up lookups." },
  "systemd-timesyncd":  { title: "Time Sync Daemon",         description: "Keeps the system clock accurate by syncing with internet time servers." },
  "systemd-udevd":      { title: "Device Manager",           description: "Listens for new hardware, creates device files, and loads drivers." },
  "systemd-networkd":   { title: "Network Manager",          description: "Configures network interfaces using systemd .network files." },
  sshd:                 { title: "SSH Server",               description: "Accepts incoming encrypted remote shell connections over SSH." },
  bash:                 { title: "Bash Shell",               description: "An interactive command-line shell for running programs and scripts." },
  sh:                   { title: "POSIX Shell",              description: "A minimal POSIX-compatible command interpreter." },
  python3:              { title: "Python 3",                 description: "The Python 3 interpreter running a script or interactive session." },
  cron:                 { title: "Cron Scheduler",           description: "Runs scheduled commands and scripts at specified times." },
  "dbus-daemon":        { title: "D-Bus Daemon",             description: "Message bus that lets system services talk to each other." },
  snapd:                { title: "Snap Store Daemon",        description: "Manages installation, updates, and sandboxing of Snap packages." },
  multipathd:           { title: "Multipath Daemon",         description: "Manages multiple paths to storage devices for redundancy." },
  "unattended-upgr":    { title: "Auto Updater",             description: "Automatically downloads and installs security updates in the background." },
  agetty:               { title: "Terminal Login",           description: "Opens a login prompt on a virtual or serial terminal." },
  rsyslogd:             { title: "Syslog Daemon",            description: "Collects system log messages and writes them to files." },
  polkitd:              { title: "Policy Kit Daemon",        description: "Controls which users are allowed to perform privileged actions." },
  ModemManager:         { title: "Modem Manager",            description: "Manages mobile broadband modem devices and connections." },
  "networkd-dispatcher":{ title: "Network Dispatcher",      description: "Runs scripts when the network interface state changes." },
  udisksd:              { title: "Disk Manager",             description: "Provides a D-Bus interface for querying and managing storage devices." },
  "cloud-init":         { title: "Cloud Init",               description: "Initialises cloud VM instances on first boot using cloud metadata." },
  login:                { title: "Login",                    description: "Authenticates a user at the console and starts their session." },
  sudo:                 { title: "Sudo",                     description: "Runs a single command with elevated (root) privileges." },
  ps:                   { title: "Process Status",           description: "Lists currently running processes from /proc." },
  top:                  { title: "Process Monitor",          description: "Interactive tool that shows processes sorted by CPU or memory usage." },
  htop:                 { title: "Process Monitor (htop)",   description: "An enhanced interactive process viewer with mouse support." },
  ls:                   { title: "List Files",               description: "Lists files and directories in the shell." },
  sleep:                { title: "Sleep",                    description: "Pauses execution for a specified number of seconds." },
  make:                 { title: "Build Tool",               description: "Builds programs by running commands described in a Makefile." },
  gcc:                  { title: "C Compiler",               description: "Compiles C and C++ source files into executable programs." },
  git:                  { title: "Git",                      description: "Distributed version control system for tracking code changes." },
  curl:                 { title: "cURL",                     description: "Transfers data to or from a server using URLs." },
  wget:                 { title: "Wget",                     description: "Downloads files from web servers." },
  rsync:                { title: "rsync",                    description: "Efficiently copies and syncs files locally or over a network." },
  find:                 { title: "Find",                     description: "Searches for files in a directory tree matching given criteria." },
  grep:                 { title: "Grep",                     description: "Searches text input for lines matching a pattern." },
  cat:                  { title: "Cat",                      description: "Concatenates and prints file contents to standard output." },
  tail:                 { title: "Tail",                     description: "Prints the last N lines of a file; useful for log tailing." },
  "python3-m-http.serv":{ title: "HTTP Server",             description: "Python built-in HTTP server serving static files." },
  nginx:                { title: "Nginx Web Server",         description: "High-performance HTTP server and reverse proxy." },
  apache2:              { title: "Apache Web Server",        description: "Popular HTTP server used to serve web pages." },
  postgres:             { title: "PostgreSQL",               description: "Relational database server process." },
  mysql:                { title: "MySQL",                    description: "Relational database server process." },
  redis:                { title: "Redis",                    description: "In-memory key-value store and cache server." },
  "node":               { title: "Node.js",                 description: "JavaScript runtime for running server-side scripts." },
  "psimon":             { title: "PSI Monitor",             description: "Kernel tool that monitors system pressure stall information." },
  "sshfs":              { title: "SSHFS",                   description: "Mounts a remote filesystem over SSH as a local directory." },
  "sd-pam":             { title: "User Session Helper",    description: "PAM security module helper process for user sessions." },
  "(sd-pam)":           { title: "User Session Helper",    description: "PAM security module helper process for user sessions." },
  kthreadd:             { title: "Kernel Thread Manager",   description: "Creates and manages all kernel threads (always PID 2)." },
  watchdogd:            { title: "Watchdog Daemon",         description: "Resets the system if it hangs or becomes unresponsive." },
  kswapd0:              { title: "Swap Manager",             description: "Moves unused memory pages to swap space to free up RAM." },
  khugepaged:           { title: "Huge Page Manager",        description: "Merges small memory pages into larger ones to improve performance." },
  ksmd:                 { title: "Kernel Samepage Merger",   description: "Deduplicates identical memory pages to save RAM." },
  /* Our own programs. */
  logger:               { title: "Process Logger",          description: "This app — reads /proc every second and records process activity." },
  viewer:               { title: "Log Viewer",              description: "CLI tool for reading events, alerts, live, and system CSV logs." },
  cpu_burner:           { title: "CPU Burner (test)",       description: "Test program that runs a busy loop to simulate high CPU load." },
  mem_hog:              { title: "Memory Hog (test)",       description: "Test program that allocates 300 MB of RAM to trigger memory alerts." },
  io_burner:            { title: "I/O Burner (test)",       description: "Test program that writes 4 MB blocks to disk rapidly to generate I/O." },
  make_zombie:          { title: "Zombie Maker (test)",     description: "Test program that creates a zombie child process for 60 seconds." },
  burst_spawner:        { title: "Burst Spawner (test)",    description: "Test program that rapidly forks 40 children to trigger a fork storm alert." },
};

/* Prefix rules for kernel thread families that have dynamic name suffixes. */
const PREFIX_RULES = [
  { prefix: "kworker/",    title: "Kernel Worker Thread",        description: "Runs deferred kernel work items from an internal work queue." },
  { prefix: "ksoftirqd/",  title: "Kernel Soft-IRQ Handler",     description: "Processes software interrupts that were deferred from hardware IRQ handlers." },
  { prefix: "rcu_",        title: "Kernel RCU Cleanup",          description: "Performs Read-Copy-Update memory reclamation to free old kernel data safely." },
  { prefix: "migration/",  title: "Kernel CPU Task Mover",       description: "Moves runnable threads between CPU cores to balance load." },
  { prefix: "cpuhp/",      title: "Kernel CPU Hotplug",          description: "Handles tasks when a CPU core is brought online or taken offline." },
  { prefix: "idle_inject/", title: "Idle Injector",              description: "Injects idle time into a CPU to enforce power or thermal limits." },
  { prefix: "jbd2/",        title: "Journal Block Driver",       description: "Manages the ext4 filesystem journal for crash-safe writes." },
  { prefix: "kcompactd",    title: "Memory Compactor",           description: "Compacts fragmented memory to satisfy large allocation requests." },
  { prefix: "pool_workqueue",title: "Work Queue Pool Manager",   description: "Manages per-CPU pools of worker threads for kernel work queues." },
];

/**
 * Return { title, description } for a raw Linux process name.
 * Exact matches first, then prefix rules, then a sensible fallback.
 */
function friendlyName(raw, pid) {
  if (!raw) return { title: raw, description: "No description yet." };
  if (raw === "systemd") {
    if (String(pid) === "1") {
      return NAMES_TABLE.systemd;
    }
    return {
      title: "User Service Manager",
      description: "Linux starts one copy for each logged-in user to run that user's background services."
    };
  }
  if (NAMES_TABLE[raw]) return NAMES_TABLE[raw];
  for (const rule of PREFIX_RULES) {
    if (raw.startsWith(rule.prefix)) {
      /* Handle the nested object case for one-off prefixes. */
      if (rule.title && typeof rule.title === "object") {
        return rule.title;
      }
      return { title: rule.title, description: rule.description };
    }
  }
  return { title: raw, description: "No description yet." };
}
