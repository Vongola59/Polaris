import { useMutation, useQuery } from "convex/react";

import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

export const usePendingChanges = (projectId: Id<"projects">) => {
  return useQuery(api.pending_changes.getByProject, { projectId });
};

export const useAcceptPendingChange = () => {
  return useMutation(api.pending_changes.accept);
};

export const useRejectPendingChange = () => {
  return useMutation(api.pending_changes.reject);
};

export const useAcceptAllPendingChanges = () => {
  return useMutation(api.pending_changes.acceptAll);
};

export const useRejectAllPendingChanges = () => {
  return useMutation(api.pending_changes.rejectAll);
};