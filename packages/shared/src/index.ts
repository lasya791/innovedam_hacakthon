import { z } from 'zod';

export const AppRoleSchema = z.enum(['ADMIN', 'MANAGER', 'TEAM_LEAD', 'STAFF', 'EXTERNAL']);
export type AppRole = z.infer<typeof AppRoleSchema>;

export const AccountStatusSchema = z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'OFFBOARDED']);
export type AccountStatus = z.infer<typeof AccountStatusSchema>;

export const ViewerRoleSchema = z.enum(['External', 'Staff', 'Manager']);
export type ViewerRole = z.infer<typeof ViewerRoleSchema>;

export const VisibilitySchema = z.enum(['Internal', 'Restricted']);
export type Visibility = z.infer<typeof VisibilitySchema>;

export const DocumentStatusSchema = z.enum(['Approved', 'Draft', 'Unapproved', 'Reference']);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const DataOriginSchema = z.enum(['DATASET', 'LIVE']);
export type DataOrigin = z.infer<typeof DataOriginSchema>;

export const TaskStatusSchema = z.enum(['Open', 'In progress', 'Done']);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const EvaluationQuerySchema = z.object({
  query_id: z.string().optional(),
  project_id: z.string().min(1),
  viewer_role: ViewerRoleSchema,
  question: z.string().min(1),
  as_of: z.string().min(1),
});
export type EvaluationQuery = z.infer<typeof EvaluationQuerySchema>;

export const EvaluationWeightsSchema = z.object({
  valueWeight: z.number().min(0).max(1).default(0.4),
  rationaleWeight: z.number().min(0).max(1).default(0.3),
  citationsWeight: z.number().min(0).max(1).default(0.3),
});
export type EvaluationWeights = z.infer<typeof EvaluationWeightsSchema>;

export interface EvaluationResult {
  query_id?: string;
  project_id: string;
  viewer_role: ViewerRole;
  as_of: string;
  restricted_blocked: boolean;
  answer: string;
  value: string | null;
  rationale: string | null;
  source_ids: string[];
  superseded_ids: string[];
  unapproved_alternatives: string[];
  confidence: number;
}

export function getAllowedVisibilities(viewerRole: ViewerRole): Visibility[] {
  switch (viewerRole) {
    case 'External':
      return [];
    case 'Staff':
      return ['Internal'];
    case 'Manager':
      return ['Internal', 'Restricted'];
  }
}

export function appRoleToViewerRole(appRole: AppRole): ViewerRole {
  switch (appRole) {
    case 'ADMIN':
    case 'MANAGER':
      return 'Manager';
    case 'TEAM_LEAD':
    case 'STAFF':
      return 'Staff';
    case 'EXTERNAL':
      return 'External';
  }
}

