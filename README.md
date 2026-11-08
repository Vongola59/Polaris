# Polaris

Polaris 是一个基于 AI 的智能代码开发平台，让开发者能够通过自然语言对话来创建、编辑和管理项目代码。它集成了强大的 AI 助手、实时预览和 GitHub 集成功能，为开发者提供前所未有的编码体验。

## 核心特性

### 🤖 AI 驱动的代码开发
Polaris 内置了强大的 AI 编程助手，基于 Inngest Agent Kit 框架构建，支持多种 AI 模型提供商。

**核心功能：**
- 通过自然语言对话与 AI 助手协作
- AI 可以自动创建、修改、删除文件和文件夹
- 支持多种编程语言的代码编辑和生成
- 智能理解项目上下文，提供精准的代码建议


### 📁 项目管理
- **新建项目**：快速创建项目，支持自定义名称
- **导入 GitHub**：支持公开/私有仓库，实时显示进度
- **项目列表**：方便管理和切换多个项目
- **项目设置**：自定义安装命令和开发命令

### 💻 强大的代码编辑器
基于 CodeMirror 6 构建，提供专业的编码体验。

**支持的语言**：JavaScript/TypeScript、CSS/SCSS、HTML、Python、JSON、Markdown 等

**核心功能**：语法高亮、智能补全、搜索替换、多光标编辑、代码折叠、缩进标记、迷你地图、深色主题

### 🔧 文件操作
- **文件管理**：创建、读取、编辑、重命名、删除文件和文件夹
- **文件浏览器**：树形结构显示、拖拽排序、快速搜索
- **文件类型**：支持文本文件和二进制文件

### 🚀 实时预览
使用 WebContainer API 在浏览器内运行项目。

**功能特性**：实时预览、自动热重载、内置终端、完整的 Node.js 环境

**预览流程**：构建文件树 → 挂载 WebContainer → 执行安装命令 → 启动开发服务器 → 显示预览

**预览状态**：idle（空闲）、booting（启动中）、installing（安装中）、running（运行中）、error（错误）

### 📤 GitHub 集成
完整的 GitHub 集成，让项目管理更加便捷。

**导入功能：**
- 从 GitHub 导入任意仓库
- 支持公开和私有仓库
- 需要 GitHub OAuth 认证
- 支持取消导入

**导出功能：**
- 将项目导出到 GitHub
- 创建新仓库或推送到现有仓库
- 支持公开和私有仓库
- 自动提交所有文件
- 完整的 Git 历史记录
- 支持取消导出

**权限要求：**
- 公开仓库：需要 `public_repo` 权限
- 私有仓库：需要 `repo` 权限

**OAuth 认证：**
- 使用 Clerk 进行 GitHub OAuth
- 安全的令牌管理
- 权限范围验证

### 💬 智能对话
强大的对话系统，让与 AI 的交互更加自然。

**核心功能**：保存对话历史、自动生成标题、多轮对话、上下文感知

**消息状态**：处理中（processing）、已完成（completed）、已取消（cancelled）

**取消功能**：支持取消正在处理的消息，防止资源浪费

**对话历史**：显示最近 10 条消息作为上下文，帮助 AI 理解讨论

### 🎨 现代化 UI
基于 shadcn/ui 和 Radix UI 构建的现代化界面。

**特性**：响应式设计、深色/浅色主题切换、流畅动画、直观交互、无障碍支持

**组件**：按钮、输入框、对话框、下拉菜单、提示框、标签页、折叠面板、面包屑、徽章等

## 技术栈

### 前端技术
- **框架**: Next.js 16.1.1（App Router 架构）
- **UI 库**: React 19.2.3
- **语言**: TypeScript 5
- **样式**: Tailwind CSS 4
- **组件库**: 
  - Radix UI（无障碍组件基础）
  - shadcn/ui（现代化 UI 组件）
- **代码编辑器**: CodeMirror 6
  - 多语言支持扩展
  - 自定义主题
  - 语法高亮
  - 代码补全
- **状态管理**: Zustand 5

### AI 集成
- **AI 框架**: Inngest Agent Kit 0.13.2
  - 多智能体协作
  - 工具调用系统
  - 网络路由
- **AI 模型**: 
  - 阿里云百炼（DashScope OpenAI 兼容模式，默认 `qwen-plus`）
  - Anthropic Claude（@ai-sdk/anthropic）
  - Google Gemini（@ai-sdk/google）
  - OpenAI GPT（@ai-sdk/openai）
- **网络爬取**: Firecrawl (@mendable/firecrawl-js)
  - 网页内容提取
  - Markdown 格式转换
  - 多 URL 批量处理

### 后端技术
- **数据库**: Convex 1.31.2
  - 实时数据同步
  - 自动 API 生成
  - 内置认证
  - 文件存储
