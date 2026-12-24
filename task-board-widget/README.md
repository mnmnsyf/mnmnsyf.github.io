# 任务板小组件的界面

桌面小组件每次打开（之后每 3 小时）会来这里看 `ui/manifest.json` 的版本号。
比它手上的新，就把 `files` 里列的文件下载下来换上，不用重新安装。

- 只放界面代码，不放任何任务内容。
- 改界面时把 `manifest.json` 的 `version` 加 1。
- 新界面如果 20 秒内没启动成功，小组件会自动退回上一版。

## shell/

The widget's shell (core.js and helpers). Widgets from v1.11.0 download it when `manifest.json` has a higher version.
The manifest is signed; the widget's loader only accepts a shell whose signature and file hashes check out.
To ship a shell change: edit these files, then re-sign with the private key kept outside this repo.
