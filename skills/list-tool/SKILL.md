---
name: list-tool
description: Read and change tasks in the user's List tool to-do app (清单/待办/任务) through its local data file — list, add, reschedule, complete, organize or bulk-plan tasks.
---

# List tool 待办助手

List tool 是一个离线优先的待办软件。全部数据存在一个普通 JSON 文件 `清单数据.json` 里（Windows 默认在 `文档\List tool\`，安卓在 `Documents/List tool/`）。这个技能通过命令行工具 `scripts/listtool.mjs` 读写这个文件。

List tool 正在运行时会立刻收下你的修改；没运行时，下次打开再合并。合并规则是“每条记录谁新用谁”。合并进来的修改会照常同步到用户的 OneDrive 或坚果云。

## 什么时候用

用户提到自己的待办、清单、任务、今天要做什么、截止日期、提醒，或者要把一份计划（周计划、论文进度、备课安排）拆成任务放进 List tool 时，都用这个技能。

## 先找到工具和数据文件

1. 工具在这个技能文件夹的 `scripts/listtool.mjs`，需要 Node 18 或更高版本。List tool 电脑版会自动把这个技能放在数据文件夹里（默认 `文档\List tool\AI技能\list-tool\`）。如果技能文件夹里没有脚本，就到用户的 list-tool 源码里找 `skills/list-tool/scripts/listtool.mjs`。
2. 运行 `node <脚本> info`，确认能找到数据文件。它会自动查找：
   - 环境变量 `LISTTOOL_FILE` 或 `LISTTOOL_DIR`；
   - 脚本所在位置往上三层的文件夹（技能放在数据文件夹里时，就是数据文件本身）；
   - List tool 电脑端设置里改过的数据文件夹；
   - `~/Documents/List tool`、`~/文档/List tool`，以及 OneDrive 里的“文档”。
3. 找不到时，请用户打开 List tool → 设置 → 数据，看文件位置，然后加 `--file "<路径>"`。如果你运行在虚拟机或沙盒里，路径就是那个文件夹挂载进来的位置。
4. 如果提示“旧格式”，请用户用新版 List tool 打开一次，它会自动升级文件。

## 命令速查

总是加 `--json` 读取结果，比文字输出更可靠。完整说明见 `node <脚本> help`。

```bash
node listtool.mjs info --json
node listtool.mjs lists --json
node listtool.mjs tasks --today --json              # 今天视图（含今天到期、已过期）
node listtool.mjs tasks --list 科研 --json
node listtool.mjs tasks --overdue --json
node listtool.mjs tasks --search 论文 --all --json
node listtool.mjs show <id> --json

node listtool.mjs add "交组会报告" --list 科研 --due 2026-12-01 --remind "2026-12-01 15:00" --important
node listtool.mjs edit <id> --due tomorrow --note "先改图 3"
node listtool.mjs done <id> <id2>
node listtool.mjs rm <id>
node listtool.mjs add-list "考研课" --color orange
node listtool.mjs batch plan.json        # 或通过 stdin：... | node listtool.mjs batch -
```

字段写法：
- 日期 `--due`：`YYYY-MM-DD`、`today`、`tomorrow`、`+3`（3 天后）、`none`（清除）。
- 提醒 `--remind`：`"YYYY-MM-DD HH:MM"`（本地时间）或 `none`。
- 重复 `--repeat`：`daily`、`weekdays`、`weekly`、`weekly:1,3,5`（0=周日）、`monthly`、`yearly`、`none`。
- `--today true|false` 放进或移出“今天”；`--important true|false` 标记。
- `--steps "步骤1;步骤2"` 整体替换步骤，`--add-step` 追加一步。
- `--list` 接受清单名称或 id；加 `--create-list` 时，清单不存在就新建。
- 清单颜色：`pink red orange yellow lime green teal cyan blue indigo purple gray` 或 `#rrggbb`。

任务 id 可以只写前几位，只要能唯一确定一个任务。

## 批量操作

拆计划、一次加很多任务、整理清单时，写一个 JSON 数组，一次用 `batch` 执行。这样文件只写一次，失败时会指出是第几项。

```json
[
  {"op": "add-list", "title": "论文第三章", "color": "blue"},
  {"op": "add", "title": "整理 contig 分类结果", "list": "论文第三章", "due": "2026-12-03"},
  {"op": "add", "title": "画图 3-2", "list": "论文第三章", "due": "2026-12-05", "steps": ["导出数据", "配色", "导出 PDF"]},
  {"op": "edit", "id": "a1b2c3", "due": "+7"},
  {"op": "done", "id": "d4e5f6"}
]
```

在 batch 里，`steps` 可以写成数组，`id` 可以写成数组（用于 done、undone、rm）。

## 工作规则

- 先读后改。修改前用 `tasks` 或 `show` 拿到真实 id，不要凭标题猜。
- 删除任务、删除清单（`rm-list` 会连带删除其中所有任务）、一次改动很多条之前，先列出将要改动的内容，等用户确认。不确定效果时用 `--dry-run` 预览。
- 日期按用户本地日期理解：“下周一”“月底”这类说法由你换算成 `YYYY-MM-DD` 再传入。
- 完成重复任务时，工具会和 App 一样自动生成下一次，不要自己再加。
- 改完用一两句话告诉用户改了什么（几条、哪个清单、哪些日期），不要把整份 JSON 贴给用户。

## 没有 Node 时：直接编辑数据文件

只有在无法运行脚本时才这样做，并严格遵守以下格式：

- 顶层：`{"app":"qingdan","format":2,"groups":[],"lists":[],"tasks":[],"settings":{...},"deleted":[]}`，保留不认识的字段。
- 任务：`id`（20 位随机字母数字）、`listId`、`title`、`completed`、`completedAt`（毫秒或 null）、`important`、`myDay`（放进今天的日期或 null）、`dueDate`（`YYYY-MM-DD` 或 null）、`reminder`（毫秒时间戳或 null）、`repeat`（`{"freq":"daily|weekly|monthly|yearly","interval":1,"weekdays":[1,3]}` 或 null）、`steps`（`[{"id","title","completed"}]`）、`note`、`order`、`createdAt`、`updatedAt`。
- 清单：`id`、`title`、`color`、`emoji`、`order`、`sortBy`、`groupId`、`updatedAt`。`id` 为 `inbox` 的是内置的“收集箱”，不能删。
- 每条新增或修改的记录，都要把 `updatedAt` 设成当前毫秒时间戳，并且大于它原来的值。不更新 `updatedAt` 的修改会被 App 忽略。
- 删除：从 `tasks` 或 `lists` 里移除这条记录，再往 `deleted` 里加 `{"id":"...","type":"task|list","updatedAt":<当前毫秒>}`。只移除不加墓碑，会被 App 当成“没改过”，下次又写回来。
- 先写到临时文件，再重命名覆盖，避免 App 读到写了一半的文件。