- **认证**: Clerk 6.36.5
  - GitHub OAuth 集成
  - 用户会话管理
  - 多租户支持
- **任务队列**: Inngest 3.49.3
  - 异步任务处理
  - 工作流编排
  - 错误重试机制
  - 事件驱动架构

### 开发工具
- **包管理器**: pnpm（工作区支持）
- **类型检查**: TypeScript 5
- **容器化**: WebContainer API 1.6.1
  - 浏览器内 Node.js 环境
  - 文件系统模拟
  - 进程管理

### 构建和部署
- **构建工具**: Next.js 内置
- **优化**: 
  - 自动代码分割
  - 图片优化
  - 字体优化
  - CSS 优化
- **部署**: Vercel（推荐）
  - 自动部署
  - 边缘网络
  - 预渲染支持

## 快速开始

### 环境要求
- **Node.js**: 20.0.0 或更高版本
- **pnpm**: 8.0.0 或更高版本（推荐使用最新版本）
- **Git**: 用于版本控制（可选）
- **浏览器**: Chrome 或 Edge 的最新版本，不太推荐 Safari 预览时不兼容

### 安装依赖
```bash
# 克隆仓库（如果从 Git 克隆）
git clone <repository-url>
cd polaris

# 安装所有依赖
pnpm install
```

### 配置环境变量
创建 `.env.local` 文件并配置以下环境变量：

```env
# Convex 配置
# 获取方式：在 Convex 控制台创建项目后，在 Settings > API Keys 中获取
POLARIS_CONVEX_INTERNAL_KEY=your_convex_internal_key_here

# Clerk 认证配置
# 获取方式：在 Clerk Dashboard 创建应用后获取
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_your_publishable_key_here
CLERK_SECRET_KEY=sk_test_your_secret_key_here

# 阿里云百炼（DashScope）AI 配置
# 获取方式：https://bailian.console.aliyun.com/ 开通后创建 API-KEY
DASHSCOPE_API_KEY=

# 可选：覆盖默认模型（默认 qwen-plus）
# BAILIAN_MODEL=qwen-plus
# 可选：覆盖兼容模式 endpoint
# BAILIAN_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1

# Sentry 监控配置（可选，用于生产环境错误追踪）
# 获取方式：在 Sentry Dashboard 创建项目后获取
NEXT_PUBLIC_SENTRY_DSN=your_sentry_dsn_here
SENTRY_AUTH_TOKEN=your_sentry_auth_token_here

# GitHub 配置（可选，用于开发环境测试）
# 允许不安全的 GitHub TLS 连接（仅开发环境）
ALLOW_INSECURE_GITHUB_TLS=false

# Inngest 配置（可选，用于自定义 Inngest 实例）
INNGEST_EVENT_KEY=your_inngest_event_key_here
INNGEST_SIGNING_KEY=your_inngest_signing_key_here
```

### Convex 设置
```bash
# 登录 Convex
npx convex login

# 初始化 Convex 项目（如果还没有）
npx convex dev

# 部署到 Convex
npx convex deploy
```

### 启动开发服务器
```bash
# 启动 Next.js 开发服务器
pnpm dev
```

访问 [http://localhost:3000](http://localhost:3000) 查看应用。

### 构建生产版本
```bash
# 构建应用
pnpm build

# 启动生产服务器
pnpm start
```

### 验证安装
运行以下命令确保所有依赖正确安装：

```bash
# 检查 Node.js 版本
node --version

# 检查 pnpm 版本
pnpm --version

# 运行代码规范检查
pnpm lint

# 运行类型检查
pnpm build
```

## 项目结构

```
polaris/
├── src/
│   ├── app/                    # Next.js 应用路由
│   │   ├── api/               # API 路由
│   │   ├── projects/          # 项目页面
│   │   └── layout.tsx         # 根布局
│   ├── components/            # UI 组件
│   │   ├── ai-elements/       # AI 相关组件
│   │   └── ui/               # 基础 UI 组件
│   ├── features/             # 功能模块
│   │   ├── auth/             # 认证功能
│   │   ├── conversations/    # 对话功能
│   │   ├── editor/           # 代码编辑器
│   │   ├── preview/          # 项目预览
│   │   └── projects/         # 项目管理
│   ├── hooks/                # 自定义 Hooks
│   ├── lib/                  # 工具函数
│   └── types/                # 类型定义
├── convex/                   # Convex 后端
│   ├── schema.ts            # 数据库架构
│   ├── auth.ts              # 认证逻辑
│   ├── conversations.ts     # 对话管理
│   ├── files.ts             # 文件管理
│   └── projects.ts          # 项目管理
└── public/                   # 静态资源
```

## 快捷键

- `⌘/Ctrl + K` - 打开项目命令面板
- `⌘/Ctrl + I` - 打开导入 GitHub 仓库对话框
- `⌘/Ctrl + J` - 打开新建项目对话框


