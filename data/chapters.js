window.OS_BANK = {
  meta: {
    name: "内核 KERNEL/OS",
    subtitle: "操作系统刷题系统",
    edition: "2026 · 22 份课堂课件 + 4 套学习通作业",
    version: 1
  },
  chapters: [
    { id: 1, name: "操作系统引论", en: "INTRODUCTION", short: "引论", lectures: "第 1 讲", blurb: "OS 的目标、发展、基本特征、运行环境与微内核结构", tone: "lime" },
    { id: 2, name: "进程的描述与控制", en: "PROCESSES", short: "进程", lectures: "第 2–5 讲", blurb: "进程状态、控制原语、同步互斥、经典问题、通信与线程", tone: "blue" },
    { id: 3, name: "处理机调度与死锁", en: "SCHEDULING", short: "调度", lectures: "第 6–8 讲", blurb: "三级调度、典型调度算法、死锁预防/避免/检测", tone: "orange" },
    { id: 4, name: "存储器管理", en: "MEMORY", short: "内存", lectures: "第 10–11 讲", blurb: "装入链接、连续分配、分页分段、地址变换与快表", tone: "cyan" },
    { id: 5, name: "虚拟存储器", en: "VIRTUAL MEMORY", short: "虚存", lectures: "第 12–13 讲", blurb: "局部性、请求分页、置换算法、抖动与工作集", tone: "pink" },
    { id: 6, name: "输入输出系统", en: "I/O SYSTEMS", short: "I/O", lectures: "第 15–16 讲", blurb: "I/O 层次、中断/DMA、SPOOLing、缓冲、磁盘调度", tone: "gold" },
    { id: 7, name: "文件管理", en: "FILE SYSTEMS", short: "文件", lectures: "第 17–20 讲", blurb: "文件操作、目录、inode、硬软链接、保护与 VFS", tone: "green" },
    { id: 8, name: "磁盘存储器的管理", en: "DISK STORAGE", short: "磁盘", lectures: "第 19–20 讲", blurb: "连续/链接/索引分配、空闲空间管理、RAID 与性能", tone: "slate" }
  ],
  questions: []
};
