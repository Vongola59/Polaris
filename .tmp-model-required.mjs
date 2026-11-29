import fs from "node:fs";
import { generateText, tool, stepCountIs } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { z } from "zod";

const env = Object.fromEntries(fs.readFileSync(".env.local","utf8").split("\n").filter(l=>l.includes("=")&&!l.trim().startsWith("#")).map(l=>{const i=l.indexOf("=");return [l.slice(0,i).trim(),l.slice(i+1).trim().replace(/^["']|["']$/g,"")];}));
const provider = createOpenAI({ apiKey: env.DASHSCOPE_API_KEY, baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1" });
const WRITE = new Set(["createFile"]);

for (const name of ["qwen3.8-max", "qwen3.7-max", "deepseek-v4.1-flash", "qwen-plus"]) {
  const started = Date.now();
  try {
    const result = await generateText({
      model: provider.chat(name),
      prompt: "先调用 listFiles 查看项目，然后调用 createFile 创建 src/components/RedButton.js，内容是一个红色按钮 React 组件。",
      tools: {
        listFiles: tool({ description: "List project files.", inputSchema: z.object({}), execute: async () => JSON.stringify([{ id: "1", name: "App.js", type: "file" }]) }),
        createFile: tool({ description: "Create a file. Call this to actually create it.", inputSchema: z.object({ name: z.string(), content: z.string() }), execute: async ({ name }) => `created ${name}` }),
      },
      stopWhen: stepCountIs(8),
      prepareStep: ({ stepNumber, steps }) => {
        const hasWrite = steps.some(s => s.toolResults.some(r => WRITE.has(r.toolName) && !String(r.output ?? "").startsWith("Error")));
        if (hasWrite || stepNumber >= 5) return {};
        return { toolChoice: "required" };
      },
      temperature: 0.2,
    });
    console.log(name, `${Date.now()-started}ms`, "calls=", result.toolCalls.length, JSON.stringify(result.toolCalls.map(c=>c.toolName)), "text=", JSON.stringify(result.text.slice(0,80)));
  } catch (e) {
    console.log(name, `${Date.now()-started}ms`, "ERROR", String(e.message).slice(0,160));
  }
}
