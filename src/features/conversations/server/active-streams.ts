/**
 * 同一 Node 进程内的活动流表。
 *
 * 用途：用户点「停止」时，除了把消息标成 cancelled，还要真正 abort 掉
 * 服务端正在跑的 streamText —— 否则模型会继续调用工具、继续写文件。
 *
 * 局限：Serverless 多实例下，取消请求可能落到另一个实例，拿不到这个
 * controller。单实例部署（本地 / 单容器）是可靠的；多实例需要把取消
 * 信号放到 Convex 之类的共享存储里，再由 stopWhen 轮询。
 */
const globalStore = globalThis as typeof globalThis & {
  __polarisActiveStreams?: Map<string, AbortController>;
};

globalStore.__polarisActiveStreams ??= new Map();

export const activeStreams = globalStore.__polarisActiveStreams;