# 弦准 · 在线吉他调音器

一个专业、私密的浏览器吉他调音器。通过 Web Audio API 在本地分析麦克风声音，自动识别音高并显示音分偏差。

**在线体验：** [打开弦准](https://star-drift-arcade.jiangmeichuan119.chatgpt.site)

## 功能

- 麦克风实时音高识别
- 自动识别音名与八度
- ±50 音分模拟指针与偏高/偏低提示
- 标准六弦 `E A D G B E` 锁定调音
- 六根琴弦参考音播放
- A4 频率校准（432–448 Hz）
- 输入电平检测与移动端适配
- 音频只在当前设备处理，不录音、不上传

## 本地运行

需要 Node.js `>=22.13.0`。

```bash
npm install
npm run dev
```

打开终端显示的本地地址，点击“开启麦克风”并允许浏览器使用麦克风。

## 构建

```bash
npm run build
```

## 技术栈

- React 19
- TypeScript
- vinext / Vite
- Web Audio API
- Cloudflare Workers-compatible build

## 隐私

音高分析完全在浏览器内完成。应用不会录音，也不会将任何音频上传到服务器。
