# Contributing to Open Skydive

[简体中文](#简体中文)

A short reproduction, a translation fix or a test for a platform you use can all help. Please follow our [code of conduct](CODE_OF_CONDUCT.md).

## Where to start

- **Possible security or privacy vulnerability?** [Report it privately](SECURITY.md). This includes an action taken without approval or content captured outside the shared area.
- **Bug or accessibility barrier?** [Search existing issues](https://github.com/Valen-Team/open-skydive/issues) and [open a report](https://github.com/Valen-Team/open-skydive/issues/new/choose) if needed. Tell us whether you used the practice canvas or the real desktop, what you tried and what happened. A short example with fictional data is enough.
- **Feature idea?** Describe the task, the step that gets in your way and what success would look like. For changes to permissions, storage or desktop control, discussing the design first can save rework.
- **New platform, standalone client or major architectural change?** Open Skydive focuses on desktop apps. Describe the scope and design in an existing issue or [open a feature request](https://github.com/Valen-Team/open-skydive/issues/new?template=feature_request.yml). Wait for a maintainer to approve the proposal in that issue before submitting an implementation PR.

You can write in English or Chinese. Remove keys, tokens, personal details and private window contents before posting logs or screenshots.

## Sending a change

1. Fork the repository and create a branch from the latest `main`. Look for [related pull requests](https://github.com/Valen-Team/open-skydive/pulls) to avoid duplicating work.
2. Follow the [source setup](README.md#build) with Node.js 22.12+ and npm. Use the practice canvas or a disposable document for examples.
3. Keep the change focused. For a bug fix, add a regression case when practical. For example, “Meet tomorrow at 15:15 for 30 minutes” in Shanghai should produce a 15:15–15:45 event.
4. Run the checks that exercise your change. For a calendar change, try `node --test tests/calendar.test.mjs`. For a UI change, see [browser and desktop checks](docs/testing.md). For documentation, check the links and rendered text.
5. Open a pull request against `main`. Explain what changed, how you checked it and which platforms or devices you couldn't test. Mention any change to what the app reads, saves, sends or does before approval.

## 简体中文

复现问题、改进翻译、补充自己常用平台的测试，都是有价值的贡献。参与前请阅读[行为准则](CODE_OF_CONDUCT.md#简体中文)。

### 从哪里开始

- **可能涉及安全或隐私漏洞**，例如未经批准执行操作、截取共享区域外的内容，请[私下报告](SECURITY.md)。
- **遇到故障或无障碍使用困难**，请先[查找已有 Issue](https://github.com/Valen-Team/open-skydive/issues)。如果还没有人报告，可以[新建 Issue](https://github.com/Valen-Team/open-skydive/issues/new/choose)，说明使用的是练习画布还是真实桌面、操作步骤和实际结果。用虚构数据举一个简短的例子即可。
- **想提新功能**，请介绍你要完成的任务、卡在哪一步，以及希望得到什么结果。涉及权限、存储或桌面控制的改动，建议先讨论设计，减少返工。
- **想支持新平台、开发独立客户端或大幅调整架构**，请先在已有 Issue 中说明改动范围和设计方案，或[新建功能建议](https://github.com/Valen-Team/open-skydive/issues/new?template=feature_request.yml)。Open Skydive 目前聚焦桌面应用。请等维护者在该 Issue 中明确同意方案后，再提交实现 PR。

中英文都可以。公开日志或截图前，请移除密钥、令牌、个人信息和其他窗口的私密内容。

### 提交改动

1. Fork 仓库，从最新的 `main` 创建分支。先看一下[相关 PR](https://github.com/Valen-Team/open-skydive/pulls)，避免重复开发。
2. 准备 Node.js 22.12 或更新版本及 npm，按[源码运行说明](README.zh-CN.md#build)启动项目。示例请使用练习画布或临时文档。
3. 每个 PR 聚焦一个问题。修复故障时尽量补充回归用例。例如，在上海时区输入“明天下午3点15分开会30分钟”，预期日程应为 15:15–15:45。
4. 按改动选择检查。日历相关改动可运行 `node --test tests/calendar.test.mjs`。界面改动可参考[浏览器和桌面测试](docs/testing.md)。文档改动请检查链接和渲染效果。
5. 向 `main` 提交 PR，写明改动、验证结果和未覆盖的平台或设备。如果改动影响读取、保存、发送的数据或批准前的行为，请说明具体差异。
