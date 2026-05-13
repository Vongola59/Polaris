import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva("inline-flex items-center rounded-full border-2 border-background px-2.5 py-0.5 text-sm font-semibold transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-offset-200 focus:ring-ring", {
  variants: {
    variant: {
      default: "bg-muted text-foreground shadow-raised hover:shadow-inset",
      primary: "bg-linear-to-tl from-primary/5 to-primary/25 text-primary shadow-raised hover:shadow-inset",
      destructive: "bg-linear-to-tl bg-destructive/5 text-destructive/25 text-destructive shadow-raised hover:shadow-inset",
      warning: "bg-linear-to-tl from-warning/5 to-warning/25 text-warning shadow-raised hover:shadow-inset",
    }
  },
  defaultVariants: {
    variant: "default",
  }
})

function Badge({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof badgeVariants>) {
  return (
    <div
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
