"use client";

import Image from "next/image";
import { SparkleIcon } from "lucide-react";
import { FaGithub } from "react-icons/fa";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

import { ProjectsList } from "./projects-list";
import { ProjectsCommandDialog } from "./projects-command-dialog";
import { ImportGithubDialog } from "./import-github-dialog";
import { NewProjectDialog } from "./new-project-dialog";

export const ProjectsView = () => {
  const [commandDialogOpen, setCommandDialogOpen] = useState(false);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [newProjectDialogOpen, setNewProjectDialogOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) {
        if (e.key === "k") {
          e.preventDefault();
          setCommandDialogOpen(true);
        }
        if (e.key === "i") {
          e.preventDefault();
          setImportDialogOpen(true);
        }
        if (e.key === "j") {
          e.preventDefault();
          setNewProjectDialogOpen(true);
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);


  return (
    <>
      <ProjectsCommandDialog
        open={commandDialogOpen}
        onOpenChange={setCommandDialogOpen}
      />
      <ImportGithubDialog
        open={importDialogOpen}
        onOpenChange={setImportDialogOpen}
      />
      <NewProjectDialog
        open={newProjectDialogOpen}
        onOpenChange={setNewProjectDialogOpen}
      />
      <div className="min-h-screen bg-sidebar flex items-center justify-center md:p-8">
        <div className="w-full max-w-lg mx-auto flex flex-col gap-4 md:gap-6 items-center transition-all duration-300">
          <div className="flex justify-between gap-4 w-full items-center">
            <div className="flex items-center gap-2 md:gap-3 w-full group/logo md:mb-3">
              <Image
                src="/logo.svg"
                alt="Polaris"
                width={48}
                height={48}
                className="size-8 md:size-12"
                priority
              />
              <h1 className={cn(
                "text-4xl md:text-6xl font-bold tracking-tight",
              )}>
                Polaris
              </h1>
            </div>
          </div>
          <div className="flex flex-col gap-4 md:gap-6 w-full">
            <div className="grid grid-cols-2 gap-3 md:gap-6">
              <Button
                variant="highlight"
                onClick={() => setNewProjectDialogOpen(true)}
                className="h-24 md:h-32 items-start justify-start p-4 md:p-6 bg-background border-2 border-b-4 active:border-b-2 flex flex-col gap-4 md:gap-8 rounded-lg md:rounded-xl shadow-lg active:translate-y-0.5 transition-all"
              >
                <div className="flex items-center justify-between w-full">
                  <SparkleIcon className="size-4 md:size-6 text-primary" />
                  <Badge className="bg-accent border font-mono text-[10px] md:text-xs">
                    ⌘ J
                  </Badge>
                </div>
                <div>
                  <span className="text-sm md:text-lg font-medium">
                    New Project
                  </span>
                </div>
              </Button>
              <Button
              variant="secondary"
                onClick={() => setImportDialogOpen(true)}
                className="h-24 md:h-32 items-start justify-start p-4 md:p-6 bg-background border-2 border-b-4 active:border-b-2 flex flex-col gap-4 md:gap-8 rounded-lg md:rounded-xl shadow-lg active:translate-y-0.5 transition-all"
              >
                <div className="flex items-center justify-between w-full">
                  <FaGithub className="size-4 md:size-6" />
                  <Badge className="bg-accent border font-mono text-[10px] md:text-xs">
                    ⌘ I
                  </Badge>
                </div>
                <div>
                  <span className="text-sm md:text-lg font-medium">
                    Import Repo
                  </span>
                </div>
              </Button>
            </div>
            <div className="w-full">
              <ProjectsList onViewAll={() => setCommandDialogOpen(true)} />
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
