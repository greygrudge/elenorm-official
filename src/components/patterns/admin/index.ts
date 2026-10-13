/**
 * Barrel export for admin pattern primitives — import from one place:
 *   import { AdminPageHeader, AdminSection, AdminDataTable } from "@/components/patterns/admin";
 */
export { AdminPageHeader, type AdminPageHeaderProps } from "./AdminPageHeader";
export { AdminSection, type AdminSectionProps } from "./AdminSection";
export { AdminEmptyState, type AdminEmptyStateProps } from "./AdminEmptyState";
export { AdminTableSkeleton, type AdminTableSkeletonProps } from "./AdminTableSkeleton";
export { AdminToolbar, type AdminToolbarProps } from "./AdminToolbar";
export {
  AdminDataTable,
  type AdminDataTableColumn,
  type AdminDataTableProps,
} from "./AdminDataTable";
export { AdminStatCard, type AdminStatCardProps } from "./AdminStatCard";
export { AdminConfirmDialog, type AdminConfirmDialogProps } from "./AdminConfirmDialog";
export { AdminModal, type AdminModalProps } from "./AdminModal";
export {
  AdminFilterBar,
  AdminFilterField,
  type AdminFilterBarProps,
  type AdminFilterFieldProps,
} from "./AdminFilterBar";
export {
  AdminSegmentedGroup,
  adminSegmentClass,
  ADMIN_SEGMENT_BASE,
  type AdminSegmentedGroupProps,
} from "./AdminSegmented";

