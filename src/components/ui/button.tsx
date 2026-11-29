import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  // 基础只保留布局与交互，3D 视觉全部下放到 variant：
  // 首页用 default/outline/secondary 的 3D，编辑页用 toolbar/subtle/primary 的扁平。
  "inline-flex justify-center items-center cursor-pointer outline-none font-medium transition-all duration-200 ease-out disabled:opacity-50 disabled:pointer-events-none",
  {
    variants: {
      variant: {
        default:
          "border-3 border-border shadow-raised bg-linear-to-tl text-primary from-primary/5 to-primary/25 hover:opacity-90 active:shadow-inset active:scale-97",
        destructive:
          "border-3 border-border shadow-raised bg-linear-to-tl text-destructive from-destructive/5 to-destructive/25 hover:opacity-90 active:shadow-inset active:scale-97",
        outline:
          "border-3 border-border shadow-raised bg-linear-to-tl from-muted/5 to-muted/25 hover:opacity-90 active:shadow-inset active:scale-97",
        secondary:
          "border-3 border-border shadow-raised bg-linear-to-tl text-secondary-foreground from-secondary/5 to-secondary/25 hover:opacity-90 active:shadow-inset active:scale-97",
        // 首页的 3D 卡片按钮：保留 raised/inset 的立体感
        highlight:
          "border-3 border-border shadow-raised bg-background text-foreground hover:bg-accent/10 active:shadow-inset active:scale-97",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
        // 编辑页（工具层）用的扁平变体
        toolbar:
          "border border-border bg-transparent text-foreground hover:bg-accent hover:text-accent-foreground",
        subtle:
          "border border-border bg-background text-foreground hover:bg-accent hover:text-accent-foreground",
        primary:
          "border border-primary/30 bg-primary text-primary-foreground hover:bg-primary/90",
        danger:
          "border border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/20",
      },
      size: {
        default: "h-9 px-4 py-2 has-[>svg]:px-3",
        sm: "h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5",
        lg: "h-10 rounded-md px-6 has-[>svg]:px-4",
        icon: "size-9",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
        "icon-xs": "size-5.5 rounded"
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }