import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils"

const cardVariants = cva("rounded-2xl border-3 border-border", {
  variants: {
    variant: {
      raised: "shadow-raised",
      inset: "shadow-inset",
    }
  },
  defaultVariants: {
    variant: "raised",
  }
});


function Card({ className, variant = "raised", ...props }: React.ComponentProps<"div"> & VariantProps<typeof cardVariants>) {
  return (
    <div
      data-slot="card"
      data-variant={variant}
      className={cn(cardVariants({ variant }), className)}
      {...props}
    />
  )
}

const cardHeaderVariants = cva("flex flex-col space-y-1.5 p-6");


function CardHeader({ className, ...props }: React.ComponentProps<"div"> & VariantProps<typeof cardHeaderVariants>) {
  return (
    <div
      data-slot="card-header"
      className={cn(cardHeaderVariants({}), className)}
      {...props}
    />
  )
}

const cardTitleVariants = cva("font-semibold leading-none tracking-tight");


function CardTitle({ className, ...props }: React.ComponentProps<"div"> & VariantProps<typeof cardTitleVariants>) {
  return (
    <div
      data-slot="card-title"
      className={cn(cardTitleVariants({}), className)}
      {...props}
    />
  )
}

const cardDescriptionVariants = cva("text-sm text-muted-foreground");


function CardDescription({ className, ...props }: React.ComponentProps<"div"> & VariantProps<typeof cardDescriptionVariants>) {
  return (
    <div
      data-slot="card-description"
      className={cn(cardDescriptionVariants({}), className)}
      {...props}
    />
  )
}

const cardContentVariants = cva("p-6 pt-0");

function CardContent({ className, ...props }: React.ComponentProps<"div"> & VariantProps<typeof cardContentVariants>) {
  return (
    <div
      data-slot="card-content"
      className={cn(cardContentVariants({}), className)}
      {...props}
    />
  )
}

const cardFooterVariants = cva("flex gap-4 p-6 pt-0");

function CardFooter({ className, ...props }: React.ComponentProps<"div"> & VariantProps<typeof cardFooterVariants>) {
  return (
    <div
      data-slot="card-footer"
      className={cn(cardFooterVariants({}), className)}
      {...props}
    />
  )
}

export { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter, cardVariants }
