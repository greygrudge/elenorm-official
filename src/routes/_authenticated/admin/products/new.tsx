/**
 * Create a new product from scratch.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { ProductForm } from "@/components/product-form";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";

export const Route = createFileRoute("/_authenticated/admin/products/new")({
  head: () => ({
    meta: [{ title: "New Product — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: () => (
    <AdminShell>
      <AdminPageHeader eyebrow="Catalog" title="New Product" />
      <div className="mt-8">
        <ProductForm />
      </div>
    </AdminShell>
  ),
  errorComponent: adminErrorComponent("new product"),
  notFoundComponent: AdminNotFound,
});
