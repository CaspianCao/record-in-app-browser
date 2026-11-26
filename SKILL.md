---
name: record-in-app-browser
description: 在 Codex 桌面版内置浏览器中后台录制指定网页或视频播放画面，并导出可验证的 MP4。用于要求只捕获内置浏览器标签页、保留网页渲染效果，或避免抢占用户鼠标、键盘和前台窗口的录屏任务。
---

# 在 Codex 内置浏览器录屏

1. 使用 Computer Use 的 `cua_repl` 和 `iab`（`@Browser`）。用 `visible: false` 创建任务专用标签页，打开用户指定页面。确认浏览器的 `visibility.get()` 为 `false`。操作保持在这个标签页内。
2. 通过页面控件准备要录制的状态。视频至少要有足够的剩余播放时间，并确认画质、播放进度和播放速率。录播放器时优先用网页全屏。需要高清尺寸时可临时设置视口，录制结束后恢复。用户只要求画面时保持静音。
3. 在浏览器运行时读取 `capabilities/tab/cdp` 和 `confirmations` 文档，再取得标签页的 `cdp` 能力。如果开发者权限尚未启用，请用户在 **Settings → Browser → Developer mode → Enable full CDP access** 开启，并按应用提示批准目标网站的 CDP 请求。先用 `Page.getFrameTree` 验证目标来源和连接。原生录制接口不可用时，报告具体错误。
4. 在同一个 `cua_repl` 中，以文件 URL 动态导入 [scripts/record-tab.mjs](scripts/record-tab.mjs)，把当前标签页的 CDP 句柄传给 `recordTab`。用用户指定的绝对输出路径，默认可放在工作区。工具超时至少预留录制时间外的 30 秒。

   ```js
   const { pathToFileURL } = await import('node:url');
   const { recordTab } = await import(pathToFileURL(scriptPath).href);
   const result = await recordTab(cdp, outputPath, {
     seconds: 60,
     maxWidth: 1920,
     maxHeight: 1080,
     frameRate: 30
   });
   nodeRepl.write(result);
   ```

   `scriptPath` 和 `outputPath` 都是实际本机绝对路径。`seconds` 控制录制计时，成片媒体时长以解码结果为准。停止命令超时时，脚本会尝试从开始命令返回的句柄读取已完成的视频流。等待到停止阶段再读取，提早读取在实测环境中返回过 `Read failed`。
5. 用现有的媒体检查工具（例如 FFmpeg/ffprobe 或 PyAV）检查可解码性、实际时长、分辨率和有效帧率，并抽看开头、中段、结尾的画面。视频内容应随时间推进，无整段黑屏、静止或加载遮挡。按用户要求判断时长误差。如果要求至少 60 秒而成片略短，在仍有足够内容的前提下留少量启动余量重录，再测实际时长。
6. 结束后恢复本次临时视口，关闭任务专用标签页。交付本地 MP4，说明实际时长、分辨率、是否含音轨及可见性检查结果。

实测基线是在隐藏的内置标签页打开 B 站首页、进入视频并使用网页全屏。浏览器原生输出了约一分钟的 1920×1080 MP4。该流程依赖目标 Codex 版本的原生 CDP 录制接口。
