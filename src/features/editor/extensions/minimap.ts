// 优化后的 minimap.ts
import { showMinimap } from "@replit/codemirror-minimap";
import { EditorState } from "@codemirror/state";

const createOptimizedMinimap = () => {
  const dom = document.createElement("div");
  dom.className = "minimap-container";
  
  // 使用 canvas 提升性能
  const canvas = document.createElement("canvas");
  canvas.className = "minimap-canvas";
  dom.appendChild(canvas);
  
  return { dom, canvas };
};

// 节流函数
const throttle = <T extends EditorState>(
  fn: (state: T) => void, 
  delay: number
): ((state: T) => void) => {
  let lastCall = 0;
  return (state: T) => {
    const now = Date.now();
    if (now - lastCall >= delay) {
      lastCall = now;
      fn(state);
    }
  };
};

export const minimap = () => [
  showMinimap.compute(["doc", "selection"], () => {
    let canvas: HTMLCanvasElement | null = null;
    let throttledRender: ((state: EditorState) => void) | null = null;
    
    return {
      create: () => {
        const { dom, canvas: minimapCanvas } = createOptimizedMinimap();
        canvas = minimapCanvas;
        
        throttledRender = throttle((state) => {
          renderMinimap(canvas!, state);
        }, 30);
        
        return { dom };
      },
      update: (update: { docChanged: boolean; state: EditorState }) => {
        if (throttledRender && update.docChanged) {
          throttledRender(update.state);
        }
      },
    };
  }),
];

const renderMinimap = (canvas: HTMLCanvasElement, state: EditorState) => {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  
  const { doc } = state;
  const lineCount = doc.lines;
  const charHeight = 2; // 缩放后的行高
  
  canvas.height = lineCount * charHeight;
  canvas.width = 120;
  
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  // 简化的语法高亮渲染
  for (let i = 0; i < lineCount; i++) {
    const line = doc.line(i + 1);
    const y = i * charHeight;
    
    // 根据内容类型设置颜色
    if (line.text.match(/^\s*\/\//)) {
      ctx.fillStyle = "#6a9955"; // 注释色
    } else if (line.text.match(/^\s*(const|let|var|function)/)) {
      ctx.fillStyle = "#c586c0"; // 关键字色
    } else {
      ctx.fillStyle = "#d4d4d4"; // 默认文本色
    }
    
    ctx.fillRect(0, y, canvas.width, charHeight);
  }
};
