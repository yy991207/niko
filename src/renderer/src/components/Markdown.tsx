import type { ReactElement } from "react";
import { Streamdown } from "streamdown";
import "streamdown/styles.css";
import { cn } from "@renderer/lib/utils";

interface Props {
  text: string;
  className?: string;
}

// 聊天消息与资料库文档预览统一使用 shadcn AI Elements 推荐的 Streamdown 渲染 Markdown
export default function Markdown({ text, className }: Props): ReactElement {
  return (
    <div
      className={cn(
        "min-w-0 text-sm leading-relaxed text-foreground",
        // 行内代码与链接默认不换行，长路径/长 URL 会把容器撑出横向滚动，这里允许任意位置断行；
        // 代码块自身带 overflow-x-auto，不受影响
        '[&_[data-streamdown="inline-code"]]:[overflow-wrap:anywhere]',
        '[&_[data-streamdown="link"]]:[overflow-wrap:anywhere]',
        className,
      )}
    >
      <Streamdown>{text}</Streamdown>
    </div>
  );
}
